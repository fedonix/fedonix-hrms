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
import { generateShareToken, hashShareToken } from "@/server/portfolio/share-token";
import {
  getPublicPortfolioBySlug,
  getPublicShareByToken,
  listPublicPortfolioEntries,
} from "@/server/queries/portfolio-public";
import type { ServiceActor } from "@/server/services/clients";
import {
  archivePortfolioProjectService,
  createPortfolioProjectService,
  publishPortfolioProjectService,
  unpublishPortfolioProjectService,
} from "@/server/services/portfolio";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 7 Stage 4 Live TiDB Public Portfolio & Share-Link Isolation",
  () => {
    let memberActor: ServiceActor;
    const ctx = { ipAddress: "127.0.0.1", userAgent: "vitest-stage4" };
    const createdPortfolioPublicIds: string[] = [];
    const createdSharePublicIds: string[] = [];

    beforeAll(async () => {
      const db = getDb();
      const allUsers = await db.select().from(users);
      const mem = allUsers.find((u) => u.role === "MEMBER" && u.isActive);
      if (!mem) throw new Error("Expected active MEMBER user.");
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
        await db
          .delete(auditLogs)
          .where(inArray(auditLogs.entityId, createdPortfolioPublicIds));
      }
      await closeDbPool();
    });

    it("exposes only PUBLISHED + approved entries, hides Draft/Archived/unapproved, and enforces share-link security", async () => {
      const db = getDb();
      const suffix = ulid().slice(-6).toLowerCase();

      // Create Draft, Published, and Archived entries
      const draftRes = await createPortfolioProjectService(
        memberActor,
        {
          title: `Stage4 Draft ${suffix}`,
          summary: "Draft summary that must never appear publicly.",
        },
        ctx,
      );
      const pubRes = await createPortfolioProjectService(
        memberActor,
        {
          title: `Stage4 Published ${suffix}`,
          tagline: "Approved public tagline",
          summary: "Approved public summary for Stage 4 verification.",
          industry: "Technology",
          publicClientLabel: "Acme Corp",
          services: ["Web Design"],
          technologies: ["Next.js"],
          projectUrl: "https://example.com",
          completedOn: "2026-12-01",
          isFeatured: true,
        },
        ctx,
      );
      createdPortfolioPublicIds.push(
        draftRes.data!.publicId,
        pubRes.data!.publicId,
      );

      const [pubRow] = await db
        .select()
        .from(portfolioProjects)
        .where(eq(portfolioProjects.publicId, pubRes.data!.publicId))
        .limit(1);

      const imgRes = await db.insert(portfolioImages).values({
        publicId: ulid(),
        portfolioProjectId: pubRow!.id,
        cloudinaryPublicId: `fedonix/portfolio/${pubRes.data!.publicId}/cover`,
        secureUrl: `https://res.cloudinary.com/demo/image/upload/v1/fedonix/portfolio/${pubRes.data!.publicId}/cover.webp`,
        fileFormat: "webp",
        fileSizeBytes: 10000,
        altText: "Cover screenshot",
        sortOrder: 0,
        status: "ACTIVE",
        uploadedByUserId: memberActor.id,
      });
      await db
        .update(portfolioProjects)
        .set({ coverImageId: Number(imgRes[0].insertId) })
        .where(eq(portfolioProjects.id, pubRow!.id));

      await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: pubRes.data!.publicId, approvalConfirmed: true },
        ctx,
      );

      // 1. Public gallery & detail show Published entry, exclude Draft
      const gallery = await listPublicPortfolioEntries();
      const pubFound = gallery.find((e) => e.slug === pubRes.data!.slug);
      expect(pubFound).toBeDefined();
      expect(gallery.find((e) => e.slug === draftRes.data!.slug)).toBeUndefined();

      const detail = await getPublicPortfolioBySlug(pubRes.data!.slug);
      expect(detail).not.toBeNull();
      expect(Object.keys(detail!).sort()).toEqual([
        "completedOn",
        "coverImage",
        "galleryImages",
        "industry",
        "isFeatured",
        "projectUrl",
        "publicClientLabel",
        "services",
        "slug",
        "summary",
        "tagline",
        "technologies",
        "title",
      ]);
      expect(await getPublicPortfolioBySlug(draftRes.data!.slug)).toBeNull();

      // 2. Even if status='PUBLISHED', clientApprovalConfirmed=false must block public visibility
      await db
        .update(portfolioProjects)
        .set({ clientApprovalConfirmed: false })
        .where(eq(portfolioProjects.id, pubRow!.id));
      expect(await getPublicPortfolioBySlug(pubRes.data!.slug)).toBeNull();
      await db
        .update(portfolioProjects)
        .set({ clientApprovalConfirmed: true })
        .where(eq(portfolioProjects.id, pubRow!.id));

      // 3. Share-link token hash lookup, expiry, revocation, and malformed token
      const activeToken = generateShareToken();
      const sharePublicId = ulid();
      createdSharePublicIds.push(sharePublicId);
      const shareIns = await db.insert(portfolioShares).values({
        publicId: sharePublicId,
        tokenHash: hashShareToken(activeToken),
        label: "INTERNAL LABEL NEVER EXPOSED",
        messageTemplate: "SHORT",
        createdByUserId: memberActor.id,
      });
      await db.insert(portfolioShareItems).values({
        shareId: Number(shareIns[0].insertId),
        portfolioProjectId: pubRow!.id,
        sortOrder: 0,
      });

      const shareData = await getPublicShareByToken(activeToken);
      expect(shareData?.items).toHaveLength(1);
      expect(JSON.stringify(shareData)).not.toContain("INTERNAL LABEL");

      expect(await getPublicShareByToken("invalid-short-token")).toBeNull();

      // Expired share -> null (404)
      await db
        .update(portfolioShares)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(portfolioShares.publicId, sharePublicId));
      expect(await getPublicShareByToken(activeToken)).toBeNull();

      // Restore expiry, then revoke -> null (404)
      await db
        .update(portfolioShares)
        .set({ expiresAt: null, revokedAt: new Date() })
        .where(eq(portfolioShares.publicId, sharePublicId));
      expect(await getPublicShareByToken(activeToken)).toBeNull();

      // 4. Unpublish immediately removes public visibility
      await unpublishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: pubRes.data!.publicId },
        ctx,
      );
      expect(await getPublicPortfolioBySlug(pubRes.data!.slug)).toBeNull();

      // Archive also returns null publicly
      await archivePortfolioProjectService(
        memberActor,
        { portfolioPublicId: pubRes.data!.publicId },
        ctx,
      );
      expect(await getPublicPortfolioBySlug(pubRes.data!.slug)).toBeNull();
    }, 30_000);
  },
);
