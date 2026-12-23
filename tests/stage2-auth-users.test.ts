import { describe, expect, it, vi } from "vitest";
import { getNavigationForRole, NAV_ITEMS } from "@/lib/navigation";
import { resetUserPasswordSchema, strongPasswordSchema } from "@/lib/validators/auth";
import {
  assertMemberAccess,
  assertSuperAdmin,
  AuthError,
} from "@/server/auth/guards";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { authenticateUser, type LoginStore } from "@/server/auth/service";
import type { AuthenticatedUser } from "@/server/auth/session";

const superAdminUser: AuthenticatedUser = {
  id: 1,
  publicId: "01MAESP3PPZNZFCXT2RM3NB23B",
  username: "admin",
  displayName: "Super Admin",
  role: "SUPER_ADMIN",
  isActive: true,
  lastLoginAt: null,
  sessionId: 10,
  sessionPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
  sessionExpiresAt: new Date(Date.now() + 86_400_000),
};

const memberUser: AuthenticatedUser = {
  id: 2,
  publicId: "01MAESP3PRYKY2EGTY3K151JGE",
  username: "unaiskuruniyan",
  displayName: "Unais Kuruniyan",
  role: "MEMBER",
  isActive: true,
  lastLoginAt: null,
  sessionId: 11,
  sessionPublicId: "01MAESP3PPZNZFCXT2RM3NB23D",
  sessionExpiresAt: new Date(Date.now() + 86_400_000),
};

describe("Stage 2 — Simplified Navigation", () => {
  it("contains exactly the 5 approved primary sections", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Dashboard",
      "Projects",
      "Credentials",
      "Company Finance",
      "Users",
    ]);
  });

  it("shows all 5 sections to SUPER_ADMIN and hides Users from MEMBER", () => {
    expect(getNavigationForRole("SUPER_ADMIN")).toHaveLength(5);
    const memberNav = getNavigationForRole("MEMBER");
    expect(memberNav).toHaveLength(4);
    expect(memberNav.some((i) => i.href === "/users")).toBe(false);
  });
});

describe("Stage 2 — Authorization & Password Validation", () => {
  it("allows both SUPER_ADMIN and MEMBER for operational access", () => {
    expect(assertMemberAccess(superAdminUser).username).toBe("admin");
    expect(assertMemberAccess(memberUser).username).toBe("unaiskuruniyan");
  });

  it("restricts SUPER_ADMIN-only operations from MEMBER", () => {
    expect(assertSuperAdmin(superAdminUser).username).toBe("admin");
    expect(() => assertSuperAdmin(memberUser)).toThrowError(AuthError);
  });

  it("rejects disabled accounts", () => {
    const disabled: AuthenticatedUser = { ...memberUser, isActive: false };
    expect(() => assertMemberAccess(disabled)).toThrowError(AuthError);
    expect(() => assertSuperAdmin({ ...superAdminUser, isActive: false })).toThrowError(AuthError);
  });

  it("enforces strong password rules for user creation and password reset", () => {
    expect(strongPasswordSchema.safeParse("short").success).toBe(false);
    expect(strongPasswordSchema.safeParse("alllowercase123").success).toBe(false);
    expect(
      resetUserPasswordSchema.safeParse({
        userPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        password: "ValidStrongPassword123",
      }).success,
    ).toBe(true);
  });
});

describe("Stage 2 — Authentication Service", () => {
  it("rejects disabled user accounts without creating a session", async () => {
    const passwordHash = await hashPassword("ValidStrongPassword123");
    const createSession = vi.fn();
    const recordAudit = vi.fn();

    const store: LoginStore = {
      countRecentFailedByIp: async () => 0,
      countRecentFailedByUsername: async () => 0,
      findUserByUsername: async () => ({
        id: 2,
        publicId: "01MAESP3PRYKY2EGTY3K151JGE",
        username: "unaiskuruniyan",
        displayName: "Unais Kuruniyan",
        passwordHash,
        role: "MEMBER",
        isActive: false,
      }),
      createSession,
      revokeExistingToken: async () => {},
      updateLastLogin: async () => {},
      recordAudit,
    };

    const res = await authenticateUser(
      {
        username: "unaiskuruniyan",
        password: "ValidStrongPassword123",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      store,
    );

    expect(res.ok).toBe(false);
    expect(createSession).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledTimes(1);
  });

  it("authenticates active user with Argon2id and creates a session", async () => {
    const passwordHash = await hashPassword("ValidStrongPassword123");
    expect(await verifyPassword(passwordHash, "ValidStrongPassword123")).toBe(true);

    const store: LoginStore = {
      countRecentFailedByIp: async () => 0,
      countRecentFailedByUsername: async () => 0,
      findUserByUsername: async () => ({
        id: 1,
        publicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        username: "admin",
        displayName: "Super Admin",
        passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
      }),
      createSession: async () => ({
        rawToken: "raw-session-token-1234567890",
        sessionPublicId: "01MAESP3PPZNZFCXT2RM3NB23Z",
        expiresAt: new Date(Date.now() + 86_400_000),
      }),
      revokeExistingToken: async () => {},
      updateLastLogin: async () => {},
      recordAudit: async () => {},
    };

    const res = await authenticateUser(
      {
        username: "admin",
        password: "ValidStrongPassword123",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      store,
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user.username).toBe("admin");
      expect(res.rawSessionToken).toBe("raw-session-token-1234567890");
    }
  });
});
