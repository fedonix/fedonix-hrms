import { describe, expect, it } from "vitest";
import {
  assertAuthenticatedUser,
  assertMemberAccess,
  assertSuperAdmin,
  AuthError,
} from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

const superAdminUser: AuthenticatedUser = {
  id: 1,
  publicId: "01SUPERADMIN00000000000001",
  username: "admin",
  displayName: "Super Admin",
  role: "SUPER_ADMIN",
  isActive: true,
  lastLoginAt: new Date(),
  sessionId: 10,
  sessionPublicId: "01SESS00000000000000000010",
  sessionExpiresAt: new Date(Date.now() + 3600_000),
};

const memberUser: AuthenticatedUser = {
  id: 2,
  publicId: "01MEMBERUSER00000000000002",
  username: "member1",
  displayName: "Team Member 1",
  role: "MEMBER",
  isActive: true,
  lastLoginAt: new Date(),
  sessionId: 11,
  sessionPublicId: "01SESS00000000000000000011",
  sessionExpiresAt: new Date(Date.now() + 3600_000),
};

const deactivatedMember: AuthenticatedUser = {
  ...memberUser,
  isActive: false,
};

describe("Two-Role Server Authorization Guards", () => {
  it("rejects unauthenticated requests with 401 UNAUTHORIZED", () => {
    expect(() => assertAuthenticatedUser(null)).toThrowError(AuthError);
    try {
      assertAuthenticatedUser(null);
    } catch (err) {
      expect((err as AuthError).status).toBe(401);
      expect((err as AuthError).code).toBe("UNAUTHORIZED");
    }

    expect(() => assertMemberAccess(null)).toThrowError(AuthError);
    expect(() => assertSuperAdmin(null)).toThrowError(AuthError);
  });

  it("rejects deactivated accounts immediately with 401 UNAUTHORIZED", () => {
    expect(() => assertAuthenticatedUser(deactivatedMember)).toThrowError(AuthError);
    expect(() => assertMemberAccess(deactivatedMember)).toThrowError(AuthError);
    expect(() => assertSuperAdmin(deactivatedMember)).toThrowError(AuthError);
  });

  it("grants MEMBER access to all operational modules but blocks SUPER_ADMIN actions with 403 FORBIDDEN", () => {
    expect(assertAuthenticatedUser(memberUser).username).toBe("member1");
    expect(assertMemberAccess(memberUser).role).toBe("MEMBER");

    expect(() => assertSuperAdmin(memberUser)).toThrowError(AuthError);
    try {
      assertSuperAdmin(memberUser);
    } catch (err) {
      expect((err as AuthError).status).toBe(403);
      expect((err as AuthError).code).toBe("FORBIDDEN");
    }
  });

  it("grants SUPER_ADMIN complete access across operational and administrative guards", () => {
    expect(assertAuthenticatedUser(superAdminUser).role).toBe("SUPER_ADMIN");
    expect(assertMemberAccess(superAdminUser).role).toBe("SUPER_ADMIN");
    expect(assertSuperAdmin(superAdminUser).role).toBe("SUPER_ADMIN");
  });
});
