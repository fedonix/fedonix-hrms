import { and, count, eq, gte, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import type { UserRole } from "@/db/schema";
import {
  auditLogs as simplifiedAuditLogs,
  users as simplifiedUsers,
} from "@/db/schema/simplified";
import { normalizeUsername } from "@/lib/validators/auth";
import { AUDIT_ACTIONS, writeSimplifiedAuditLog } from "@/server/audit";
import { verifyDummyPassword, verifyPassword } from "@/server/auth/password";
import { createSession, revokeSessionByToken } from "@/server/auth/session";

export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_FAILED_ATTEMPTS_PER_IP = 10;
export const MAX_FAILED_ATTEMPTS_PER_USERNAME = 8;

const GENERIC_LOGIN_ERROR = "Invalid username or password.";

export interface AuthServiceUser {
  id: number;
  publicId: string;
  username: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
}

export interface LoginStore {
  countRecentFailedByIp(ipAddress: string, since: Date): Promise<number>;
  countRecentFailedByUsername(username: string, since: Date): Promise<number>;
  findUserByUsername(username: string): Promise<AuthServiceUser | null>;
  createSession(input: {
    userId: number;
    ipAddress: string;
    userAgent: string;
  }): Promise<{ rawToken: string; sessionPublicId: string; expiresAt: Date }>;
  revokeExistingToken(rawToken: string): Promise<void>;
  updateLastLogin(userId: number, at: Date): Promise<void>;
  recordAudit(entry: Parameters<typeof writeSimplifiedAuditLog>[0]): Promise<void>;
}

export function createDrizzleLoginStore(dbOverride?: AppDatabase): LoginStore {
  const db = dbOverride ?? getDb();

  return {
    async countRecentFailedByIp(ipAddress, since) {
      if (!ipAddress || ipAddress === "unknown") return 0;
      const rows = await db
        .select({ total: count() })
        .from(simplifiedAuditLogs)
        .where(
          and(
            eq(simplifiedAuditLogs.action, AUDIT_ACTIONS.AUTH_LOGIN_FAILED),
            sql`JSON_UNQUOTE(JSON_EXTRACT(${simplifiedAuditLogs.metadataJson}, '$.ipAddress')) = ${ipAddress}`,
            gte(simplifiedAuditLogs.createdAt, since),
          ),
        );
      return Number(rows[0]?.total ?? 0);
    },

    async countRecentFailedByUsername(username, since) {
      const rows = await db
        .select({ total: count() })
        .from(simplifiedAuditLogs)
        .where(
          and(
            eq(simplifiedAuditLogs.action, AUDIT_ACTIONS.AUTH_LOGIN_FAILED),
            eq(simplifiedAuditLogs.entityType, "AUTH_ATTEMPT"),
            eq(simplifiedAuditLogs.entityId, username),
            gte(simplifiedAuditLogs.createdAt, since),
          ),
        );
      return Number(rows[0]?.total ?? 0);
    },

    async findUserByUsername(username) {
      const rows = await db
        .select({
          id: simplifiedUsers.id,
          publicId: simplifiedUsers.publicId,
          username: simplifiedUsers.username,
          displayName: simplifiedUsers.displayName,
          passwordHash: simplifiedUsers.passwordHash,
          role: simplifiedUsers.role,
          isActive: simplifiedUsers.isActive,
        })
        .from(simplifiedUsers)
        .where(eq(simplifiedUsers.username, username))
        .limit(1);
      return rows[0] ?? null;
    },

    async createSession(input) {
      return createSession(input, db);
    },

    async revokeExistingToken(rawToken) {
      await revokeSessionByToken(rawToken, db);
    },

    async updateLastLogin(userId, at) {
      await db
        .update(simplifiedUsers)
        .set({ lastLoginAt: at })
        .where(eq(simplifiedUsers.id, userId));
    },

    async recordAudit(entry) {
      await writeSimplifiedAuditLog(entry, db);
    },
  };
}

export type LoginResult =
  | {
      ok: true;
      user: {
        id: number;
        publicId: string;
        username: string;
        displayName: string;
        role: UserRole;
      };
      rawSessionToken: string;
      expiresAt: Date;
    }
  | {
      ok: false;
      code: "INVALID_CREDENTIALS" | "RATE_LIMITED";
      message: string;
    };

export async function authenticateUser(
  params: {
    username: string;
    password: string;
    ipAddress: string;
    userAgent: string;
    existingSessionToken?: string | null;
  },
  storeOverride?: LoginStore,
): Promise<LoginResult> {
  const store = storeOverride ?? createDrizzleLoginStore();
  const normalizedUsername = normalizeUsername(params.username);
  const since = new Date(Date.now() - LOGIN_RATE_LIMIT_WINDOW_MS);

  const [ipAttempts, userAttempts] = await Promise.all([
    store.countRecentFailedByIp(params.ipAddress, since),
    store.countRecentFailedByUsername(normalizedUsername, since),
  ]);

  if (
    ipAttempts >= MAX_FAILED_ATTEMPTS_PER_IP ||
    userAttempts >= MAX_FAILED_ATTEMPTS_PER_USERNAME
  ) {
    await store.recordAudit({
      action: AUDIT_ACTIONS.AUTH_LOGIN_RATE_LIMITED,
      entityType: "AUTH_ATTEMPT",
      entityId: normalizedUsername,
      metadata: { ipAttempts, userAttempts },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "RATE_LIMITED",
      message:
        "Too many failed login attempts. Please wait 15 minutes before trying again.",
    };
  }

  const user = await store.findUserByUsername(normalizedUsername);

  if (!user) {
    await verifyDummyPassword(params.password);
    await store.recordAudit({
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      entityType: "AUTH_ATTEMPT",
      entityId: normalizedUsername,
      metadata: { reason: "unknown_user" },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: GENERIC_LOGIN_ERROR,
    };
  }

  if (!user.isActive) {
    await verifyDummyPassword(params.password);
    await store.recordAudit({
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      entityType: "AUTH_ATTEMPT",
      entityId: normalizedUsername,
      metadata: { reason: "account_inactive" },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: GENERIC_LOGIN_ERROR,
    };
  }

  const passwordValid = await verifyPassword(user.passwordHash, params.password);
  if (!passwordValid) {
    await store.recordAudit({
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      entityType: "AUTH_ATTEMPT",
      entityId: normalizedUsername,
      metadata: { reason: "invalid_password" },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: GENERIC_LOGIN_ERROR,
    };
  }

  // Session fixation protection: revoke any pre-existing session cookie before issuing a brand-new session
  if (params.existingSessionToken) {
    await store.revokeExistingToken(params.existingSessionToken);
  }

  const now = new Date();
  const createdSession = await store.createSession({
    userId: user.id,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  await store.updateLastLogin(user.id, now);
  await store.recordAudit({
    actorUserId: user.id,
    actorUsername: user.username,
    actorRole: user.role,
    action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
    entityType: "SESSION",
    entityId: createdSession.sessionPublicId,
    metadata: { role: user.role },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    ok: true,
    user: {
      id: user.id,
      publicId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
    },
    rawSessionToken: createdSession.rawToken,
    expiresAt: createdSession.expiresAt,
  };
}
