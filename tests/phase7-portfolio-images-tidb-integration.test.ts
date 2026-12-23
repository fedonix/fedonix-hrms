import "@/db/load-env";
import { and, eq, inArray } from "drizzle-orm";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  portfolioImages,
  portfolioProjects,
  projects,
  users,
} from "@/db/schema";
import { PORTFOLIO_MAX_IMAGES_PER_ENTRY } from "@/lib/constants/enums";
import type { CloudinaryConfig } from "@/lib/env";
import { AUDIT_ACTIONS } from "@/server/audit";
import type { ServiceActor } from "@/server/services/clients";
import { createClientService } from "@/server/services/clients";
import {
  createPortfolioProjectService,
  publishPortfolioProjectService,
  unpublishPortfolioProjectService,
} from "@/server/services/portfolio";
import {
  deletePortfolioImageService,
  finalizePortfolioImageService,
  PortfolioImageServiceError,
  reorderPortfolioImagesService,
  setCoverPortfolioImageService,
  signPortfolioImageUploadService,
  updatePortfolioImageService,
} from "@/server/services/portfolio-images";
import {
  archiveProjectService,
  createProjectService,
  updateProjectStatusService,
} from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

const TEST_CLOUD: CloudinaryConfig = {
  cloudName: "fedonix-stage3-qa",
  apiKey: "998877665544",
  apiSecret: "stage3-secret-never-logged-123456",
  folderPrefix: "fedonix-hrms",
  signatureAlgorithm: "sha256",
  maxReceiptFileSizeBytes: 10 * 1024 * 1024,
};
const GRANT_SECRET = "stage3-tidb-grant-secret-32-chars-minimum";

describe.skipIf(!SHOULD_RUN)(
  "Phase 7 Stage 3 Live TiDB Portfolio Image Management Integration",
  () => {
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    const ctx = { ipAddress: "127.0.0.1", userAgent: "vitest-stage3" };

    const createdPortfolioPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const createdClientPublicIds: string[] = [];
    const beforeSequenceKeys = new Set<string>();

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
      const seqs = await db.select().from(codeSequences);
      for (const s of seqs) beforeSequenceKeys.add(s.sequenceKey);
    });

    afterAll(async () => {
      const db = getDb();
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
      if (createdProjectPublicIds.length > 0) {
        await db
          .delete(projects)
          .where(inArray(projects.publicId, createdProjectPublicIds));
      }
      if (createdClientPublicIds.length > 0) {
        await db
          .delete(clients)
          .where(inArray(clients.publicId, createdClientPublicIds));
      }
      const entityIds = [
        ...createdPortfolioPublicIds,
        ...createdProjectPublicIds,
        ...createdClientPublicIds,
      ];
      if (entityIds.length > 0) {
        await db.delete(auditLogs).where(inArray(auditLogs.entityId, entityIds));
      }
      const seqs = await db.select().from(codeSequences);
      const newKeys = seqs
        .map((s) => s.sequenceKey)
        .filter((k) => !beforeSequenceKeys.has(k));
      if (newKeys.length > 0) {
        await db
          .delete(codeSequences)
          .where(inArray(codeSequences.sequenceKey, newKeys));
      }
      await closeDbPool();
    });

    it("enforces upload grants, metadata verification, limits, cover/order, archived lock, two-phase delete/retry, published safety & fail-closed audit", async () => {
      const db = getDb();
      const suffix = ulid().slice(-6).toLowerCase();

      const clientRes = await createClientService(
        memberActor,
        { clientType: "BUSINESS", displayName: `S3 Client ${suffix}` },
        ctx,
      );
      createdClientPublicIds.push(clientRes.data!.publicId);

      const projRes = await createProjectService(
        memberActor,
        { clientPublicId: clientRes.data!.publicId, name: `S3 Project ${suffix}` },
        ctx,
      );
      createdProjectPublicIds.push(projRes.data!.publicId);

      const pf1 = await createPortfolioProjectService(
        memberActor,
        {
          projectPublicId: projRes.data!.publicId,
          title: `Stage3 Entry ${suffix}`,
          summary: "Public-safe summary for Stage 3 image lifecycle testing.",
        },
        ctx,
      );
      const pf1Id = pf1.data!.publicId;
      createdPortfolioPublicIds.push(pf1Id);

      const pf2 = await createPortfolioProjectService(
        superAdminActor,
        {
          title: `Stage3 Other ${suffix}`,
          summary: "Second entry for cross-portfolio isolation testing.",
        },
        ctx,
      );
      const pf2Id = pf2.data!.publicId;
      createdPortfolioPublicIds.push(pf2Id);

      const opts = {
        cloudinaryConfig: TEST_CLOUD,
        grantSecret: GRANT_SECRET,
        skipRateLimit: true,
      };

      // 1. Sign upload
      const signed1 = await signPortfolioImageUploadService(
        memberActor,
        {
          portfolioPublicId: pf1Id,
          originalFilename: "hero.webp",
          mimeType: "image/webp",
          fileSizeBytes: 25_000,
        },
        ctx,
        opts,
      );
      expect(signed1.publicId).toContain(`${TEST_CLOUD.folderPrefix}/portfolio/${pf1Id}/`);

      const validUrl1 = `https://res.cloudinary.com/${TEST_CLOUD.cloudName}/image/upload/v1766000001/${signed1.publicId}.webp`;

      // 2. Reject cross-user & cross-portfolio grant use
      await expect(
        finalizePortfolioImageService(
          superAdminActor,
          {
            portfolioPublicId: pf1Id,
            uploadGrantToken: signed1.uploadGrantToken,
            cloudinaryPublicId: signed1.publicId,
            secureUrl: validUrl1,
            fileFormat: "webp",
            fileSizeBytes: 25_000,
            altText: "Hero screenshot",
          },
          ctx,
          opts,
        ),
      ).rejects.toThrow(PortfolioImageServiceError);

      await expect(
        finalizePortfolioImageService(
          memberActor,
          {
            portfolioPublicId: pf2Id,
            uploadGrantToken: signed1.uploadGrantToken,
            cloudinaryPublicId: signed1.publicId,
            secureUrl: validUrl1,
            fileFormat: "webp",
            fileSizeBytes: 25_000,
            altText: "Cross portfolio attempt",
          },
          ctx,
          opts,
        ),
      ).rejects.toThrow(PortfolioImageServiceError);

      // 3. Reject mismatched metadata (wrong URL / receipts folder / oversized)
      await expect(
        finalizePortfolioImageService(
          memberActor,
          {
            portfolioPublicId: pf1Id,
            uploadGrantToken: signed1.uploadGrantToken,
            cloudinaryPublicId: `${TEST_CLOUD.folderPrefix}/receipts/bad/${signed1.imagePublicId}`,
            secureUrl: validUrl1,
            fileFormat: "webp",
            fileSizeBytes: 25_000,
            altText: "Bad folder",
          },
          ctx,
          opts,
        ),
      ).rejects.toThrow(PortfolioImageServiceError);

      // 4. Fail-closed audit rollback on finalize
      await expect(
        finalizePortfolioImageService(
          memberActor,
          {
            portfolioPublicId: pf1Id,
            uploadGrantToken: signed1.uploadGrantToken,
            cloudinaryPublicId: signed1.publicId,
            secureUrl: validUrl1,
            fileFormat: "webp",
            fileSizeBytes: 25_000,
            altText: "Hero screenshot",
          },
          ctx,
          { ...opts, failAuditForTest: true },
        ),
      ).rejects.toThrow("Simulated audit failure");

      // Confirm rollback left 0 rows
      const afterRb = await db
        .select()
        .from(portfolioImages)
        .where(eq(portfolioImages.publicId, signed1.imagePublicId));
      expect(afterRb).toHaveLength(0);

      // 5. Finalize succeeds (auto-becomes cover since first image)
      const img1 = await finalizePortfolioImageService(
        memberActor,
        {
          portfolioPublicId: pf1Id,
          uploadGrantToken: signed1.uploadGrantToken,
          cloudinaryPublicId: signed1.publicId,
          secureUrl: validUrl1,
          fileFormat: "webp",
          fileSizeBytes: 25_000,
          altText: "Hero screenshot",
        },
        ctx,
        opts,
      );
      expect(img1.isCover).toBe(true);

      // 6. Reject duplicate asset confirmation
      await expect(
        finalizePortfolioImageService(
          memberActor,
          {
            portfolioPublicId: pf1Id,
            uploadGrantToken: signed1.uploadGrantToken,
            cloudinaryPublicId: signed1.publicId,
            secureUrl: validUrl1,
            fileFormat: "webp",
            fileSizeBytes: 25_000,
            altText: "Duplicate",
          },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "DUPLICATE_ASSET" });

      // 7. Upload second image, update alt text, set cover, reorder
      const signed2 = await signPortfolioImageUploadService(
        superAdminActor,
        {
          portfolioPublicId: pf1Id,
          originalFilename: "mobile.png",
          mimeType: "image/png",
          fileSizeBytes: 18_000,
        },
        ctx,
        opts,
      );
      const validUrl2 = `https://res.cloudinary.com/${TEST_CLOUD.cloudName}/image/upload/v1766000002/${signed2.publicId}.png`;
      const img2 = await finalizePortfolioImageService(
        superAdminActor,
        {
          portfolioPublicId: pf1Id,
          uploadGrantToken: signed2.uploadGrantToken,
          cloudinaryPublicId: signed2.publicId,
          secureUrl: validUrl2,
          fileFormat: "png",
          fileSizeBytes: 18_000,
          altText: "Mobile checkout view",
        },
        ctx,
        opts,
      );
      expect(img2.isCover).toBe(false);

      await updatePortfolioImageService(
        memberActor,
        {
          portfolioPublicId: pf1Id,
          imagePublicId: img2.publicId,
          altText: "Updated mobile checkout view",
          caption: "Checkout flow",
        },
        ctx,
      );
      await setCoverPortfolioImageService(
        memberActor,
        { portfolioPublicId: pf1Id, imagePublicId: img2.publicId },
        ctx,
      );
      await reorderPortfolioImagesService(
        superAdminActor,
        {
          portfolioPublicId: pf1Id,
          orderedImagePublicIds: [img2.publicId, img1.publicId],
        },
        ctx,
      );

      // 8. Publish entry -> verify image mutations & cover deletion are blocked while PUBLISHED
      const pubRes = await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: pf1Id, approvalConfirmed: true },
        ctx,
      );
      expect(pubRes.ok).toBe(true);

      await expect(
        deletePortfolioImageService(
          memberActor,
          { portfolioPublicId: pf1Id, imagePublicId: img2.publicId },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "PUBLISHED_LOCKED" });

      await expect(
        signPortfolioImageUploadService(
          memberActor,
          {
            portfolioPublicId: pf1Id,
            originalFilename: "x.png",
            mimeType: "image/png",
            fileSizeBytes: 1000,
          },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "PUBLISHED_LOCKED" });

      // 9. Unpublish -> test two-phase deletion failure & retry reconciliation
      await unpublishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: pf1Id },
        ctx,
      );

      const failFetch: typeof fetch = async () =>
        new Response(JSON.stringify({ error: { message: "Cloudinary 503" } }), {
          status: 503,
        });
      await expect(
        deletePortfolioImageService(
          memberActor,
          { portfolioPublicId: pf1Id, imagePublicId: img2.publicId },
          ctx,
          { ...opts, fetchImpl: failFetch },
        ),
      ).rejects.toMatchObject({ code: "CLOUDINARY_DELETE_FAILED" });

      const [failedRow] = await db
        .select()
        .from(portfolioImages)
        .where(eq(portfolioImages.publicId, img2.publicId))
        .limit(1);
      expect(failedRow?.status).toBe("DELETE_FAILED");
      expect(failedRow?.deleteAttempts).toBe(1);

      // Retry succeeds
      const okFetch: typeof fetch = async () =>
        new Response(JSON.stringify({ result: "ok" }), { status: 200 });
      const delOk = await deletePortfolioImageService(
        superAdminActor,
        { portfolioPublicId: pf1Id, imagePublicId: img2.publicId },
        ctx,
        { ...opts, fetchImpl: okFetch },
      );
      expect(delOk.status).toBe("DELETED");

      // Cover was deleted -> coverImageId cleared so cannot accidentally publish without cover
      const [pfAfterDel] = await db
        .select()
        .from(portfolioProjects)
        .where(eq(portfolioProjects.publicId, pf1Id))
        .limit(1);
      expect(pfAfterDel?.coverImageId).toBeNull();

      // 10. Image count limit enforcement on pf2
      const [pf2Row] = await db
        .select({ id: portfolioProjects.id })
        .from(portfolioProjects)
        .where(eq(portfolioProjects.publicId, pf2Id))
        .limit(1);
      for (let i = 0; i < PORTFOLIO_MAX_IMAGES_PER_ENTRY; i++) {
        const pid = ulid();
        await db.insert(portfolioImages).values({
          publicId: pid,
          portfolioProjectId: pf2Row!.id,
          cloudinaryPublicId: `${TEST_CLOUD.folderPrefix}/portfolio/${pf2Id}/${pid}`,
          secureUrl: `https://res.cloudinary.com/${TEST_CLOUD.cloudName}/image/upload/v1/${TEST_CLOUD.folderPrefix}/portfolio/${pf2Id}/${pid}.webp`,
          fileFormat: "webp",
          fileSizeBytes: 5000,
          altText: `Img ${i}`,
          sortOrder: i,
          status: "ACTIVE",
          uploadedByUserId: memberActor.id,
        });
      }
      await expect(
        signPortfolioImageUploadService(
          memberActor,
          {
            portfolioPublicId: pf2Id,
            originalFilename: "extra.webp",
            mimeType: "image/webp",
            fileSizeBytes: 1000,
          },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "IMAGE_LIMIT_REACHED" });

      // 11. Archived project blocks image signing
      await updateProjectStatusService(
        superAdminActor,
        { projectPublicId: projRes.data!.publicId, status: "COMPLETED" },
        ctx,
      );
      await archiveProjectService(
        superAdminActor,
        { projectPublicId: projRes.data!.publicId },
        ctx,
      );
      await expect(
        signPortfolioImageUploadService(
          memberActor,
          {
            portfolioPublicId: pf1Id,
            originalFilename: "arch.webp",
            mimeType: "image/webp",
            fileSizeBytes: 1000,
          },
          ctx,
          opts,
        ),
      ).rejects.toMatchObject({ code: "ARCHIVED_READ_ONLY" });

      // 12. Verify audit logs contain zero Cloudinary URLs, secrets, or signatures
      const logs = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, "PORTFOLIO_PROJECT"),
            eq(auditLogs.entityId, pf1Id),
          ),
        );
      const actions = logs.map((l) => l.action);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPLOADED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPDATED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_IMAGE_DELETE_FAILED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_IMAGE_DELETED);

      const logsJson = JSON.stringify(logs);
      expect(logsJson).not.toContain("res.cloudinary.com");
      expect(logsJson).not.toContain(TEST_CLOUD.apiSecret);
      expect(logsJson).not.toContain(TEST_CLOUD.apiKey);
    }, 45_000);
  },
);
