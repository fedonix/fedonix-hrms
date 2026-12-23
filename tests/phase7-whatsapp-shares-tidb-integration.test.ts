import "@/db/load-env";
import { eq, inArray } from "drizzle-orm";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  portfolioImages,
  portfolioProjects,
  portfolioShareItems,
  portfolioShares,
  users,
} from "@/db/schema";
import { AUDIT_ACTIONS } from "@/server/audit";
import { hashShareToken } from "@/server/portfolio/share-token";
import { getPublicShareByToken } from "@/server/queries/portfolio-public";
import type { ServiceActor } from "@/server/services/clients";
import {
  archivePortfolioProjectService,
  createPortfolioProjectService,
  publishPortfolioProjectService,
} from "@/server/services/portfolio";
import {
  createPortfolioShareService,
  PortfolioShareServiceError,
  regeneratePortfolioShareService,
  revokePortfolioShareService,
} from "@/server/services/portfolio-shares";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 7 Stage 5 Live TiDB WhatsApp Share Generator Integration",
  () => {
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    const ctx = { ipAddress: "127.0.0.1", userAgent: "vitest-stage5" };
    const createdPortfolioPublicIds: string[] = [];
    const createdSharePublicIds: string[] = [];

    beforeAll(async () => {
      const db = getDb();
      const allUsers = await db.select().from(users);
      const sa = allUsers.find((u) => u.role === "SUPER_ADMIN" && u.isActive);
      const mem = allUsers.find((u) => u.role === "MEMBER" && u.isActive);
      if (!sa || !mem) throw new Error("Expected active SUPER_ADMIN and MEMBER.");
      superAdminActor = {
        id: sa.id,
        publicId: sa.publicId,
        username: sa.username,
        role: sa.role,
      };
      memberActor = {
        id: mem.id,
        publicId: mem.publicId,
        username: mem.username,
        role: mem.role,
      };
    });

    afterAll(async () => {
      const db = getDb();
      if (createdSharePublicIds.length > 0) {
        const sRows = await db
          .select({ id: portfolioShares.id })
          .from(portfolioShares)
          .where(inArray(portfolioShares.publicId, createdSharePublicIds));
        const sIds = sRows.map((r) => r.id);
        if (sIds.length > 0) {
          await db
            .delete(portfolioShareItems)
            .where(inArray(portfolioShareItems.shareId, sIds));
        }
        await db
          .delete(portfolioShares)
          .where(inArray(portfolioShares.publicId, createdSharePublicIds));
      }
      if (createdPortfolioPublicIds.length > 0) {
        const pRows = await db
          .select({ id: portfolioProjects.id })
          .from(portfolioProjects)
          .where(inArray(portfolioProjects.publicId, createdPortfolioPublicIds));
        const pIds = pRows.map((r) => r.id);
        if (pIds.length > 0) {
          await db
            .delete(portfolioImages)
            .where(inArray(portfolioImages.portfolioProjectId, pIds));
        }
        await db
          .delete(portfolioProjects)
          .where(inArray(portfolioProjects.publicId, createdPortfolioPublicIds));
      }
      const entityIds = [
        ...createdSharePublicIds,
        ...createdPortfolioPublicIds,
      ];
      if (entityIds.length > 0) {
        await db.delete(auditLogs).where(inArray(auditLogs.entityId, entityIds));
      }
      await closeDbPool();
    });

    async function createPublishedEntry(title: string): Promise<string> {
      const db = getDb();
      const created = await createPortfolioProjectService(
        memberActor,
        {
          title,
          tagline: "Approved public tagline",
          summary: "Approved public summary for Stage 5 share integration.",
        },
        ctx,
      );
      const pid = created.data!.publicId;
      createdPortfolioPublicIds.push(pid);

      const [row] = await db
        .select()
        .from(portfolioProjects)
        .where(eq(portfolioProjects.publicId, pid))
        .limit(1);

      const imgRes = await db.insert(portfolioImages).values({
        publicId: ulid(),
        portfolioProjectId: row!.id,
        cloudinaryPublicId: `fedonix/portfolio/${pid}/cover`,
        secureUrl: `https://res.cloudinary.com/demo/image/upload/v1/fedonix/portfolio/${pid}/cover.webp`,
        fileFormat: "webp",
        fileSizeBytes: 8000,
        altText: "Cover image",
        sortOrder: 0,
        status: "ACTIVE",
        uploadedByUserId: memberActor.id,
      });
      await db
        .update(portfolioProjects)
        .set({ coverImageId: Number(imgRes[0].insertId) })
        .where(eq(portfolioProjects.id, row!.id));

      await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: pid, approvalConfirmed: true },
        ctx,
      );
      return pid;
    }

    it("supports multi-project sharing, hash-only storage, regenerate, revoke, rate limits & fail-closed audit", async () => {
      const db = getDb();
      const suffix = ulid().slice(-6).toLowerCase();

      const pub1 = await createPublishedEntry(`Stage5 Pub1 ${suffix}`);
      const pub2 = await createPublishedEntry(`Stage5 Pub2 ${suffix}`);

      const draft = await createPortfolioProjectService(
        memberActor,
        {
          title: `Stage5 Draft ${suffix}`,
          summary: "Draft entry that cannot be shared.",
        },
        ctx,
      );
      createdPortfolioPublicIds.push(draft.data!.publicId);

      const arch = await createPortfolioProjectService(
        memberActor,
        {
          title: `Stage5 Arch ${suffix}`,
          summary: "Archived entry that cannot be shared.",
        },
        ctx,
      );
      createdPortfolioPublicIds.push(arch.data!.publicId);
      await archivePortfolioProjectService(
        memberActor,
        { portfolioPublicId: arch.data!.publicId },
        ctx,
      );

      const opts = {
        publicSiteOrigin: "https://fedonix.example",
        skipRateLimit: true,
      };

      // 1. Reject Draft & Archived selections
      await expect(
        createPortfolioShareService(
          memberActor,
          { portfolioPublicIds: [pub1, draft.data!.publicId] },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "UNPUBLISHED_SELECTION" });

      await expect(
        createPortfolioShareService(
          memberActor,
          { portfolioPublicIds: [arch.data!.publicId] },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "UNPUBLISHED_SELECTION" });

      // 2. Fail-closed audit rollback
      await expect(
        createPortfolioShareService(
          memberActor,
          { portfolioPublicIds: [pub1, pub2], messageTemplate: "DETAILED" },
          ctx,
          { ...opts, failAuditForTest: true },
        ),
      ).rejects.toThrow("Simulated audit failure");

      // 3. Create multi-project share as MEMBER using PUBLIC_SITE_URL origin
      const created = await createPortfolioShareService(
        memberActor,
        {
          portfolioPublicIds: [pub1, pub2],
          label: `Prospect ${suffix}`,
          messageTemplate: "DETAILED",
          expiresInDays: 7,
        },
        ctx,
        opts,
      );
      createdSharePublicIds.push(created.sharePublicId);
      expect(created.shareUrl.startsWith("https://fedonix.example/s/")).toBe(
        true,
      );
      const rawToken1 = created.shareUrl.split("/s/")[1]!;

      // Verify DB stores SHA-256 hash only, never raw token
      const [dbShare] = await db
        .select()
        .from(portfolioShares)
        .where(eq(portfolioShares.publicId, created.sharePublicId))
        .limit(1);
      expect(dbShare?.tokenHash).toBe(hashShareToken(rawToken1));
      expect(dbShare?.tokenHash).not.toBe(rawToken1);

      // Public share page resolves both items
      const resolved1 = await getPublicShareByToken(rawToken1);
      expect(resolved1?.items).toHaveLength(2);

      // 4. Rate limit check (using override=1 since memberActor just created a share)
      await expect(
        createPortfolioShareService(
          memberActor,
          { portfolioPublicIds: [pub1] },
          ctx,
          { publicSiteOrigin: "https://fedonix.example", rateLimitMaxOverride: 1 },
        ),
      ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });

      // 5. Regenerate as SUPER_ADMIN -> old token returns null (404), new token works
      const regen = await regeneratePortfolioShareService(
        superAdminActor,
        { sharePublicId: created.sharePublicId },
        ctx,
        opts,
      );
      const rawToken2 = regen.shareUrl.split("/s/")[1]!;
      expect(rawToken2).not.toBe(rawToken1);
      expect(await getPublicShareByToken(rawToken1)).toBeNull();
      expect((await getPublicShareByToken(rawToken2))?.items).toHaveLength(2);

      // 6. Revoke -> immediately returns null (404) and cannot regenerate
      await revokePortfolioShareService(
        memberActor,
        { sharePublicId: created.sharePublicId },
        ctx,
        opts,
      );
      expect(await getPublicShareByToken(rawToken2)).toBeNull();

      await expect(
        regeneratePortfolioShareService(
          memberActor,
          { sharePublicId: created.sharePublicId },
          ctx,
          opts,
        ),
      ).rejects.toThrow(PortfolioShareServiceError);

      // 7. Audit logs contain zero raw tokens, full share URLs, or token hashes
      const logs = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.entityId, created.sharePublicId));
      const actions = logs.map((l) => l.action);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_SHARE_CREATED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_SHARE_REGENERATED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_SHARE_REVOKED);

      const logsJson = JSON.stringify(logs);
      expect(logsJson).not.toContain(rawToken1);
      expect(logsJson).not.toContain(rawToken2);
      expect(logsJson).not.toContain(hashShareToken(rawToken1));
      expect(logsJson).not.toContain("fedonix.example/s/");
    }, 45_000);
  },
);
