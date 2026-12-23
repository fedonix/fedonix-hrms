import "@/db/load-env";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  companyLedgerEntries,
  financialAccounts,
  projectAssignments,
  projectExpenses,
  projectPaymentRefunds,
  projectPayments,
  projects,
  users,
} from "@/db/schema";
import { getCurrentBusinessYear } from "@/lib/dates";
import { assertMemberAccess } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";
import {
  CLIENT_SEQUENCE_KEY,
  FIN_ACCOUNT_SEQUENCE_KEY,
  getProjectSequenceKey,
  LEDGER_ENTRY_SEQUENCE_KEY,
  PAYMENT_SEQUENCE_KEY,
  PROJECT_EXPENSE_SEQUENCE_KEY,
} from "@/server/codes/sequence";
import { loadProjectFinanceWorkspaceUnchecked } from "@/server/queries/finance";
import {
  createClientService,
  type ServiceActor,
} from "@/server/services/clients";
import {
  createProjectExpenseService,
  createProjectPaymentService,
  updateProjectContractAmountService,
  voidProjectExpenseService,
  voidProjectPaymentService,
} from "@/server/services/finance";
import {
  archiveProjectService,
  createProjectService,
  restoreProjectService,
  updateProjectStatusService,
} from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 4 Live TiDB Project Finance, Calculations, Voiding, Concurrency, IDOR & Audit Integration",
  () => {
    const createdClientPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    let hadExistingClientSeq = false;
    let hadExistingProjectSeq = false;
    let hadExistingPaymentSeq = false;
    let hadExistingExpenseSeq = false;
    let hadExistingLedgerSeq = false;
    let hadExistingAccountSeq = false;
    let hadExistingAccounts = false;

    let allSixActors: ServiceActor[] = [];
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    let unassignedMemberActor: ServiceActor;

    const testCtx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase4-qa" };

    beforeAll(async () => {
      const db = getDb();
      const dbUsers = await db
        .select({
          id: users.id,
          publicId: users.publicId,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
        })
        .from(users);

      const activeUsers = dbUsers.filter((u) => u.isActive);
      expect(activeUsers.length).toBeGreaterThanOrEqual(6);

      // Verify all six active users pass the operational finance guard
      for (const u of activeUsers) {
        const fakeAuthed: AuthenticatedUser = {
          id: u.id,
          publicId: u.publicId,
          username: u.username,
          displayName: u.displayName,
          role: u.role,
          isActive: u.isActive,
          lastLoginAt: new Date(),
          sessionId: 1,
          sessionPublicId: "01TESTSESSION0000000000001",
          sessionExpiresAt: new Date(Date.now() + 3600_000),
        };
        expect(assertMemberAccess(fakeAuthed).publicId).toBe(u.publicId);
      }

      allSixActors = activeUsers.map((u) => ({
        id: u.id,
        publicId: u.publicId,
        username: u.username,
        role: u.role,
      }));
      superAdminActor = allSixActors.find((a) => a.role === "SUPER_ADMIN")!;
      const members = allSixActors.filter((a) => a.role === "MEMBER");
      memberActor = members[0]!;
      unassignedMemberActor = members[1]!;

      const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
      const [existingSeqs, existingAccounts] = await Promise.all([
        db
          .select()
          .from(codeSequences)
          .where(
            inArray(codeSequences.sequenceKey, [
              CLIENT_SEQUENCE_KEY,
              yearKey,
              PAYMENT_SEQUENCE_KEY,
              PROJECT_EXPENSE_SEQUENCE_KEY,
              LEDGER_ENTRY_SEQUENCE_KEY,
              FIN_ACCOUNT_SEQUENCE_KEY,
            ]),
          ),
        db.select({ id: financialAccounts.id }).from(financialAccounts).limit(1),
      ]);

      hadExistingAccounts = existingAccounts.length > 0;
      hadExistingClientSeq = existingSeqs.some(
        (s) => s.sequenceKey === CLIENT_SEQUENCE_KEY,
      );
      hadExistingProjectSeq = existingSeqs.some(
        (s) => s.sequenceKey === yearKey,
      );
      hadExistingPaymentSeq = existingSeqs.some(
        (s) => s.sequenceKey === PAYMENT_SEQUENCE_KEY,
      );
      hadExistingExpenseSeq = existingSeqs.some(
        (s) => s.sequenceKey === PROJECT_EXPENSE_SEQUENCE_KEY,
      );
      hadExistingLedgerSeq = existingSeqs.some(
        (s) => s.sequenceKey === LEDGER_ENTRY_SEQUENCE_KEY,
      );
      hadExistingAccountSeq = existingSeqs.some(
        (s) => s.sequenceKey === FIN_ACCOUNT_SEQUENCE_KEY,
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
            // Clean up Phase 5 synced ledger entries (reversals first due to self-FK)
            await db
              .delete(companyLedgerEntries)
              .where(
                and(
                  inArray(companyLedgerEntries.projectId, projIds),
                  isNotNull(companyLedgerEntries.reversesEntryId),
                ),
              );
            await db
              .delete(companyLedgerEntries)
              .where(inArray(companyLedgerEntries.projectId, projIds));
            await db
              .delete(projectPaymentRefunds)
              .where(inArray(projectPaymentRefunds.projectId, projIds));
            await db
              .delete(projectPayments)
              .where(inArray(projectPayments.projectId, projIds));
            await db
              .delete(projectExpenses)
              .where(inArray(projectExpenses.projectId, projIds));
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

        if (!hadExistingAccounts) {
          await db.delete(financialAccounts);
        }
        const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
        if (!hadExistingLedgerSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, LEDGER_ENTRY_SEQUENCE_KEY));
        }
        if (!hadExistingAccountSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, FIN_ACCOUNT_SEQUENCE_KEY));
        }
        if (!hadExistingPaymentSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, PAYMENT_SEQUENCE_KEY));
        }
        if (!hadExistingExpenseSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, PROJECT_EXPENSE_SEQUENCE_KEY));
        }
        if (!hadExistingProjectSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, yearKey));
        }
        if (!hadExistingClientSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, CLIENT_SEQUENCE_KEY));
        }
      } finally {
        await closeDbPool();
      }
    }, 30_000);

    it("passes canonical ₹15,000 acceptance scenario, fractional paise, multiple entries, and 6-user access independent of assignments", async () => {
      const clientRes = await createClientService(
        superAdminActor,
        { displayName: "QA Finance Client A", clientType: "BUSINESS" },
        testCtx,
      );
      expect(clientRes.ok, clientRes.error).toBe(true);
      createdClientPublicIds.push(clientRes.data!.publicId);

      // Assign ONLY memberActor; all other 5 accounts remain unassigned
      const projARes = await createProjectService(
        superAdminActor,
        {
          name: "QA Finance Canonical Project",
          clientPublicId: clientRes.data!.publicId,
          status: "IN_PROGRESS",
          assignments: [
            { userPublicId: memberActor.publicId, assignmentRole: "Lead" },
          ],
        },
        testCtx,
      );
      expect(projARes.ok, projARes.error).toBe(true);
      const projectAPublicId = projARes.data!.publicId;
      createdProjectPublicIds.push(projectAPublicId);

      // 1. Unassigned member sets contract amount to ₹15,000
      const contractRes = await updateProjectContractAmountService(
        unassignedMemberActor,
        { projectPublicId: projectAPublicId, contractAmountInr: "15000" },
        testCtx,
      );
      expect(contractRes.ok, contractRes.error).toBe(true);
      expect(contractRes.data?.newContractAmountPaise).toBe(1_500_000);

      // 2. Record ₹2,000 Advance payment (with spoofed browser total fields ignored)
      const advPayRes = await createProjectPaymentService(
        memberActor,
        {
          projectPublicId: projectAPublicId,
          paymentType: "ADVANCE",
          amountInr: "2000",
          paymentDate: "2026-12-23",
          paymentMethod: "UPI",
          referenceNumber: "UPI-QA-001",
          description: "Project kickoff advance",
          notes: "SENTINEL_PAYMENT_NOTE_DO_NOT_AUDIT",
          totalReceivedPaise: 999_999_999,
        },
        testCtx,
      );
      expect(advPayRes.ok, advPayRes.error).toBe(true);
      expect(advPayRes.data?.paymentCode).toMatch(/^PAY-\d{4,}$/);

      // 3. Record ₹500 Domain expense
      const domExpRes = await createProjectExpenseService(
        superAdminActor,
        {
          projectPublicId: projectAPublicId,
          category: "Domain",
          amountInr: "500",
          expenseDate: "2026-12-23",
          description: "Domain purchase",
          vendorName: "Namecheap",
          paymentMethod: "CARD",
          notes: "SENTINEL_EXPENSE_NOTE_DO_NOT_AUDIT",
        },
        testCtx,
      );
      expect(domExpRes.ok, domExpRes.error).toBe(true);
      expect(domExpRes.data?.expenseCode).toMatch(/^PEX-\d{4,}$/);

      // 4. Verify exact canonical ₹15,000 acceptance metrics from live TiDB
      const canonical =
        await loadProjectFinanceWorkspaceUnchecked(projectAPublicId);
      expect(canonical).not.toBeNull();
      expect(canonical!.summary.contractAmountPaise).toBe(1_500_000);
      expect(canonical!.summary.totalReceivedPaise).toBe(200_000);
      expect(canonical!.summary.outstandingAmountPaise).toBe(1_300_000);
      expect(canonical!.summary.projectExpensesPaise).toBe(50_000);
      expect(canonical!.summary.availableProjectCashPaise).toBe(150_000);
      expect(canonical!.summary.projectProfitPaise).toBe(1_450_000);

      // 5. Verify ALL 6 accounts can record financial entries regardless of assignment + fractional paise precision
      for (const [idx, actor] of allSixActors.entries()) {
        const payRes = await createProjectPaymentService(
          actor,
          {
            projectPublicId: projectAPublicId,
            paymentType: idx % 2 === 0 ? "MILESTONE" : "PARTIAL",
            amountInr: idx === 0 ? "199.99" : idx === 1 ? "0.01" : "100.00",
            paymentDate: "2026-12-23",
            paymentMethod: "BANK_TRANSFER",
            description: `Payment by @${actor.username}`,
          },
          testCtx,
        );
        expect(payRes.ok, `actor ${actor.username}: ${payRes.error}`).toBe(true);
      }

      // 199.99 + 0.01 + 4 * 100.00 = 600.00 (60_000 paise) + initial 200_000 = 260_000 paise
      const afterSixPayments =
        await loadProjectFinanceWorkspaceUnchecked(projectAPublicId);
      expect(afterSixPayments!.payments.length).toBe(7); // Append-only: never overwrote prior payments
      expect(afterSixPayments!.summary.totalReceivedPaise).toBe(260_000);
      expect(afterSixPayments!.summary.outstandingAmountPaise).toBe(1_240_000);
      expect(afterSixPayments!.summary.availableProjectCashPaise).toBe(210_000);
    }, 45_000);

    it("enforces transactional voiding, mandatory reason, fail-closed audit rollback, and prevents concurrent double-voiding", async () => {
      const db = getDb();
      const projectAPublicId = createdProjectPublicIds[0]!;

      const beforeWs =
        await loadProjectFinanceWorkspaceUnchecked(projectAPublicId);
      const targetPayment = beforeWs!.payments[0]!;
      const targetExpense = beforeWs!.expenses[0]!;
      const beforePaymentCount = beforeWs!.payments.length;
      const beforeExpenseCount = beforeWs!.expenses.length;

      // 1. Blank or < 5 char void reason MUST fail
      const badReasonPay = await voidProjectPaymentService(
        memberActor,
        {
          projectPublicId: projectAPublicId,
          paymentPublicId: targetPayment.publicId,
          voidReason: "dup",
        },
        testCtx,
      );
      expect(badReasonPay.ok).toBe(false);

      const badReasonExp = await voidProjectExpenseService(
        memberActor,
        {
          projectPublicId: projectAPublicId,
          expensePublicId: targetExpense.publicId,
          voidReason: "   ",
        },
        testCtx,
      );
      expect(badReasonExp.ok).toBe(false);

      // 2. Fail-closed audit failure MUST roll back financial inserts & voids atomically
      await expect(
        createProjectPaymentService(
          memberActor,
          {
            projectPublicId: projectAPublicId,
            paymentType: "OTHER",
            amountInr: "777.00",
            paymentDate: "2026-12-23",
            paymentMethod: "CASH",
          },
          testCtx,
          {
            auditWriterOverride: async () => {
              throw new Error("Simulated audit failure on payment create");
            },
          },
        ),
      ).rejects.toThrow("Simulated audit failure on payment create");

      await expect(
        voidProjectPaymentService(
          memberActor,
          {
            projectPublicId: projectAPublicId,
            paymentPublicId: targetPayment.publicId,
            voidReason: "Should roll back when audit fails",
          },
          testCtx,
          {
            auditWriterOverride: async () => {
              throw new Error("Simulated audit failure on payment void");
            },
          },
        ),
      ).rejects.toThrow("Simulated audit failure on payment void");

      const afterRollbackWs =
        await loadProjectFinanceWorkspaceUnchecked(projectAPublicId);
      expect(afterRollbackWs!.payments.length).toBe(beforePaymentCount);
      expect(afterRollbackWs!.expenses.length).toBe(beforeExpenseCount);
      expect(
        afterRollbackWs!.payments.find(
          (p) => p.publicId === targetPayment.publicId,
        )?.isVoided,
      ).toBe(false);

      // 3. Concurrent double-void race: fire 5 simultaneous voids on the same payment
      const concurrentVoids = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          voidProjectPaymentService(
            allSixActors[i % allSixActors.length]!,
            {
              projectPublicId: projectAPublicId,
              paymentPublicId: targetPayment.publicId,
              voidReason: `Concurrent void attempt #${i + 1}`,
            },
            testCtx,
          ),
        ),
      );
      const succeededVoids = concurrentVoids.filter((r) => r.ok);
      const failedVoids = concurrentVoids.filter((r) => !r.ok);
      expect(succeededVoids.length).toBe(1);
      expect(failedVoids.length).toBe(4);

      // Confirm exactly ONE PAYMENT_VOIDED audit event exists for targetPayment
      const voidAudits = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.entityId, targetPayment.publicId));
      expect(
        voidAudits.filter((a) => a.action === "PAYMENT_VOIDED").length,
      ).toBe(1);

      // 4. Void the expense cleanly & verify immediate recalculation
      const voidExpRes = await voidProjectExpenseService(
        unassignedMemberActor,
        {
          projectPublicId: projectAPublicId,
          expensePublicId: targetExpense.publicId,
          voidReason: "Wrong domain invoice attributed to project",
        },
        testCtx,
      );
      expect(voidExpRes.ok, voidExpRes.error).toBe(true);

      // Repeated void on same expense fails cleanly
      const repeatExpVoid = await voidProjectExpenseService(
        superAdminActor,
        {
          projectPublicId: projectAPublicId,
          expensePublicId: targetExpense.publicId,
          voidReason: "Second void attempt should fail",
        },
        testCtx,
      );
      expect(repeatExpVoid.ok).toBe(false);
      expect(repeatExpVoid.error).toContain("already been voided");

      const afterVoidsWs =
        await loadProjectFinanceWorkspaceUnchecked(projectAPublicId);
      expect(afterVoidsWs!.summary.totalReceivedPaise).toBe(
        beforeWs!.summary.totalReceivedPaise - targetPayment.amountPaise,
      );
      expect(afterVoidsWs!.summary.projectExpensesPaise).toBe(0);
      expect(afterVoidsWs!.summary.projectProfitPaise).toBe(1_500_000);
      expect(afterVoidsWs!.voidedPaymentCount).toBe(1);
      expect(afterVoidsWs!.voidedExpenseCount).toBe(1);
    }, 45_000);

    it("handles concurrent ledger inserts, blocks cross-project IDOR, enforces archived read-only mode, and verifies audit trail hygiene", async () => {
      const db = getDb();
      const clientPublicId = createdClientPublicIds[0]!;
      const projectAPublicId = createdProjectPublicIds[0]!;

      // Create second isolated project B
      const projBRes = await createProjectService(
        memberActor,
        {
          name: "QA Finance Isolated Project B",
          clientPublicId,
          status: "PLANNING",
          contractAmountInr: "5000",
        },
        testCtx,
      );
      expect(projBRes.ok, projBRes.error).toBe(true);
      const projectBPublicId = projBRes.data!.publicId;
      createdProjectPublicIds.push(projectBPublicId);

      // 1. Concurrent ledger writes (4 payments + 4 expenses simultaneously on Project B)
      const [payResults, expResults] = await Promise.all([
        Promise.all([
          createProjectPaymentService(
            superAdminActor,
            {
              projectPublicId: projectBPublicId,
              paymentType: "ADVANCE",
              amountInr: "1000.01",
              paymentDate: "2026-12-23",
              paymentMethod: "UPI",
            },
            testCtx,
          ),
          createProjectPaymentService(
            memberActor,
            {
              projectPublicId: projectBPublicId,
              paymentType: "MILESTONE",
              amountInr: "1000.02",
              paymentDate: "2026-12-23",
              paymentMethod: "BANK_TRANSFER",
            },
            testCtx,
          ),
          createProjectPaymentService(
            unassignedMemberActor,
            {
              projectPublicId: projectBPublicId,
              paymentType: "PARTIAL",
              amountInr: "1000.03",
              paymentDate: "2026-12-23",
              paymentMethod: "CASH",
            },
            testCtx,
          ),
          createProjectPaymentService(
            allSixActors[3]!,
            {
              projectPublicId: projectBPublicId,
              paymentType: "FINAL",
              amountInr: "1000.04",
              paymentDate: "2026-12-23",
              paymentMethod: "CARD",
            },
            testCtx,
          ),
        ]),
        Promise.all([
          createProjectExpenseService(
            superAdminActor,
            {
              projectPublicId: projectBPublicId,
              category: "Hosting",
              amountInr: "250.10",
              expenseDate: "2026-12-23",
              description: "Server 1",
            },
            testCtx,
          ),
          createProjectExpenseService(
            memberActor,
            {
              projectPublicId: projectBPublicId,
              category: "Plugin / License",
              amountInr: "250.20",
              expenseDate: "2026-12-23",
              description: "License 1",
            },
            testCtx,
          ),
          createProjectExpenseService(
            unassignedMemberActor,
            {
              projectPublicId: projectBPublicId,
              category: "Custom Tooling",
              amountInr: "250.30",
              expenseDate: "2026-12-23",
              description: "Custom asset",
            },
            testCtx,
          ),
          createProjectExpenseService(
            allSixActors[4]!,
            {
              projectPublicId: projectBPublicId,
              category: "Subcontractor",
              amountInr: "250.40",
              expenseDate: "2026-12-23",
              description: "QA review",
              vendorName: "Independent QA",
            },
            testCtx,
          ),
        ]),
      ]);

      for (const r of [...payResults, ...expResults]) {
        expect(r.ok, r.error).toBe(true);
      }

      const payCodes = payResults.map((r) => r.data!.paymentCode);
      const expCodes = expResults.map((r) => r.data!.expenseCode);
      expect(new Set(payCodes).size).toBe(4);
      expect(new Set(expCodes).size).toBe(4);

      const projBWs =
        await loadProjectFinanceWorkspaceUnchecked(projectBPublicId);
      expect(projBWs!.summary.contractAmountPaise).toBe(500_000);
      expect(projBWs!.summary.totalReceivedPaise).toBe(400_010);
      expect(projBWs!.summary.outstandingAmountPaise).toBe(99_990);
      expect(projBWs!.summary.projectExpensesPaise).toBe(100_100);
      expect(projBWs!.summary.availableProjectCashPaise).toBe(299_910);
      expect(projBWs!.summary.projectProfitPaise).toBe(399_900);

      // 2. Cross-project IDOR prevention: try voiding Project B's payment/expense via Project A
      const projBPaymentId = payResults[0]!.data!.publicId;
      const projBExpenseId = expResults[0]!.data!.publicId;

      const idorPay = await voidProjectPaymentService(
        superAdminActor,
        {
          projectPublicId: projectAPublicId,
          paymentPublicId: projBPaymentId,
          voidReason: "Cross-project IDOR payment void attempt",
        },
        testCtx,
      );
      expect(idorPay.ok).toBe(false);
      expect(idorPay.error).toContain("not found for this project");

      const idorExp = await voidProjectExpenseService(
        superAdminActor,
        {
          projectPublicId: projectAPublicId,
          expensePublicId: projBExpenseId,
          voidReason: "Cross-project IDOR expense void attempt",
        },
        testCtx,
      );
      expect(idorExp.ok).toBe(false);
      expect(idorExp.error).toContain("not found for this project");

      // 3. Archived project read-only enforcement on server
      await updateProjectStatusService(
        superAdminActor,
        { projectPublicId: projectBPublicId, status: "COMPLETED" },
        testCtx,
      );
      const archRes = await archiveProjectService(
        superAdminActor,
        { projectPublicId: projectBPublicId },
        testCtx,
      );
      expect(archRes.ok, archRes.error).toBe(true);

      // Reading finance workspace remains allowed
      const archivedRead =
        await loadProjectFinanceWorkspaceUnchecked(projectBPublicId);
      expect(archivedRead?.project.isArchived).toBe(true);
      expect(archivedRead?.summary.totalReceivedPaise).toBe(400_010);

      // All 5 mutations MUST be blocked server-side
      const blockedContract = await updateProjectContractAmountService(
        superAdminActor,
        { projectPublicId: projectBPublicId, contractAmountInr: "9000" },
        testCtx,
      );
      expect(blockedContract.ok).toBe(false);
      expect(blockedContract.error).toContain("read-only");

      const blockedPay = await createProjectPaymentService(
        superAdminActor,
        {
          projectPublicId: projectBPublicId,
          paymentType: "OTHER",
          amountInr: "100",
          paymentDate: "2026-12-23",
          paymentMethod: "UPI",
        },
        testCtx,
      );
      expect(blockedPay.ok).toBe(false);
      expect(blockedPay.error).toContain("read-only");

      const blockedExp = await createProjectExpenseService(
        superAdminActor,
        {
          projectPublicId: projectBPublicId,
          category: "Other",
          amountInr: "100",
          expenseDate: "2026-12-23",
          description: "Blocked expense",
        },
        testCtx,
      );
      expect(blockedExp.ok).toBe(false);
      expect(blockedExp.error).toContain("read-only");

      const blockedVoidPay = await voidProjectPaymentService(
        superAdminActor,
        {
          projectPublicId: projectBPublicId,
          paymentPublicId: projBPaymentId,
          voidReason: "Blocked archived void",
        },
        testCtx,
      );
      expect(blockedVoidPay.ok).toBe(false);
      expect(blockedVoidPay.error).toContain("read-only");

      const blockedVoidExp = await voidProjectExpenseService(
        superAdminActor,
        {
          projectPublicId: projectBPublicId,
          expensePublicId: projBExpenseId,
          voidReason: "Blocked archived void",
        },
        testCtx,
      );
      expect(blockedVoidExp.ok).toBe(false);
      expect(blockedVoidExp.error).toContain("read-only");

      // Restore re-enables finance writes
      const restRes = await restoreProjectService(
        superAdminActor,
        { projectPublicId: projectBPublicId },
        testCtx,
      );
      expect(restRes.ok).toBe(true);

      const postRestoreUpdate = await updateProjectContractAmountService(
        memberActor,
        { projectPublicId: projectBPublicId, contractAmountInr: "6000" },
        testCtx,
      );
      expect(postRestoreUpdate.ok, postRestoreUpdate.error).toBe(true);

      // 4. Audit trail verification & zero raw note leakage
      const projAAudits = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.projectPublicId, projectAPublicId));

      const serializedAudits = JSON.stringify(projAAudits);
      expect(serializedAudits).not.toContain(
        "SENTINEL_PAYMENT_NOTE_DO_NOT_AUDIT",
      );
      expect(serializedAudits).not.toContain(
        "SENTINEL_EXPENSE_NOTE_DO_NOT_AUDIT",
      );

      expect(
        projAAudits.some((a) => a.action === "PROJECT_CONTRACT_UPDATED"),
      ).toBe(true);
      expect(projAAudits.some((a) => a.action === "PAYMENT_CREATED")).toBe(
        true,
      );
      expect(projAAudits.some((a) => a.action === "PAYMENT_VOIDED")).toBe(true);
      expect(projAAudits.some((a) => a.action === "EXPENSE_CREATED")).toBe(
        true,
      );
      expect(projAAudits.some((a) => a.action === "EXPENSE_VOIDED")).toBe(true);
    }, 60_000);
  },
);
