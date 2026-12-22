import "@/db/load-env";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  projectAssignments,
  projects,
  users,
} from "@/db/schema";
import { getCurrentBusinessDate, getCurrentBusinessYear } from "@/lib/dates";
import {
  allocateNextSequenceValue,
  CLIENT_SEQUENCE_KEY,
  getProjectSequenceKey,
} from "@/server/codes/sequence";
import {
  archiveClientService,
  createClientService,
  restoreClientService,
  updateClientService,
  type ServiceActor,
} from "@/server/services/clients";
import {
  archiveProjectService,
  createProjectService,
  restoreProjectService,
  updateProjectNotesService,
  updateProjectService,
  updateProjectStatusService,
  updateProjectTeamService,
} from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 2 Live TiDB Concurrency, Rollback, Archival, Completion Date & Audit Integration",
  () => {
    const createdClientPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const customSequenceKeys: string[] = [];
    let hadExistingClientSeq = false;
    let hadExistingProjectSeq = false;
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    let secondMemberPublicId: string;
    const testCtx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase2-qa" };

    beforeAll(async () => {
      const db = getDb();
      const allUsers = await db
        .select({
          id: users.id,
          publicId: users.publicId,
          username: users.username,
          role: users.role,
          isActive: users.isActive,
        })
        .from(users);

      const adminRow = allUsers.find(
        (u) => u.role === "SUPER_ADMIN" && u.isActive,
      );
      const activeMembers = allUsers.filter(
        (u) => u.role === "MEMBER" && u.isActive,
      );

      if (!adminRow || activeMembers.length < 2) {
        throw new Error(
          "Expected bootstrapped TiDB users (1 SUPER_ADMIN + >= 2 active MEMBERs).",
        );
      }

      superAdminActor = {
        id: adminRow.id,
        publicId: adminRow.publicId,
        username: adminRow.username,
        role: "SUPER_ADMIN",
      };
      memberActor = {
        id: activeMembers[0]!.id,
        publicId: activeMembers[0]!.publicId,
        username: activeMembers[0]!.username,
        role: "MEMBER",
      };
      secondMemberPublicId = activeMembers[1]!.publicId;

      const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
      const existingSeqs = await db
        .select()
        .from(codeSequences)
        .where(inArray(codeSequences.sequenceKey, [CLIENT_SEQUENCE_KEY, yearKey]));
      hadExistingClientSeq = existingSeqs.some(
        (s) => s.sequenceKey === CLIENT_SEQUENCE_KEY,
      );
      hadExistingProjectSeq = existingSeqs.some(
        (s) => s.sequenceKey === yearKey,
      );
    }, 30_000);

    afterAll(async () => {
      const db = getDb();
      try {
        if (createdProjectPublicIds.length > 0) {
          const projRows = await db
            .select({ id: projects.id })
            .from(projects)
            .where(inArray(projects.publicId, createdProjectPublicIds));
          const projIds = projRows.map((p) => p.id);
          if (projIds.length > 0) {
            await db
              .delete(projectAssignments)
              .where(inArray(projectAssignments.projectId, projIds));
            await db.delete(projects).where(inArray(projects.id, projIds));
          }
          await db
            .delete(auditLogs)
            .where(
              inArray(auditLogs.projectPublicId, createdProjectPublicIds),
            );
          await db
            .delete(auditLogs)
            .where(inArray(auditLogs.entityId, createdProjectPublicIds));
        }

        if (createdClientPublicIds.length > 0) {
          await db
            .delete(clients)
            .where(inArray(clients.publicId, createdClientPublicIds));
          await db
            .delete(auditLogs)
            .where(inArray(auditLogs.entityId, createdClientPublicIds));
        }

        if (customSequenceKeys.length > 0) {
          await db
            .delete(codeSequences)
            .where(inArray(codeSequences.sequenceKey, customSequenceKeys));
        }

        const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
        if (!hadExistingClientSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, CLIENT_SEQUENCE_KEY));
        }
        if (!hadExistingProjectSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, yearKey));
        }
      } finally {
        await closeDbPool();
      }
    }, 30_000);

    it("handles simultaneous first-time client creation without duplicate codes", async () => {
      const results = await Promise.all([
        createClientService(
          superAdminActor,
          { clientType: "INDIVIDUAL", displayName: "QA Concurrent Client 1" },
          testCtx,
        ),
        createClientService(
          memberActor,
          { clientType: "BUSINESS", displayName: "QA Concurrent Client 2" },
          testCtx,
        ),
        createClientService(
          superAdminActor,
          { clientType: "BUSINESS", displayName: "QA Concurrent Client 3" },
          testCtx,
        ),
        createClientService(
          memberActor,
          { clientType: "INDIVIDUAL", displayName: "QA Concurrent Client 4" },
          testCtx,
        ),
      ]);

      for (const res of results) {
        expect(res.ok, res.error).toBe(true);
        if (res.data) createdClientPublicIds.push(res.data.publicId);
      }

      const codes = results.map((r) => r.data!.clientCode);
      expect(new Set(codes).size).toBe(4);
      for (const code of codes) {
        expect(code).toMatch(/^CL-\d{4,}$/);
      }
    }, 30_000);

    it("handles simultaneous first-time yearly project creation without duplicate codes", async () => {
      const clientPublicId = createdClientPublicIds[0]!;
      const year = getCurrentBusinessYear();

      const results = await Promise.all([
        createProjectService(
          superAdminActor,
          {
            name: "QA Concurrent Project 1",
            clientPublicId,
            projectType: "Custom SaaS",
            status: "INQUIRY",
            assignments: [{ userPublicId: memberActor.publicId, assignmentRole: "Lead" }],
          },
          testCtx,
        ),
        createProjectService(
          memberActor,
          {
            name: "QA Concurrent Project 2",
            clientPublicId,
            projectType: "E-commerce",
            status: "PLANNING",
          },
          testCtx,
        ),
        createProjectService(
          superAdminActor,
          {
            name: "QA Concurrent Project 3",
            clientPublicId,
            projectType: "Brand Portal",
            status: "IN_PROGRESS",
          },
          testCtx,
        ),
      ]);

      for (const res of results) {
        expect(res.ok, res.error).toBe(true);
        if (res.data) createdProjectPublicIds.push(res.data.publicId);
      }

      const codes = results.map((r) => r.data!.projectCode);
      expect(new Set(codes).size).toBe(3);
      for (const code of codes) {
        expect(code).toMatch(new RegExp(`^FDX-${year}-\\d{3,}$`));
      }
    }, 30_000);

    it("rolls back sequence increment atomically if a transaction fails after allocation", async () => {
      const db = getDb();
      const testSeqKey = `TEST_ROLLBACK_${Date.now()}`.slice(0, 32);
      customSequenceKeys.push(testSeqKey);

      // First establish sequence at 1
      const firstVal = await db.transaction((tx) =>
        allocateNextSequenceValue(tx, testSeqKey),
      );
      expect(firstVal).toBe(1);

      // Now allocate (would become 2) then intentionally fail before commit
      await expect(
        db.transaction(async (tx) => {
          const allocated = await allocateNextSequenceValue(tx, testSeqKey);
          expect(allocated).toBe(2);
          throw new Error("Simulated downstream failure");
        }),
      ).rejects.toThrow("Simulated downstream failure");

      // Sequence must remain at 1 and next successful allocation must return 2
      const afterRollbackVal = await db.transaction((tx) =>
        allocateNextSequenceValue(tx, testSeqKey),
      );
      expect(afterRollbackVal).toBe(2);
    }, 20_000);

    it("enforces completion date automation, archival rules, read-only lock, team diffs, and audit privacy", async () => {
      const db = getDb();
      const projectPublicId = createdProjectPublicIds[0]!;
      const clientPublicId = createdClientPublicIds[0]!;
      const todayIst = getCurrentBusinessDate();

      // 1. Active project CANNOT be archived
      const badArchive = await archiveProjectService(
        memberActor,
        { projectPublicId },
        testCtx,
      );
      expect(badArchive.ok).toBe(false);
      expect(badArchive.error).toContain("COMPLETED or CANCELLED");

      // 2. Transition to COMPLETED auto-populates IST date
      const completedRes = await updateProjectStatusService(
        memberActor,
        { projectPublicId, status: "COMPLETED" },
        testCtx,
      );
      expect(completedRes.ok).toBe(true);
      expect(completedRes.data?.actualCompletionDate).toBe(todayIst);

      // 3. Reopening preserves existing completion date
      const reopenRes = await updateProjectStatusService(
        superAdminActor,
        { projectPublicId, status: "IN_PROGRESS" },
        testCtx,
      );
      expect(reopenRes.ok).toBe(true);
      expect(reopenRes.data?.actualCompletionDate).toBe(todayIst);

      // 4. Update internal notes — verify raw note text is NEVER stored in audit_logs
      const secretNotePhrase = "INTERNAL_NOTE_SENTINEL_DO_NOT_LOG_9912";
      const notesRes = await updateProjectNotesService(
        memberActor,
        { projectPublicId, internalNotes: secretNotePhrase },
        testCtx,
      );
      expect(notesRes.ok).toBe(true);

      // 5. Update team assignments (add second member, update first member role)
      const teamRes = await updateProjectTeamService(
        memberActor,
        {
          projectPublicId,
          assignments: [
            { userPublicId: memberActor.publicId, assignmentRole: "Architect" },
            { userPublicId: secondMemberPublicId, assignmentRole: "QA" },
          ],
        },
        testCtx,
      );
      expect(teamRes.ok).toBe(true);
      expect(teamRes.data?.added.length).toBe(1);
      expect(teamRes.data?.updatedRoles.length).toBe(1);

      // 6. Mark COMPLETED again (preserves date) and archive as MEMBER
      await updateProjectStatusService(
        memberActor,
        { projectPublicId, status: "COMPLETED" },
        testCtx,
      );
      const archiveRes = await archiveProjectService(
        memberActor,
        { projectPublicId },
        testCtx,
      );
      expect(archiveRes.ok).toBe(true);

      // 7. Archived project MUST be read-only across all mutations
      const blockedEdit = await updateProjectService(
        superAdminActor,
        {
          projectPublicId,
          name: "Should Fail",
          clientPublicId,
          status: "COMPLETED",
        },
        testCtx,
      );
      expect(blockedEdit.ok).toBe(false);
      expect(blockedEdit.error).toContain("read-only");

      const blockedNotes = await updateProjectNotesService(
        superAdminActor,
        { projectPublicId, internalNotes: "Blocked" },
        testCtx,
      );
      expect(blockedNotes.ok).toBe(false);

      const blockedTeam = await updateProjectTeamService(
        superAdminActor,
        { projectPublicId, assignments: [] },
        testCtx,
      );
      expect(blockedTeam.ok).toBe(false);

      // 8. Restore project preserves COMPLETED status
      const restoreRes = await restoreProjectService(
        superAdminActor,
        { projectPublicId },
        testCtx,
      );
      expect(restoreRes.ok).toBe(true);
      expect(restoreRes.data?.restoredStatus).toBe("COMPLETED");

      // 9. Client archive preserves linked projects & blocks new project creation for archived client
      const clientUpdate = await updateClientService(
        memberActor,
        {
          clientPublicId,
          clientType: "BUSINESS",
          displayName: "QA Client Updated",
          email: "qa@example.com",
        },
        testCtx,
      );
      expect(clientUpdate.ok).toBe(true);

      const clientArch = await archiveClientService(
        memberActor,
        { clientPublicId },
        testCtx,
      );
      expect(clientArch.ok).toBe(true);
      expect(clientArch.data?.linkedProjectCount).toBeGreaterThanOrEqual(3);

      const blockedNewProjForArchivedClient = await createProjectService(
        superAdminActor,
        {
          name: "Should Be Blocked",
          clientPublicId,
          status: "INQUIRY",
        },
        testCtx,
      );
      expect(blockedNewProjForArchivedClient.ok).toBe(false);
      expect(blockedNewProjForArchivedClient.error).toContain("Archived clients");

      const clientRest = await restoreClientService(
        superAdminActor,
        { clientPublicId },
        testCtx,
      );
      expect(clientRest.ok).toBe(true);

      // 10. Audit log verification: project_public_id set, actor recorded, internal notes never persisted
      const projAudits = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.projectPublicId, projectPublicId));
      expect(projAudits.length).toBeGreaterThanOrEqual(6);
      const serializedAudits = JSON.stringify(projAudits);
      expect(serializedAudits).not.toContain(secretNotePhrase);
      expect(projAudits.some((a) => a.action === "PROJECT_CREATED")).toBe(true);
      expect(projAudits.some((a) => a.action === "PROJECT_STATUS_CHANGED")).toBe(true);
      expect(projAudits.some((a) => a.action === "PROJECT_TEAM_UPDATED")).toBe(true);
      expect(projAudits.some((a) => a.action === "PROJECT_NOTES_UPDATED")).toBe(true);
      expect(projAudits.some((a) => a.action === "PROJECT_ARCHIVED")).toBe(true);
      expect(projAudits.some((a) => a.action === "PROJECT_RESTORED")).toBe(true);

      // Verify linked projects still intact after client archive/restore
      const stillExistingProjects = await db
        .select({ publicId: projects.publicId })
        .from(projects)
        .where(
          and(
            inArray(projects.publicId, createdProjectPublicIds),
          ),
        );
      expect(stillExistingProjects.length).toBe(3);
    }, 45_000);
  },
);
