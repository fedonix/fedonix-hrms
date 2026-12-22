import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { verifyCsrfOrigin } from "@/server/auth/request-context";
import {
  authenticateUser,
  MAX_FAILED_ATTEMPTS_PER_USERNAME,
  type AuthServiceUser,
  type LoginStore,
} from "@/server/auth/service";
import {
  generateRawSessionToken,
  hashSessionToken,
  validateSessionToken,
} from "@/server/auth/session";
import { AUDIT_ACTIONS } from "@/server/audit";

function createInMemoryLoginStore(seedUsers: AuthServiceUser[]) {
  const usersByUsername = new Map(seedUsers.map((u) => [u.username, u]));
  const activeTokens = new Map<
    string,
    { userId: number; sessionPublicId: string; expiresAt: Date; revokedAt: Date | null }
  >();
  const auditEvents: Array<{
    action: string;
    entityId?: string | null;
    metadata?: Record<string, unknown> | null;
    ipAddress?: string | null;
  }> = [];

  const store: LoginStore = {
    async countRecentFailedByIp(ipAddress) {
      return auditEvents.filter(
        (e) =>
          e.action === AUDIT_ACTIONS.AUTH_LOGIN_FAILED &&
          e.ipAddress === ipAddress,
      ).length;
    },
    async countRecentFailedByUsername(username) {
      return auditEvents.filter(
        (e) =>
          e.action === AUDIT_ACTIONS.AUTH_LOGIN_FAILED &&
          e.entityId === username,
      ).length;
    },
    async findUserByUsername(username) {
      return usersByUsername.get(username) ?? null;
    },
    async createSession({ userId }) {
      const rawToken = generateRawSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const sessionPublicId = `01TESTSESSION${activeTokens.size + 1}`.padEnd(26, "0");
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      activeTokens.set(tokenHash, {
        userId,
        sessionPublicId,
        expiresAt,
        revokedAt: null,
      });
      return { rawToken, sessionPublicId, expiresAt };
    },
    async revokeExistingToken(rawToken) {
      const hash = hashSessionToken(rawToken);
      const existing = activeTokens.get(hash);
      if (existing) {
        existing.revokedAt = new Date();
      }
    },
    async updateLastLogin() {
      // No-op in memory harness
    },
    async recordAudit(entry) {
      auditEvents.push({
        action: entry.action,
        entityId: entry.entityId,
        metadata: entry.metadata,
        ipAddress: entry.ipAddress,
      });
    },
  };

  return { store, activeTokens, auditEvents };
}

describe("Authentication & Session Security", () => {
  it("hashes passwords with Argon2id and never returns plaintext", async () => {
    const plain = "TestPass#2026Strong!";
    const hashed = await hashPassword(plain);

    expect(hashed).not.toBe(plain);
    expect(hashed.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hashed, plain)).toBe(true);
    expect(await verifyPassword(hashed, "WrongPassword#2026!")).toBe(false);
  });

  it("authenticates valid SUPER_ADMIN and MEMBER logins and rotates existing sessions (session fixation protection)", async () => {
    const adminHash = await hashPassword("AdminSecret#2026!");
    const memberHash = await hashPassword("MemberSecret#2026!");

    const { store, activeTokens, auditEvents } = createInMemoryLoginStore([
      {
        id: 1,
        publicId: "01ADMIN0000000000000000001",
        username: "founder",
        displayName: "Founder Admin",
        passwordHash: adminHash,
        role: "SUPER_ADMIN",
        isActive: true,
      },
      {
        id: 2,
        publicId: "01MEMBER000000000000000002",
        username: "devone",
        displayName: "Developer One",
        passwordHash: memberHash,
        role: "MEMBER",
        isActive: true,
      },
    ]);

    const adminRes = await authenticateUser(
      {
        username: "  FOUNDER  ",
        password: "AdminSecret#2026!",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
      },
      store,
    );

    expect(adminRes.ok).toBe(true);
    if (!adminRes.ok) return;
    expect(adminRes.user.role).toBe("SUPER_ADMIN");
    expect(adminRes.rawSessionToken.length).toBeGreaterThanOrEqual(40);

    // Re-login supplying the previous session token must revoke old session and issue a fresh token
    const secondLogin = await authenticateUser(
      {
        username: "devone",
        password: "MemberSecret#2026!",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
        existingSessionToken: adminRes.rawSessionToken,
      },
      store,
    );

    expect(secondLogin.ok).toBe(true);
    if (!secondLogin.ok) return;
    expect(secondLogin.user.role).toBe("MEMBER");
    expect(secondLogin.rawSessionToken).not.toBe(adminRes.rawSessionToken);

    const previousRecord = activeTokens.get(hashSessionToken(adminRes.rawSessionToken));
    expect(previousRecord?.revokedAt).toBeInstanceOf(Date);
    expect(
      auditEvents.filter((e) => e.action === AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS),
    ).toHaveLength(2);
  });

  it("rejects invalid password, unknown username, and deactivated account with identical generic error (no enumeration)", async () => {
    const activeHash = await hashPassword("ActiveUser#2026!");
    const inactiveHash = await hashPassword("InactiveUser#2026!");

    const { store, auditEvents } = createInMemoryLoginStore([
      {
        id: 1,
        publicId: "01ACTIVE000000000000000001",
        username: "activeuser",
        displayName: "Active User",
        passwordHash: activeHash,
        role: "MEMBER",
        isActive: true,
      },
      {
        id: 2,
        publicId: "01INACTV000000000000000002",
        username: "disableduser",
        displayName: "Disabled User",
        passwordHash: inactiveHash,
        role: "MEMBER",
        isActive: false,
      },
    ]);

    const wrongPw = await authenticateUser(
      {
        username: "activeuser",
        password: "NotTheRightPassword123",
        ipAddress: "10.0.0.1",
        userAgent: "vitest",
      },
      store,
    );

    const unknownUser = await authenticateUser(
      {
        username: "nonexistent",
        password: "SomePassword1234",
        ipAddress: "10.0.0.2",
        userAgent: "vitest",
      },
      store,
    );

    const deactivatedUser = await authenticateUser(
      {
        username: "disableduser",
        password: "InactiveUser#2026!",
        ipAddress: "10.0.0.3",
        userAgent: "vitest",
      },
      store,
    );

    expect(wrongPw.ok).toBe(false);
    expect(unknownUser.ok).toBe(false);
    expect(deactivatedUser.ok).toBe(false);

    if (!wrongPw.ok && !unknownUser.ok && !deactivatedUser.ok) {
      expect(wrongPw.message).toBe("Invalid username or password.");
      expect(unknownUser.message).toBe(wrongPw.message);
      expect(deactivatedUser.message).toBe(wrongPw.message);
    }

    const reasons = auditEvents.map((e) => e.metadata?.reason);
    expect(reasons).toEqual([
      "invalid_password",
      "unknown_user",
      "account_inactive",
    ]);
  });

  it("enforces brute-force rate limiting after repeated failed login attempts", async () => {
    const hash = await hashPassword("StrongPass#2026!");
    const { store } = createInMemoryLoginStore([
      {
        id: 1,
        publicId: "01TARGET000000000000000001",
        username: "targetuser",
        displayName: "Target User",
        passwordHash: hash,
        role: "MEMBER",
        isActive: true,
      },
    ]);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS_PER_USERNAME; i++) {
      const attempt = await authenticateUser(
        {
          username: "targetuser",
          password: "WrongPassword#123",
          ipAddress: `192.168.1.${i + 10}`,
          userAgent: "vitest",
        },
        store,
      );
      expect(attempt.ok).toBe(false);
    }

    const blocked = await authenticateUser(
      {
        username: "targetuser",
        password: "StrongPass#2026!",
        ipAddress: "192.168.1.99",
        userAgent: "vitest",
      },
      store,
    );

    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("RATE_LIMITED");
    }
  });

  it("rejects short/malformed session tokens and enforces CSRF origin checks", async () => {
    expect(await validateSessionToken("short")).toBeNull();

    const sameOriginReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(verifyCsrfOrigin(sameOriginReq)).toBe(true);

    const crossOriginReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
      },
    });
    expect(verifyCsrfOrigin(crossOriginReq)).toBe(false);
  });
});
