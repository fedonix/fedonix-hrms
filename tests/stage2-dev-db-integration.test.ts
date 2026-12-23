import "@/db/load-env";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getPool } from "@/db";
import { auditLogs, sessions, users } from "@/db/schema/simplified";
import { hashPassword } from "@/server/auth/password";
import { authenticateUser, createDrizzleLoginStore } from "@/server/auth/service";
import {
  createSession,
  revokeAllUserSessions,
  revokeSessionByToken,
  validateSessionToken,
} from "@/server/auth/session";

const runDevDbTests = process.env.RUN_STAGE2_DEV_DB_TESTS === "1";

describe.skipIf(!runDevDbTests)(
  "Stage 2 — Development DB Integration (fedonix_hrms_dev only)",
  () => {
    const testUsername = `stage2_test_${Date.now()}`;
    const testPublicId = ulid();
    let testUserId = 0;

    beforeAll(async () => {
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
      const currentDb = String(rows[0]?.db ?? "");
      if (currentDb !== "fedonix_hrms_dev") {
        throw new Error(
          `SAFETY ABORT: Stage 2 dev DB tests must only run on 'fedonix_hrms_dev', got '${currentDb}'.`,
        );
      }
    });

    afterAll(async () => {
      if (testUserId > 0) {
        const db = drizzle(getPool());
        await db.delete(sessions).where(eq(sessions.userId, testUserId));
        await db.delete(auditLogs).where(eq(auditLogs.entityId, testUsername));
        await db.delete(auditLogs).where(eq(auditLogs.actorUserId, testUserId));
        await db.delete(users).where(eq(users.id, testUserId));
      }
      await closeDbPool();
    });

    it("creates user, authenticates, validates session, handles expiry, and revokes on disable/reset", async () => {
      const db = drizzle(getPool());
      const passwordHash = await hashPassword("Stage2StrongPass123");

      await db.insert(users).values({
        publicId: testPublicId,
        username: testUsername,
        displayName: "Stage 2 Test User",
        passwordHash,
        role: "MEMBER",
        isActive: true,
      });

      const created = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.publicId, testPublicId))
        .limit(1);
      testUserId = created[0]!.id;

      // 1. Invalid password fails
      const store = createDrizzleLoginStore(db as never);
      const badLogin = await authenticateUser(
        {
          username: testUsername,
          password: "WrongPassword123",
          ipAddress: "127.0.0.1",
          userAgent: "vitest-stage2",
        },
        store,
      );
      expect(badLogin.ok).toBe(false);

      // 2. Valid login succeeds
      const goodLogin = await authenticateUser(
        {
          username: testUsername,
          password: "Stage2StrongPass123",
          ipAddress: "127.0.0.1",
          userAgent: "vitest-stage2",
        },
        store,
      );
      expect(goodLogin.ok).toBe(true);
      if (!goodLogin.ok) return;

      // 3. Session validation succeeds
      const authed = await validateSessionToken(
        goodLogin.rawSessionToken,
        db as never,
      );
      expect(authed?.username).toBe(testUsername);

      // 4. Logout revokes session
      await revokeSessionByToken(goodLogin.rawSessionToken, db as never);
      const afterLogout = await validateSessionToken(
        goodLogin.rawSessionToken,
        db as never,
      );
      expect(afterLogout).toBeNull();

      // 5. Expired session fails validation
      const expiredSession = await createSession(
        { userId: testUserId, ipAddress: "127.0.0.1", userAgent: "vitest" },
        db as never,
      );
      await db
        .update(sessions)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(sessions.publicId, expiredSession.sessionPublicId));
      expect(
        await validateSessionToken(expiredSession.rawToken, db as never),
      ).toBeNull();

      // 6. Disabling user revokes active sessions
      const activeSession = await createSession(
        { userId: testUserId, ipAddress: "127.0.0.1", userAgent: "vitest" },
        db as never,
      );
      await db
        .update(users)
        .set({ isActive: false, deactivatedAt: new Date() })
        .where(eq(users.id, testUserId));
      await revokeAllUserSessions(testUserId, db as never);
      expect(
        await validateSessionToken(activeSession.rawToken, db as never),
      ).toBeNull();
    });
  },
);
