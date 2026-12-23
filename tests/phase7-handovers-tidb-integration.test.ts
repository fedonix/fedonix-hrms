import "@/db/load-env";
import { eq, inArray } from "drizzle-orm";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  credentials,
  credentialFields,
  handoverItems,
  projectHandovers,
  projects,
  users,
} from "@/db/schema";
import { AUDIT_ACTIONS } from "@/server/audit";
import type { ServiceActor } from "@/server/services/clients";
import { createClientService } from "@/server/services/clients";
import { createCredentialService } from "@/server/services/credentials";
import {
  addHandoverItemService,
  completeHandoverService,
  createHandoverService,
  deleteHandoverItemService,
  reorderHandoverItemsService,
  reopenHandoverService,
  toggleHandoverItemService,
  updateHandoverDetailsService,
} from "@/server/services/handovers";
import {
  archiveProjectService,
  createProjectService,
  updateProjectStatusService,
} from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 7 Stage 6 Live TiDB Handovers Integration",
  () => {
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    const ctx = { ipAddress: "127.0.0.1", userAgent: "vitest-stage6" };

    const createdHandoverPublicIds: string[] = [];
    const createdCredentialPublicIds: string[] = [];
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
      if (createdHandoverPublicIds.length > 0) {
        const hRows = await db
          .select({ id: projectHandovers.id })
          .from(projectHandovers)
          .where(inArray(projectHandovers.publicId, createdHandoverPublicIds));
        const hIds = hRows.map((r) => r.id);
        if (hIds.length > 0) {
          await db
            .delete(handoverItems)
            .where(inArray(handoverItems.handoverId, hIds));
        }
        await db
          .delete(projectHandovers)
          .where(inArray(projectHandovers.publicId, createdHandoverPublicIds));
      }
      if (createdCredentialPublicIds.length > 0) {
        const cRows = await db
          .select({ id: credentials.id })
          .from(credentials)
          .where(inArray(credentials.publicId, createdCredentialPublicIds));
        const cIds = cRows.map((r) => r.id);
        if (cIds.length > 0) {
          await db
            .delete(credentialFields)
            .where(inArray(credentialFields.credentialId, cIds));
        }
        await db
          .delete(credentials)
          .where(inArray(credentials.publicId, createdCredentialPublicIds));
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
        ...createdHandoverPublicIds,
        ...createdCredentialPublicIds,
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

    it("enforces one-per-project, checklist/deliverables/cred-refs, completion gate, read-only lock, reopen reason, archived lock & fail-closed audit", async () => {
      const db = getDb();
      const suffix = ulid().slice(-6).toLowerCase();

      // 1. Setup 2 clients & 2 projects
      const c1 = await createClientService(
        memberActor,
        { clientType: "BUSINESS", displayName: `S6 Client1 ${suffix}` },
        ctx,
      );
      const c2 = await createClientService(
        memberActor,
        { clientType: "BUSINESS", displayName: `S6 Client2 ${suffix}` },
        ctx,
      );
      createdClientPublicIds.push(c1.data!.publicId, c2.data!.publicId);

      const p1 = await createProjectService(
        memberActor,
        { clientPublicId: c1.data!.publicId, name: `S6 Project1 ${suffix}` },
        ctx,
      );
      const p2 = await createProjectService(
        superAdminActor,
        { clientPublicId: c2.data!.publicId, name: `S6 Project2 ${suffix}` },
        ctx,
      );
      createdProjectPublicIds.push(p1.data!.publicId, p2.data!.publicId);

      // Create credential on p1 and another on p2 (cross-project!)
      const cred1 = await createCredentialService(
        memberActor,
        {
          clientPublicId: c1.data!.publicId,
          projectPublicId: p1.data!.publicId,
          name: `P1 Hosting ${suffix}`,
          platform: "Vercel",
          loginUrl: "https://vercel.com",
          fields: [
            {
              label: "API Token",
              fieldScope: "CUSTOM",
              fieldType: "SECRET",
              value: "super-secret-vault-value-never-in-handover",
            },
          ],
        },
        ctx,
      );
      const cred2 = await createCredentialService(
        superAdminActor,
        {
          clientPublicId: c2.data!.publicId,
          projectPublicId: p2.data!.publicId,
          name: `P2 Other ${suffix}`,
          platform: "AWS",
          fields: [
            {
              label: "Password",
              fieldScope: "STANDARD_PASSWORD",
              fieldType: "SECRET",
              value: "other-project-secret",
            },
          ],
        },
        ctx,
      );
      createdCredentialPublicIds.push(
        cred1.data!.publicId,
        cred2.data!.publicId,
      );

      // 2. Fail-closed audit rollback on create
      await expect(
        createHandoverService(
          memberActor,
          { projectPublicId: p1.data!.publicId },
          ctx,
          { failAuditForTest: true },
        ),
      ).rejects.toThrow("Simulated audit failure");

      // 3. Create handover as MEMBER & enforce 1 per project
      const hoRes = await createHandoverService(
        memberActor,
        { projectPublicId: p1.data!.publicId },
        ctx,
      );
      expect(hoRes.ok).toBe(true);
      const hoId = hoRes.data!.publicId;
      createdHandoverPublicIds.push(hoId);

      const dupHo = await createHandoverService(
        superAdminActor,
        { projectPublicId: p1.data!.publicId },
        ctx,
      );
      expect(dupHo.ok).toBe(false);

      // 4. Reject secret-like text in hosting notes
      const badSecret = await updateHandoverDetailsService(
        memberActor,
        {
          handoverPublicId: hoId,
          trainingStatus: "PENDING",
          hostingNotes: "api_key=sk_live_abcdefghijklmnop",
        },
        ctx,
      );
      expect(badSecret.ok).toBe(false);

      // Valid details update
      const okDetails = await updateHandoverDetailsService(
        memberActor,
        {
          handoverPublicId: hoId,
          hostingProvider: "Vercel",
          hostingNotes: "Production branch main",
          domainName: "aura.example.com",
          domainRegistrar: "Cloudflare",
          trainingStatus: "COMPLETED",
          handoverNotes: "SECRET INTERNAL HANDOVER NOTE BODY",
        },
        ctx,
      );
      expect(okDetails.ok).toBe(true);

      // 5. Reject cross-project credential reference
      const crossCred = await addHandoverItemService(
        memberActor,
        {
          handoverPublicId: hoId,
          item: {
            itemType: "CREDENTIAL_REFERENCE",
            title: "Other project AWS",
            credentialPublicId: cred2.data!.publicId,
          },
        },
        ctx,
      );
      expect(crossCred.ok).toBe(false);

      // Valid same-project credential reference
      const okCred = await addHandoverItemService(
        memberActor,
        {
          handoverPublicId: hoId,
          item: {
            itemType: "CREDENTIAL_REFERENCE",
            title: "Vercel Account",
            credentialPublicId: cred1.data!.publicId,
            isRequired: true,
          },
        },
        ctx,
      );
      expect(okCred.ok).toBe(true);

      // Add deliverable + delete a second deliverable + reorder checklist
      const deliv1 = await addHandoverItemService(
        superAdminActor,
        {
          handoverPublicId: hoId,
          item: {
            itemType: "DELIVERABLE",
            title: "Source Repository",
            linkUrl: "https://github.com/example/repo",
            isRequired: false,
          },
        },
        ctx,
      );
      expect(deliv1.ok).toBe(true);

      const deliv2 = await addHandoverItemService(
        memberActor,
        {
          handoverPublicId: hoId,
          item: {
            itemType: "DELIVERABLE",
            title: "Temp Deliverable",
            isRequired: false,
          },
        },
        ctx,
      );
      await deleteHandoverItemService(
        memberActor,
        { handoverPublicId: hoId, itemPublicId: deliv2.data!.itemPublicId },
        ctx,
      );

      // 6. Completion blocked while required items are open
      const blockedComplete = await completeHandoverService(
        memberActor,
        { handoverPublicId: hoId, confirmationText: "COMPLETE" },
        ctx,
      );
      expect(blockedComplete.ok).toBe(false);

      // Complete all required items
      const [hoRow] = await db
        .select()
        .from(projectHandovers)
        .where(eq(projectHandovers.publicId, hoId))
        .limit(1);
      const items = await db
        .select()
        .from(handoverItems)
        .where(eq(handoverItems.handoverId, hoRow!.id));

      const checklistIds = items
        .filter((i) => i.itemType === "CHECKLIST")
        .map((i) => i.publicId);
      await reorderHandoverItemsService(
        memberActor,
        {
          handoverPublicId: hoId,
          itemType: "CHECKLIST",
          orderedItemPublicIds: [...checklistIds].reverse(),
        },
        ctx,
      );

      for (const item of items.filter((i) => i.isRequired)) {
        await toggleHandoverItemService(
          memberActor,
          { handoverPublicId: hoId, itemPublicId: item.publicId, isDone: true },
          ctx,
        );
      }

      // 7. Complete handover as SUPER_ADMIN -> project status stays unchanged
      const completeOk = await completeHandoverService(
        superAdminActor,
        {
          handoverPublicId: hoId,
          confirmationText: "COMPLETE",
          clientAcceptanceNote: "Client signed off",
        },
        ctx,
      );
      expect(completeOk.ok).toBe(true);

      const [projAfter] = await db
        .select({ status: projects.status })
        .from(projects)
        .where(eq(projects.publicId, p1.data!.publicId))
        .limit(1);
      expect(projAfter?.status).toBe("INQUIRY"); // never silently altered!

      // 8. Completed handover is read-only
      const editCompleted = await updateHandoverDetailsService(
        memberActor,
        {
          handoverPublicId: hoId,
          trainingStatus: "COMPLETED",
          hostingProvider: "Changed",
        },
        ctx,
      );
      expect(editCompleted.ok).toBe(false);

      // 9. Reopen requires reason -> succeeds with reason
      const reopenBad = await reopenHandoverService(
        memberActor,
        { handoverPublicId: hoId, reason: "ab" },
        ctx,
      );
      expect(reopenBad.ok).toBe(false);

      const reopenOk = await reopenHandoverService(
        memberActor,
        {
          handoverPublicId: hoId,
          reason: "Client requested DNS verification update",
        },
        ctx,
      );
      expect(reopenOk.ok).toBe(true);

      // 10. Archived project blocks handover edits
      await updateProjectStatusService(
        superAdminActor,
        { projectPublicId: p1.data!.publicId, status: "COMPLETED" },
        ctx,
      );
      await archiveProjectService(
        superAdminActor,
        { projectPublicId: p1.data!.publicId },
        ctx,
      );
      const editArchived = await updateHandoverDetailsService(
        memberActor,
        {
          handoverPublicId: hoId,
          trainingStatus: "COMPLETED",
          hostingProvider: "Blocked",
        },
        ctx,
      );
      expect(editArchived.ok).toBe(false);

      // 11. Verify audit logs exclude note bodies & credential secrets
      const logs = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.entityId, hoId));
      const actions = logs.map((l) => l.action);
      expect(actions).toContain(AUDIT_ACTIONS.HANDOVER_CREATED);
      expect(actions).toContain(AUDIT_ACTIONS.HANDOVER_UPDATED);
      expect(actions).toContain(AUDIT_ACTIONS.HANDOVER_CREDENTIAL_REFERENCED);
      expect(actions).toContain(AUDIT_ACTIONS.HANDOVER_COMPLETED);
      expect(actions).toContain(AUDIT_ACTIONS.HANDOVER_REOPENED);

      const logsJson = JSON.stringify(logs);
      expect(logsJson).not.toContain("SECRET INTERNAL HANDOVER NOTE BODY");
      expect(logsJson).not.toContain(
        "super-secret-vault-value-never-in-handover",
      );
    }, 45_000);
  },
);
