import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isDatabaseConfigured } from "@/lib/env";
import {
  SESSION_COOKIE_NAME,
  validateSessionToken,
  type AuthenticatedUser,
} from "@/server/auth/session";

export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: "UNAUTHORIZED" | "FORBIDDEN";

  constructor(code: "UNAUTHORIZED" | "FORBIDDEN", message: string) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = code === "UNAUTHORIZED" ? 401 : 403;
  }
}

/**
 * Pure authorization evaluators (unit-testable without Next.js request context).
 */
export function assertAuthenticatedUser(
  user: AuthenticatedUser | null,
): AuthenticatedUser {
  if (!user || !user.isActive) {
    throw new AuthError("UNAUTHORIZED", "Authentication required.");
  }
  return user;
}

export function assertMemberAccess(
  user: AuthenticatedUser | null,
): AuthenticatedUser {
  const authed = assertAuthenticatedUser(user);
  if (authed.role !== "SUPER_ADMIN" && authed.role !== "MEMBER") {
    throw new AuthError("FORBIDDEN", "Access denied.");
  }
  return authed;
}

export function assertSuperAdmin(
  user: AuthenticatedUser | null,
): AuthenticatedUser {
  const authed = assertAuthenticatedUser(user);
  if (authed.role !== "SUPER_ADMIN") {
    throw new AuthError(
      "FORBIDDEN",
      "This action is restricted to the Super Admin account.",
    );
  }
  return authed;
}

/**
 * Request-scoped cached session resolution.
 * Uses React `cache()` so layouts, pages, and parallel server queries within
 * the same HTTP request reuse one DB session lookup without cross-request leakage.
 */
const resolveCurrentUserForRequest = cache(
  async (): Promise<AuthenticatedUser | null> => {
    if (!isDatabaseConfigured()) {
      return null;
    }

    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      return null;
    }

    try {
      return await validateSessionToken(rawToken);
    } catch {
      return null;
    }
  },
);

/**
 * Returns the currently authenticated active user from the HttpOnly session cookie,
 * or null if unauthenticated, expired, revoked, deactivated, or DB unconfigured.
 */
export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  return resolveCurrentUserForRequest();
}

/**
 * Server-side guard for Server Actions and Route Handlers accessible to any active
 * FEDONIX user (1 SUPER_ADMIN + 5 MEMBER).
 */
export async function requireAuthenticatedUser(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  return assertAuthenticatedUser(user);
}

/**
 * Explicit alias confirming full operational member access (both SUPER_ADMIN and MEMBER).
 */
export async function requireMemberAccess(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  return assertMemberAccess(user);
}

/**
 * Server-side guard strictly enforcing SUPER_ADMIN access.
 */
export async function requireSuperAdmin(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  return assertSuperAdmin(user);
}

/**
 * Page-level Server Component helper that redirects unauthenticated requests to /login.
 */
export async function requirePageUser(): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    redirect("/login");
  }
  return user;
}
