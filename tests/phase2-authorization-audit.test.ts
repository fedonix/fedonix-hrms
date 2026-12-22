import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, scrubAuditMetadata } from "@/server/audit";
import {
  assertMemberAccess,
  assertSuperAdmin,
  AuthError,
} from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

const superAdmin: AuthenticatedUser = {
  id: 1,
  publicId: "01SUPERADMIN00000000000001",
  username: "superadmin",
  displayName: "Super Admin",
  role: "SUPER_ADMIN",
  isActive: true,
  lastLoginAt: new Date(),
  sessionId: 100,
  sessionPublicId: "01SESS00000000000000000100",
  sessionExpiresAt: new Date(Date.now() + 3600_000),
};

const member: AuthenticatedUser = {
  id: 2,
  publicId: "01MEMBERUSER00000000000002",
  username: "dev.member",
  displayName: "Developer Member",
  role: "MEMBER",
  isActive: true,
  lastLoginAt: new Date(),
  sessionId: 101,
  sessionPublicId: "01SESS00000000000000000101",
  sessionExpiresAt: new Date(Date.now() + 3600_000),
};

const deactivatedAdmin: AuthenticatedUser = {
  ...superAdmin,
  isActive: false,
};

describe("Phase 2 Authorization & Audit Policy Contracts", () => {
  it("grants both SUPER_ADMIN and MEMBER operational access to Clients & Projects guards", () => {
    expect(assertMemberAccess(superAdmin).role).toBe("SUPER_ADMIN");
    expect(assertMemberAccess(member).role).toBe("MEMBER");
  });

  it("blocks unauthenticated and deactivated users from operational access with 401", () => {
    for (const candidate of [null, deactivatedAdmin]) {
      expect(() => assertMemberAccess(candidate)).toThrowError(AuthError);
      try {
        assertMemberAccess(candidate);
      } catch (err) {
        expect((err as AuthError).status).toBe(401);
        expect((err as AuthError).code).toBe("UNAUTHORIZED");
      }
    }
  });

  it("preserves Phase 1 governance boundary blocking MEMBER from SUPER_ADMIN controls", () => {
    expect(() => assertSuperAdmin(member)).toThrowError(AuthError);
    try {
      assertSuperAdmin(member);
    } catch (err) {
      expect((err as AuthError).status).toBe(403);
      expect((err as AuthError).code).toBe("FORBIDDEN");
    }
    expect(assertSuperAdmin(superAdmin).role).toBe("SUPER_ADMIN");
  });

  it("defines all 11 required Phase 2 canonical audit actions", () => {
    const requiredActions = [
      "CLIENT_CREATED",
      "CLIENT_UPDATED",
      "CLIENT_ARCHIVED",
      "CLIENT_RESTORED",
      "PROJECT_CREATED",
      "PROJECT_UPDATED",
      "PROJECT_STATUS_CHANGED",
      "PROJECT_TEAM_UPDATED",
      "PROJECT_NOTES_UPDATED",
      "PROJECT_ARCHIVED",
      "PROJECT_RESTORED",
    ] as const;

    for (const action of requiredActions) {
      expect(AUDIT_ACTIONS[action]).toBe(action);
    }
  });

  it("scrubs sensitive fields recursively from Phase 2 audit metadata", () => {
    const clean = scrubAuditMetadata({
      projectCode: "FDX-2026-001",
      password: "should-not-leak",
      apiToken: "tok_live_123",
      nested: {
        secretKey: "xyz",
        status: "COMPLETED",
      },
    });

    expect(clean?.projectCode).toBe("FDX-2026-001");
    expect(clean?.password).toBe("[REDACTED]");
    expect(clean?.apiToken).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).secretKey).toBe(
      "[REDACTED]",
    );
    expect((clean?.nested as Record<string, unknown>).status).toBe("COMPLETED");
  });
});
