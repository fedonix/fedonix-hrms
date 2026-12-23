import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb, type AppDatabase } from "@/db";
import { sessions, users, type SimplifiedUserRole as UserRole } from "@/db/schema/simplified";
import { getServerEnv, getSessionSecret } from "@/lib/env";

export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production"
    ? "__Host-fedonix_session"
    : "fedonix_session";

export interface AuthenticatedUser {
  id: number;
  publicId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  sessionId: number;
  sessionPublicId: string;
  sessionExpiresAt: Date;
}

export function generateRawSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(rawToken: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(rawToken)
    .digest("hex");
}

export function getSessionDurationMs(): number {
  const env = getServerEnv();
  return env.SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
}

export function getSessionCookieOptions(expiresAt: Date) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export interface CreateSessionInput {
  userId: number;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface CreatedSessionResult {
  rawToken: string;
  sessionPublicId: string;
  expiresAt: Date;
}

export async function createSession(
  input: CreateSessionInput,
  dbExecutor?: Pick<AppDatabase, "insert">,
): Promise<CreatedSessionResult> {
  const db = dbExecutor ?? getDb();
  const rawToken = generateRawSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const sessionPublicId = ulid();
  const expiresAt = new Date(Date.now() + getSessionDurationMs());

  await db.insert(sessions).values({
    publicId: sessionPublicId,
    userId: input.userId,
    tokenHash,
    expiresAt,
    ipAddress: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
    userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
  });

  return {
    rawToken,
    sessionPublicId,
    expiresAt,
  };
}

export async function validateSessionToken(
  rawToken: string,
  dbOverride?: AppDatabase,
): Promise<AuthenticatedUser | null> {
  if (!rawToken || rawToken.length < 20) {
    return null;
  }

  const db = dbOverride ?? getDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: sessions.id,
      sessionPublicId: sessions.publicId,
      sessionExpiresAt: sessions.expiresAt,
      userId: users.id,
      userPublicId: users.publicId,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  if (!row.isActive) {
    // Defense-in-depth: revoke stale session if account was deactivated
    await db
      .update(sessions)
      .set({ revokedAt: now })
      .where(eq(sessions.id, row.sessionId));
    return null;
  }

  // Sliding expiration refresh when more than half of session lifetime has elapsed
  const durationMs = getSessionDurationMs();
  const remainingMs = row.sessionExpiresAt.getTime() - now.getTime();
  let effectiveExpiresAt = row.sessionExpiresAt;

  if (remainingMs < durationMs / 2) {
    effectiveExpiresAt = new Date(now.getTime() + durationMs);
    await db
      .update(sessions)
      .set({ expiresAt: effectiveExpiresAt })
      .where(eq(sessions.id, row.sessionId));
  }

  return {
    id: row.userId,
    publicId: row.userPublicId,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
    sessionId: row.sessionId,
    sessionPublicId: row.sessionPublicId,
    sessionExpiresAt: effectiveExpiresAt,
  };
}

export async function revokeSessionByToken(
  rawToken: string,
  dbOverride?: AppDatabase,
): Promise<boolean> {
  if (!rawToken) return false;
  const db = dbOverride ?? getDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));

  return true;
}

export async function revokeAllUserSessions(
  userId: number,
  dbExecutor?: Pick<AppDatabase, "update">,
): Promise<void> {
  const db = dbExecutor ?? getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
