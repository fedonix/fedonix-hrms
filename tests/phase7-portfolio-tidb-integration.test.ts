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
import { AUDIT_ACTIONS } from "@/server/audit";
import type { ServiceActor } from "@/server/services/clients";
import { createClientService } from "@/server/services/clients";
import {
  archivePortfolioProjectService,
  createPortfolioProjectService,
  publishPortfolioProjectService,
  reorderPortfolioProjectsService,
  restorePortfolioProjectService,
  toggleFeaturedPortfolioService,
  unpublishPortfolioProjectService,
  updatePortfolioProjectService,
} from "@/server/services/portfolio";
import {
  archiveProjectService,
  createProjectService,
  updateProjectStatusService,
} from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 7 Stage 2 Live TiDB Portfolio Core Integration",
  () => {
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    const ctx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase7-stage2" };

    const createdPortfolioPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const createdClientPublicIds: string[] = [];
    const createdPortfolioImagePublicIds: string[] = [];
    const beforeSequenceKeys = new Set<string>();

    beforeAll(async () => {
      const db = getDb();
      const allUsers = await db.select().from(users);
      const sa = allUsers.find((u) => u.role === "SUPER_ADMIN" && u.isActive);
      const mem = allUsers.find((u) => u.role === "MEMBER" && u.isActive);
      if (!sa || !mem) {
        throw new Error(
          "Expected active SUPER_ADMIN and MEMBER users in TiDB.",
        );
      }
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

      if (createdPortfolioImagePublicIds.length > 0) {
        await db
          .delete(portfolioImages)
          .where(
            inArray(portfolioImages.publicId, createdPortfolioImagePublicIds),
          );
      }

      if (createdPortfolioPublicIds.length > 0) {
        await db
          .delete(portfolioProjects)
          .where(
            inArray(portfolioProjects.publicId, createdPortfolioPublicIds),
          );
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
        await db
          .delete(auditLogs)
          .where(inArray(auditLogs.entityId, entityIds));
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

    it("enforces lifecycle, approval gate, unpublish-before-edit, project link integrity, and fail-closed audit", async () => {
      const db = getDb();
      const suffix = ulid().slice(-6).toLowerCase();

      // 1. Create a test client & projects (active + archived)
      const clientRes = await createClientService(
        memberActor,
        {
          clientType: "BUSINESS",
          displayName: `Stage2 Test Client ${suffix}`,
          email: "private-client@example.com",
          phone: "+919999999999",
          notes: "PRIVATE CLIENT NOTE",
        },
        ctx,
      );
      expect(clientRes.ok).toBe(true);
      createdClientPublicIds.push(clientRes.data!.publicId);

      const projRes = await createProjectService(
        memberActor,
        {
          clientPublicId: clientRes.data!.publicId,
          name: `Stage2 Showcase Project ${suffix}`,
          projectType: "E-Commerce",
          description: "Public-safe description for portfolio prefill test.",
          websiteUrl: "https://example.com",
          internalNotes: "SUPER PRIVATE INTERNAL NOTE",
          contractAmountPaise: 500000,
        },
        ctx,
      );
      expect(projRes.ok).toBe(true);
      createdProjectPublicIds.push(projRes.data!.publicId);

      const archivedProjRes = await createProjectService(
        superAdminActor,
        {
          clientPublicId: clientRes.data!.publicId,
          name: `Stage2 Archived Project ${suffix}`,
        },
        ctx,
      );
      expect(archivedProjRes.ok).toBe(true);
      createdProjectPublicIds.push(archivedProjRes.data!.publicId);

      const completeProj = await updateProjectStatusService(
        superAdminActor,
        { projectPublicId: archivedProjRes.data!.publicId, status: "COMPLETED" },
        ctx,
      );
      expect(completeProj.ok).toBe(true);

      const archProj = await archiveProjectService(
        superAdminActor,
        { projectPublicId: archivedProjRes.data!.publicId },
        ctx,
      );
      expect(archProj.ok).toBe(true);

      // 2. Reject creating portfolio for archived project
      const blockedArchCreate = await createPortfolioProjectService(
        memberActor,
        {
          projectPublicId: archivedProjRes.data!.publicId,
          title: `Blocked Archived ${suffix}`,
          summary: "Summary long enough for validation check.",
        },
        ctx,
      );
      expect(blockedArchCreate.ok).toBe(false);

      // 3. Fail-closed audit rollback on create
      await expect(
        createPortfolioProjectService(
          memberActor,
          {
            projectPublicId: projRes.data!.publicId,
            title: `Rollback Entry ${suffix}`,
            summary: "Summary long enough for rollback verification.",
          },
          ctx,
          { failAuditForTest: true },
        ),
      ).rejects.toThrow("Simulated audit failure");

      const projRow = (
        await db
          .select({ id: projects.id })
          .from(projects)
          .where(eq(projects.publicId, projRes.data!.publicId))
          .limit(1)
      )[0]!;

      const afterRollback = await db
        .select()
        .from(portfolioProjects)
        .where(eq(portfolioProjects.projectId, projRow.id));
      expect(afterRollback).toHaveLength(0);

      // 4. Create portfolio entry as MEMBER
      const createRes = await createPortfolioProjectService(
        memberActor,
        {
          projectPublicId: projRes.data!.publicId,
          title: `Aura Showcase ${suffix}`,
          tagline: "Clean public tagline",
          summary:
            "A comprehensive public-safe summary of the delivered website.",
          industry: "E-Commerce & Retail",
          publicClientLabel: "A Retail Brand",
          services: ["UI/UX Design", "Next.js Build"],
          technologies: ["Next.js", "TiDB"],
          projectUrl: "https://example.com",
          completedOn: "2026-12-01",
          isFeatured: false,
        },
        ctx,
      );
      expect(createRes.ok).toBe(true);
      const p1PublicId = createRes.data!.publicId;
      createdPortfolioPublicIds.push(p1PublicId);

      // 5. Reject duplicate project association
      const dupLink = await createPortfolioProjectService(
        superAdminActor,
        {
          projectPublicId: projRes.data!.publicId,
          title: `Duplicate Link ${suffix}`,
          summary: "Should fail because project is already linked.",
        },
        ctx,
      );
      expect(dupLink.ok).toBe(false);

      // 6. Create second standalone entry as SUPER_ADMIN for reorder testing
      const create2 = await createPortfolioProjectService(
        superAdminActor,
        {
          title: `Standalone Showcase ${suffix}`,
          summary: "Standalone public-safe summary for ordering tests.",
        },
        ctx,
      );
      expect(create2.ok).toBe(true);
      const p2PublicId = create2.data!.publicId;
      createdPortfolioPublicIds.push(p2PublicId);

      // 7. Publish blocked without cover image
      const pubNoCover = await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId, approvalConfirmed: true },
        ctx,
      );
      expect(pubNoCover.ok).toBe(false);
      expect(pubNoCover.error).toMatch(/cover image/i);

      // Insert a cover image without alt text -> still blocked
      const p1Row = (
        await db
          .select()
          .from(portfolioProjects)
          .where(eq(portfolioProjects.publicId, p1PublicId))
          .limit(1)
      )[0]!;

      const imgPublicId = ulid();
      createdPortfolioImagePublicIds.push(imgPublicId);
      const imgInsert = await db.insert(portfolioImages).values({
        publicId: imgPublicId,
        portfolioProjectId: p1Row.id,
        cloudinaryPublicId: `fedonix/portfolio/${p1PublicId}/${imgPublicId}`,
        secureUrl: `https://res.cloudinary.com/fedonix-test/image/upload/v1/fedonix/portfolio/${p1PublicId}/${imgPublicId}.webp`,
        fileFormat: "webp",
        fileSizeBytes: 12000,
        altText: null,
        sortOrder: 0,
        status: "ACTIVE",
        uploadedByUserId: memberActor.id,
      });
      const imgId = Number(imgInsert[0].insertId);
      await db
        .update(portfolioProjects)
        .set({ coverImageId: imgId })
        .where(eq(portfolioProjects.id, p1Row.id));

      const pubNoAlt = await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId, approvalConfirmed: true },
        ctx,
      );
      expect(pubNoAlt.ok).toBe(false);
      expect(pubNoAlt.error).toMatch(/alt text/i);

      // Add alt text
      await db
        .update(portfolioImages)
        .set({ altText: "Aura Showcase homepage preview" })
        .where(eq(portfolioImages.id, imgId));

      // 8. Publish blocked without approvalConfirmed: true
      const pubNoApproval = await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId, approvalConfirmed: false },
        ctx,
      );
      expect(pubNoApproval.ok).toBe(false);

      // 9. Publish succeeds with cover + alt + approval
      const pubOk = await publishPortfolioProjectService(
        superAdminActor,
        { portfolioPublicId: p1PublicId, approvalConfirmed: true },
        ctx,
      );
      expect(pubOk.ok).toBe(true);

      // 10. Direct edit on PUBLISHED entry is blocked
      const editWhilePublished = await updatePortfolioProjectService(
        memberActor,
        {
          portfolioPublicId: p1PublicId,
          title: `Edited While Published ${suffix}`,
          summary: "Should be blocked until unpublished.",
        },
        ctx,
      );
      expect(editWhilePublished.ok).toBe(false);
      expect(editWhilePublished.error).toMatch(/unpublished before editing/i);

      // 11. Unpublish -> clears approvalConfirmed -> edit -> slug locked -> republish
      const unpubRes = await unpublishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId },
        ctx,
      );
      expect(unpubRes.ok).toBe(true);

      const afterUnpub = (
        await db
          .select()
          .from(portfolioProjects)
          .where(eq(portfolioProjects.publicId, p1PublicId))
          .limit(1)
      )[0]!;
      expect(afterUnpub.status).toBe("DRAFT");
      expect(afterUnpub.clientApprovalConfirmed).toBe(false);

      // Slug change after first publish must be rejected
      const slugChangeAttempt = await updatePortfolioProjectService(
        memberActor,
        {
          portfolioPublicId: p1PublicId,
          slug: `new-slug-${suffix}`,
          title: `Aura Showcase Updated ${suffix}`,
          summary: "Updated public-safe summary after unpublishing.",
        },
        ctx,
      );
      expect(slugChangeAttempt.ok).toBe(false);

      // Valid edit keeping original slug
      const validEdit = await updatePortfolioProjectService(
        memberActor,
        {
          portfolioPublicId: p1PublicId,
          slug: afterUnpub.slug,
          title: `Aura Showcase Updated ${suffix}`,
          summary: "Updated public-safe summary after unpublishing.",
        },
        ctx,
      );
      expect(validEdit.ok).toBe(true);

      // Republish with fresh approval
      const repubOk = await publishPortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId, approvalConfirmed: true },
        ctx,
      );
      expect(repubOk.ok).toBe(true);

      // 12. Toggle featured & reorder
      const featRes = await toggleFeaturedPortfolioService(
        memberActor,
        { portfolioPublicId: p1PublicId, isFeatured: true },
        ctx,
      );
      expect(featRes.ok).toBe(true);

      const reorderRes = await reorderPortfolioProjectsService(
        superAdminActor,
        { orderedPublicIds: [p2PublicId, p1PublicId] },
        ctx,
      );
      expect(reorderRes.ok).toBe(true);

      // 13. Archive & restore + invalid transitions
      const restoreNotArchived = await restorePortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId },
        ctx,
      );
      expect(restoreNotArchived.ok).toBe(false);

      const archiveOk = await archivePortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId },
        ctx,
      );
      expect(archiveOk.ok).toBe(true);

      const archiveAgain = await archivePortfolioProjectService(
        memberActor,
        { portfolioPublicId: p1PublicId },
        ctx,
      );
      expect(archiveAgain.ok).toBe(false);

      const restoreOk = await restorePortfolioProjectService(
        superAdminActor,
        { portfolioPublicId: p1PublicId },
        ctx,
      );
      expect(restoreOk.ok).toBe(true);

      // 14. Verify audit logs recorded & contain no private client/note data
      const logs = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, "PORTFOLIO_PROJECT"),
            eq(auditLogs.entityId, p1PublicId),
          ),
        );
      const actions = logs.map((l) => l.action);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_CREATED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_PUBLISHED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_UNPUBLISHED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_UPDATED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_ARCHIVED);
      expect(actions).toContain(AUDIT_ACTIONS.PORTFOLIO_PROJECT_RESTORED);

      const logsJson = JSON.stringify(logs);
      expect(logsJson).not.toContain("PRIVATE CLIENT NOTE");
      expect(logsJson).not.toContain("SUPER PRIVATE INTERNAL NOTE");
      expect(logsJson).not.toContain("private-client@example.com");
      expect(logsJson).not.toContain("9999999999");
    }, 30_000);
  },
);
