import "@/db/load-env";
import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  accountTransfers,
  auditLogs,
  clients,
  codeSequences,
  companyExpenses,
  companyLedgerEntries,
  companyOtherIncomes,
  employees,
  employeeSalaryRevisions,
  financialAccounts,
  projectAssignments,
  projectExpenses,
  projectPaymentRefunds,
  projectPayments,
  projects,
  salaryPayments,
  salaryPeriods,
  users,
} from "@/db/schema";
import { getCurrentBusinessYear } from "@/lib/dates";
import {
  ACCOUNT_TRANSFER_SEQUENCE_KEY,
  CLIENT_SEQUENCE_KEY,
  COMPANY_EXPENSE_SEQUENCE_KEY,
  COMPANY_INCOME_SEQUENCE_KEY,
  EMPLOYEE_SEQUENCE_KEY,
  FIN_ACCOUNT_SEQUENCE_KEY,
  getProjectSequenceKey,
  LEDGER_ENTRY_SEQUENCE_KEY,
  PAYMENT_SEQUENCE_KEY,
  PROJECT_EXPENSE_SEQUENCE_KEY,
  PROJECT_REFUND_SEQUENCE_KEY,
  SALARY_PAYMENT_SEQUENCE_KEY,
  SALARY_PERIOD_SEQUENCE_KEY,
} from "@/server/codes/sequence";
import {
  loadFinancialAccountsAndCashPositionUnchecked,
  loadPeriodCashFlowUnchecked,
} from "@/server/queries/company-finance";
import { loadEmployeeProfileUnchecked } from "@/server/queries/employees";
import { loadProjectFinanceWorkspaceUnchecked } from "@/server/queries/finance";
import { loadMonthlySalaryWorkspaceUnchecked } from "@/server/queries/salaries";
import {
  createClientService,
  type ServiceActor,
} from "@/server/services/clients";
import {
  adjustAccountOpeningBalanceService,
  createAccountTransferService,
  createFinancialAccountService,
  reconcileHistoricalLedgerAccountService,
  recordAccountOpeningBalanceService,
  voidAccountTransferService,
} from "@/server/services/company-accounts";
import {
  createCompanyExpenseService,
  voidCompanyExpenseService,
} from "@/server/services/company-expenses";
import {
  createCompanyOtherIncomeService,
  voidCompanyOtherIncomeService,
} from "@/server/services/company-income";
import { syncDefaultAccountsAndHistoricalLedgerService } from "@/server/services/company-ledger";
import {
  createEmployeeService,
  createSalaryRevisionService,
} from "@/server/services/employees";
import {
  createProjectExpenseService,
  createProjectPaymentRefundService,
  createProjectPaymentService,
  voidProjectExpenseService,
  voidProjectPaymentRefundService,
  voidProjectPaymentService,
} from "@/server/services/finance";
import { createProjectService } from "@/server/services/projects";
import {
  createSalaryPaymentService,
  generateSalaryPeriodsService,
  updateSalaryPeriodService,
  voidSalaryPaymentService,
} from "@/server/services/salaries";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 5 Live TiDB Company Finance, Cash Register, Refunds, Salaries, Concurrency & Audit Integration",
  () => {
    const testCtx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase5-qa" };
    let allSixActors: ServiceActor[] = [];
    let superAdminActor: ServiceActor;
    let memberA: ServiceActor;
    let memberB: ServiceActor;

    const createdClientPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const createdAccountPublicIds: string[] = [];
    const createdCompanyExpensePublicIds: string[] = [];
    const createdIncomePublicIds: string[] = [];
    const createdTransferPublicIds: string[] = [];
    const createdEmployeePublicIds: string[] = [];
    const createdLedgerPublicIds: string[] = [];

    let hadExistingAccounts = false;
    let existingSequenceKeys = new Set<string>();
    let existingSequenceValues = new Map<string, number>();
    let existingAuditMaxId = 0;
    let existingLedgerMaxId = 0;
    let baselineCash: Awaited<
      ReturnType<typeof loadFinancialAccountsAndCashPositionUnchecked>
    >["cashPosition"];
    let baselineDecFlow: Awaited<ReturnType<typeof loadPeriodCashFlowUnchecked>>;

    beforeAll(async () => {
      const db = getDb();
      const [dbUsers, accs, seqs, lastAudit, lastLedger] = await Promise.all([
        db
          .select({
            id: users.id,
            publicId: users.publicId,
            username: users.username,
            role: users.role,
            isActive: users.isActive,
          })
          .from(users),
        db.select({ id: financialAccounts.id }).from(financialAccounts).limit(1),
        db
          .select({
            key: codeSequences.sequenceKey,
            lastValue: codeSequences.lastValue,
          })
          .from(codeSequences),
        db.select({ id: auditLogs.id }).from(auditLogs),
        db.select({ id: companyLedgerEntries.id }).from(companyLedgerEntries),
      ]);

      const active = dbUsers.filter((u) => u.isActive);
      expect(active.length).toBeGreaterThanOrEqual(6);
      allSixActors = active.map((u) => ({
        id: u.id,
        publicId: u.publicId,
        username: u.username,
        role: u.role,
      }));
      superAdminActor = allSixActors.find((a) => a.role === "SUPER_ADMIN")!;
      const members = allSixActors.filter((a) => a.role === "MEMBER");
      memberA = members[0]!;
      memberB = members[1]!;

      hadExistingAccounts = accs.length > 0;
      existingSequenceKeys = new Set(seqs.map((s) => s.key));
      existingSequenceValues = new Map(seqs.map((s) => [s.key, s.lastValue]));
      existingAuditMaxId = lastAudit.reduce(
        (max, r) => (r.id > max ? r.id : max),
        0,
      );
      existingLedgerMaxId = lastLedger.reduce(
        (max, r) => (r.id > max ? r.id : max),
        0,
      );

      baselineCash = (await loadFinancialAccountsAndCashPositionUnchecked())
        .cashPosition;
      baselineDecFlow = await loadPeriodCashFlowUnchecked(
        "2026-12-01",
        "2026-12-31",
      );
    }, 30_000);

    afterAll(async () => {
      const db = getDb();
      try {
        // 1. Delete ONLY ledger entries created during this test run (preserve real company records!)
        await db
          .delete(companyLedgerEntries)
          .where(
            and(
              gt(companyLedgerEntries.id, existingLedgerMaxId),
              isNotNull(companyLedgerEntries.reversesEntryId),
            ),
          );
        await db
          .delete(companyLedgerEntries)
          .where(gt(companyLedgerEntries.id, existingLedgerMaxId));

        if (createdEmployeePublicIds.length > 0) {
          const empRows = await db
            .select({ id: employees.id })
            .from(employees)
            .where(inArray(employees.publicId, createdEmployeePublicIds));
          const empIds = empRows.map((e) => e.id);
          if (empIds.length > 0) {
            await db
              .delete(salaryPayments)
              .where(inArray(salaryPayments.employeeId, empIds));
            await db
              .delete(salaryPeriods)
              .where(inArray(salaryPeriods.employeeId, empIds));
            await db
              .delete(employeeSalaryRevisions)
              .where(inArray(employeeSalaryRevisions.employeeId, empIds));
            await db.delete(employees).where(inArray(employees.id, empIds));
          }
        }

        if (createdCompanyExpensePublicIds.length > 0) {
          await db
            .delete(companyExpenses)
            .where(
              inArray(companyExpenses.publicId, createdCompanyExpensePublicIds),
            );
        }
        if (createdIncomePublicIds.length > 0) {
          await db
            .delete(companyOtherIncomes)
            .where(inArray(companyOtherIncomes.publicId, createdIncomePublicIds));
        }
        if (createdTransferPublicIds.length > 0) {
          await db
            .delete(accountTransfers)
            .where(inArray(accountTransfers.publicId, createdTransferPublicIds));
        }

        if (createdProjectPublicIds.length > 0) {
          const projRows = await db
            .select({ id: projects.id })
            .from(projects)
            .where(inArray(projects.publicId, createdProjectPublicIds));
          const projIds = projRows.map((p) => p.id);
          if (projIds.length > 0) {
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
        }

        if (createdClientPublicIds.length > 0) {
          await db
            .delete(clients)
            .where(inArray(clients.publicId, createdClientPublicIds));
        }

        if (createdAccountPublicIds.length > 0) {
          await db
            .delete(financialAccounts)
            .where(inArray(financialAccounts.publicId, createdAccountPublicIds));
        }
        if (!hadExistingAccounts) {
          await db.delete(financialAccounts);
        }

        // Remove only QA audit rows generated during this suite
        const qaAuditRows = await db
          .select({ id: auditLogs.id })
          .from(auditLogs)
          .where(eq(auditLogs.userAgent, testCtx.userAgent));
        const qaAuditIds = qaAuditRows
          .map((r) => r.id)
          .filter((id) => id > existingAuditMaxId);
        if (qaAuditIds.length > 0) {
          await db.delete(auditLogs).where(inArray(auditLogs.id, qaAuditIds));
        }

        const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
        const phase5SeqKeys = [
          CLIENT_SEQUENCE_KEY,
          yearKey,
          PAYMENT_SEQUENCE_KEY,
          PROJECT_EXPENSE_SEQUENCE_KEY,
          PROJECT_REFUND_SEQUENCE_KEY,
          FIN_ACCOUNT_SEQUENCE_KEY,
          LEDGER_ENTRY_SEQUENCE_KEY,
          COMPANY_EXPENSE_SEQUENCE_KEY,
          COMPANY_INCOME_SEQUENCE_KEY,
          ACCOUNT_TRANSFER_SEQUENCE_KEY,
          EMPLOYEE_SEQUENCE_KEY,
          SALARY_PERIOD_SEQUENCE_KEY,
          SALARY_PAYMENT_SEQUENCE_KEY,
        ];
        for (const key of phase5SeqKeys) {
          if (!existingSequenceKeys.has(key)) {
            await db
              .delete(codeSequences)
              .where(eq(codeSequences.sequenceKey, key));
          } else {
            const prevVal = existingSequenceValues.get(key);
            if (prevVal !== undefined) {
              await db
                .update(codeSequences)
                .set({ lastValue: prevVal })
                .where(eq(codeSequences.sequenceKey, key));
            }
          }
        }
      } finally {
        await closeDbPool();
      }
    }, 45_000);

    it("bootstraps default accounts, handles immutable opening balances + adjustments, project sync, genuine client refunds, operating expenses, other income, and internal transfers", async () => {
      const db = getDb();

      // 1. Bootstrap default 2 accounts (Primary Bank + Cash Drawer)
      const syncRes = await syncDefaultAccountsAndHistoricalLedgerService(
        memberA,
        testCtx,
      );
      expect(syncRes.ok).toBe(true);

      const initialCash = await loadFinancialAccountsAndCashPositionUnchecked();
      const bankAcc = initialCash.accounts.find((a) => a.isDefaultBank)!;
      const cashAcc = initialCash.accounts.find((a) => a.isDefaultCash)!;
      expect(bankAcc).toBeDefined();
      expect(cashAcc).toBeDefined();

      // 2. Add isolated QA Bank, QA Cash & QA UPI accounts to test opening balances non-destructively
      const qaBankRes = await createFinancialAccountService(
        memberA,
        {
          name: "QA Isolated Bank Account",
          accountType: "BANK",
          institutionName: "QA Bank",
        },
        testCtx,
      );
      expect(qaBankRes.ok, qaBankRes.error).toBe(true);
      const qaBankPublicId = qaBankRes.data!.publicId;
      createdAccountPublicIds.push(qaBankPublicId);

      const qaCashRes = await createFinancialAccountService(
        memberB,
        {
          name: "QA Isolated Cash Box",
          accountType: "CASH",
        },
        testCtx,
      );
      expect(qaCashRes.ok, qaCashRes.error).toBe(true);
      const qaCashPublicId = qaCashRes.data!.publicId;
      createdAccountPublicIds.push(qaCashPublicId);

      const upiRes = await createFinancialAccountService(
        memberB,
        {
          name: "QA UPI Business Wallet",
          accountType: "UPI",
          institutionName: "PhonePe Business",
        },
        testCtx,
      );
      expect(upiRes.ok, upiRes.error).toBe(true);
      const upiPublicId = upiRes.data!.publicId;
      createdAccountPublicIds.push(upiPublicId);

      // Verify newly created QA accounts start unconfigured (not ₹0.00)
      const afterQaCreate =
        await loadFinancialAccountsAndCashPositionUnchecked();
      expect(
        afterQaCreate.accounts.find((a) => a.publicId === upiPublicId)
          ?.hasOpeningBalance,
      ).toBe(false);

      // Record opening balances: QA Bank ₹50,000, QA Cash ₹5,000, QA UPI explicit ₹0.00
      const obBank = await recordAccountOpeningBalanceService(
        memberA,
        {
          accountPublicId: qaBankPublicId,
          amountInr: "50000.00",
          effectiveDate: "2026-12-01",
          description: "Initial QA Bank balance",
        },
        testCtx,
      );
      expect(obBank.ok, obBank.error).toBe(true);
      createdLedgerPublicIds.push(obBank.data!.ledgerEntryPublicId);

      // Duplicate PRIMARY opening balance MUST fail
      const dupOb = await recordAccountOpeningBalanceService(
        superAdminActor,
        {
          accountPublicId: qaBankPublicId,
          amountInr: "60000.00",
          effectiveDate: "2026-12-01",
          description: "Duplicate opening balance attempt",
        },
        testCtx,
      );
      expect(dupOb.ok).toBe(false);

      const obCash = await recordAccountOpeningBalanceService(
        memberB,
        {
          accountPublicId: qaCashPublicId,
          amountInr: "5000.00",
          effectiveDate: "2026-12-01",
          description: "Initial QA Cash balance",
        },
        testCtx,
      );
      expect(obCash.ok, obCash.error).toBe(true);

      const obUpiZero = await recordAccountOpeningBalanceService(
        memberA,
        {
          accountPublicId: upiPublicId,
          amountInr: "0.00",
          effectiveDate: "2026-12-01",
          description: "Confirmed zero UPI opening balance",
        },
        testCtx,
      );
      expect(obUpiZero.ok, obUpiZero.error).toBe(true);

      // Non-destructive opening balance adjustments (+₹2,500 then -₹2,500 = net 0)
      const adjPlus = await adjustAccountOpeningBalanceService(
        memberA,
        {
          accountPublicId: qaBankPublicId,
          deltaAmountInr: "+2500.00",
          effectiveDate: "2026-12-02",
          reason: "Reconciled missed bank credit before Dec 1",
        },
        testCtx,
      );
      expect(adjPlus.ok, adjPlus.error).toBe(true);

      const adjMinus = await adjustAccountOpeningBalanceService(
        memberB,
        {
          accountPublicId: qaBankPublicId,
          deltaAmountInr: "-2500.00",
          effectiveDate: "2026-12-02",
          reason: "Reverted adjustment after bank statement verification",
        },
        testCtx,
      );
      expect(adjMinus.ok, adjMinus.error).toBe(true);

      // 3. Project payment & expense 1:1 sync + Decision 4 actual client refund
      const clientRes = await createClientService(
        superAdminActor,
        { displayName: "QA Phase 5 Client", clientType: "BUSINESS" },
        testCtx,
      );
      expect(clientRes.ok, clientRes.error).toBe(true);
      createdClientPublicIds.push(clientRes.data!.publicId);

      const projRes = await createProjectService(
        memberA,
        {
          name: "QA Phase 5 Integrated Project",
          clientPublicId: clientRes.data!.publicId,
          status: "IN_PROGRESS",
          contractAmountInr: "15000.00",
        },
        testCtx,
      );
      expect(projRes.ok, projRes.error).toBe(true);
      const projectPublicId = projRes.data!.publicId;
      createdProjectPublicIds.push(projectPublicId);

      // Record ₹2,000 UPI payment -> auto-defaults to Primary Bank Account
      const payRes = await createProjectPaymentService(
        memberA,
        {
          projectPublicId,
          paymentType: "ADVANCE",
          amountInr: "2000.00",
          paymentDate: "2026-12-05",
          paymentMethod: "UPI",
          description: "Project kickoff advance",
        },
        testCtx,
      );
      expect(payRes.ok, payRes.error).toBe(true);

      // Idempotent sync must NOT double-post
      const resync = await syncDefaultAccountsAndHistoricalLedgerService(
        memberA,
        testCtx,
      );
      expect(resync.data?.syncedProjectPayments).toBe(0);

      // Record ₹500 Direct Project Expense -> explicit Primary Bank Account
      const pexRes = await createProjectExpenseService(
        memberB,
        {
          projectPublicId,
          category: "Domain",
          amountInr: "500.00",
          expenseDate: "2026-12-06",
          description: "Domain purchase",
          paymentMethod: "CARD",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(pexRes.ok, pexRes.error).toBe(true);

      // Decision 4: Actual Client Refund of ₹400 against the ₹2,000 payment
      const refRes = await createProjectPaymentRefundService(
        memberA,
        {
          projectPublicId,
          paymentPublicId: payRes.data!.publicId,
          amountInr: "400.00",
          refundDate: "2026-12-07",
          paymentMethod: "UPI",
          accountPublicId: bankAcc.publicId,
          reason: "Client removed optional add-on feature",
        },
        testCtx,
      );
      expect(refRes.ok, refRes.error).toBe(true);

      // Cannot void a payment while it has an active linked refund
      const blockedVoidPay = await voidProjectPaymentService(
        memberA,
        {
          projectPublicId,
          paymentPublicId: payRes.data!.publicId,
          voidReason: "Should fail because active refund exists",
        },
        testCtx,
      );
      expect(blockedVoidPay.ok).toBe(false);

      // Verify Project Finance distinguishes Gross (₹2,000), Refunds (₹400), Net (₹1,600),
      // Outstanding (₹13,400), Available Cash (₹1,100), and preserves Project Profit (₹14,500)
      const projAfterRefund =
        await loadProjectFinanceWorkspaceUnchecked(projectPublicId);
      expect(projAfterRefund!.summary.grossReceivedPaise).toBe(200_000);
      expect(projAfterRefund!.summary.totalRefundedPaise).toBe(40_000);
      expect(projAfterRefund!.summary.netReceivedPaise).toBe(160_000);
      expect(projAfterRefund!.summary.outstandingAmountPaise).toBe(1_340_000);
      expect(projAfterRefund!.summary.availableProjectCashPaise).toBe(110_000);
      expect(projAfterRefund!.summary.projectProfitPaise).toBe(1_450_000);

      // Void the refund -> restores net received to ₹2,000 and posts IST reversal
      const voidRefRes = await voidProjectPaymentRefundService(
        memberB,
        {
          projectPublicId,
          refundPublicId: refRes.data!.publicId,
          voidReason: "Refund was cancelled before bank settlement",
        },
        testCtx,
        { now: new Date("2026-12-10T10:00:00Z") },
      );
      expect(voidRefRes.ok, voidRefRes.error).toBe(true);

      // 4. Company Operating Expenses (Bank ₹8,000 rent + Cash ₹300 stationery) + Void reversal test
      const rentRes = await createCompanyExpenseService(
        memberA,
        {
          category: "Office Rent",
          amountInr: "8000.00",
          expenseDate: "2026-12-07",
          description: "December office rent",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(rentRes.ok, rentRes.error).toBe(true);
      createdCompanyExpensePublicIds.push(rentRes.data!.publicId);

      const snacksRes = await createCompanyExpenseService(
        memberB,
        {
          category: "Stationery",
          amountInr: "300.00",
          expenseDate: "2026-12-08",
          description: "Office supplies",
          paymentMethod: "CASH",
          accountPublicId: cashAcc.publicId,
        },
        testCtx,
      );
      expect(snacksRes.ok, snacksRes.error).toBe(true);
      createdCompanyExpensePublicIds.push(snacksRes.data!.publicId);

      // Erroneous expense created & voided on a later IST date (Decision 3)
      const errExpRes = await createCompanyExpenseService(
        memberA,
        {
          category: "Travel",
          amountInr: "999.99",
          expenseDate: "2026-12-08",
          description: "Duplicate travel entry",
          paymentMethod: "CASH",
          accountPublicId: cashAcc.publicId,
        },
        testCtx,
      );
      expect(errExpRes.ok, errExpRes.error).toBe(true);
      createdCompanyExpensePublicIds.push(errExpRes.data!.publicId);

      const voidErrExp = await voidCompanyExpenseService(
        memberB,
        {
          expensePublicId: errExpRes.data!.publicId,
          voidReason: "Entered twice in error",
        },
        testCtx,
        { now: new Date("2026-12-12T08:00:00Z") },
      );
      expect(voidErrExp.ok, voidErrExp.error).toBe(true);

      // Confirm reversal entry was posted on actual IST void date 2026-12-12 while original 2026-12-08 stays immutable
      const errLedgerRows = await db
        .select()
        .from(companyLedgerEntries)
        .where(eq(companyLedgerEntries.sourcePublicId, errExpRes.data!.publicId));
      expect(errLedgerRows.length).toBe(2);
      const revRow = errLedgerRows.find((r) => r.entryRole === "REVERSAL")!;
      expect(revRow.entryDate).toBe("2026-12-12");
      expect(revRow.signedAmountPaise).toBe(99_999);

      // 5. Other Company Income (Vendor Refund ₹200)
      const incRes = await createCompanyOtherIncomeService(
        memberA,
        {
          incomeType: "VENDOR_REFUND",
          category: "Vendor Refund",
          amountInr: "200.00",
          receiptDate: "2026-12-09",
          description: "Hosting provider refund",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(incRes.ok, incRes.error).toBe(true);
      createdIncomePublicIds.push(incRes.data!.publicId);

      // Voidable other income test
      const errInc = await createCompanyOtherIncomeService(
        memberB,
        {
          incomeType: "INTEREST",
          category: "Bank Interest",
          amountInr: "50.00",
          receiptDate: "2026-12-09",
          description: "Mistaken interest entry",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(errInc.ok).toBe(true);
      createdIncomePublicIds.push(errInc.data!.publicId);
      const voidErrInc = await voidCompanyOtherIncomeService(
        memberA,
        {
          incomePublicId: errInc.data!.publicId,
          voidReason: "Interest belonged to personal account",
        },
        testCtx,
        { now: new Date("2026-12-12T08:00:00Z") },
      );
      expect(voidErrInc.ok).toBe(true);

      // 6. Internal Transfer: Bank -> Cash ₹2,000 (consolidated cash delta MUST be 0)
      const beforeTransfer = await loadFinancialAccountsAndCashPositionUnchecked();
      const trfRes = await createAccountTransferService(
        memberA,
        {
          fromAccountPublicId: bankAcc.publicId,
          toAccountPublicId: cashAcc.publicId,
          amountInr: "2000.00",
          transferDate: "2026-12-10",
          description: "ATM withdrawal for petty cash",
        },
        testCtx,
      );
      expect(trfRes.ok, trfRes.error).toBe(true);
      createdTransferPublicIds.push(trfRes.data!.publicId);

      const afterTransfer = await loadFinancialAccountsAndCashPositionUnchecked();
      expect(afterTransfer.cashPosition.consolidatedBalancePaise).toBe(
        beforeTransfer.cashPosition.consolidatedBalancePaise,
      );
      expect(afterTransfer.cashPosition.bankBalancePaise).toBe(
        beforeTransfer.cashPosition.bankBalancePaise - 200_000,
      );
      expect(afterTransfer.cashPosition.cashBalancePaise).toBe(
        beforeTransfer.cashPosition.cashBalancePaise + 200_000,
      );

      // Test voiding a second transfer preserves consolidated invariance
      const trf2 = await createAccountTransferService(
        memberB,
        {
          fromAccountPublicId: cashAcc.publicId,
          toAccountPublicId: upiPublicId,
          amountInr: "100.00",
          transferDate: "2026-12-11",
          description: "Mistaken transfer to void",
        },
        testCtx,
      );
      expect(trf2.ok).toBe(true);
      createdTransferPublicIds.push(trf2.data!.publicId);
      const voidTrf2 = await voidAccountTransferService(
        memberA,
        {
          transferPublicId: trf2.data!.publicId,
          voidReason: "Entered on wrong wallet",
        },
        testCtx,
        { now: new Date("2026-12-12T08:00:00Z") },
      );
      expect(voidTrf2.ok).toBe(true);

      // 7. Historical unknown-account reconciliation check: insert one synthetic pre-Phase-5 row with account_id = NULL
      const [projRow] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.publicId, projectPublicId));
      const legacyPayPublicId = "01JLEGACYPHASE4PAY00000001";
      await db.insert(projectPayments).values({
        publicId: legacyPayPublicId,
        paymentCode: "PAY-9991",
        projectId: projRow!.id,
        accountId: null,
        paymentType: "OTHER",
        amountPaise: 10_000,
        paymentDate: "2026-12-11",
        paymentMethod: "UPI",
        description: "Legacy pre-Phase-5 payment with unknown account",
      });

      const histSync = await syncDefaultAccountsAndHistoricalLedgerService(
        memberA,
        testCtx,
      );
      expect(histSync.data?.syncedProjectPayments).toBe(1);

      const [unassignedEntry] = await db
        .select()
        .from(companyLedgerEntries)
        .where(eq(companyLedgerEntries.sourcePublicId, legacyPayPublicId));
      expect(unassignedEntry!.accountId).toBeNull(); // Did NOT invent an account!

      // Reconcile historical entry to Primary Bank, then void it to keep worked totals clean
      const recRes = await reconcileHistoricalLedgerAccountService(
        memberB,
        {
          ledgerEntryPublicId: unassignedEntry!.publicId,
          accountPublicId: bankAcc.publicId,
          reason: "Confirmed against bank UTR statement",
        },
        testCtx,
      );
      expect(recRes.ok, recRes.error).toBe(true);

      // Void legacy test payment + project expense check
      const voidLegacy = await voidProjectPaymentService(
        memberA,
        {
          projectPublicId,
          paymentPublicId: legacyPayPublicId,
          voidReason: "Cleanup legacy reconciliation test row",
        },
        testCtx,
        { now: new Date("2026-12-12T08:00:00Z") },
      );
      expect(voidLegacy.ok).toBe(true);

      // Verify project expense void reversal too
      const tmpExp = await createProjectExpenseService(
        memberA,
        {
          projectPublicId,
          category: "Other",
          amountInr: "100.00",
          expenseDate: "2026-12-11",
          description: "Temporary expense to void",
          paymentMethod: "CASH",
        },
        testCtx,
      );
      expect(tmpExp.ok).toBe(true);
      const voidTmpExp = await voidProjectExpenseService(
        memberB,
        {
          projectPublicId,
          expensePublicId: tmpExp.data!.publicId,
          voidReason: "Cancelled temporary project expense",
        },
        testCtx,
        { now: new Date("2026-12-12T08:00:00Z") },
      );
      expect(voidTmpExp.ok).toBe(true);
    }, 60_000);

    it("enforces employees, Decision 5 salary revisions, accrual-vs-cash, partial/advance/bonus payouts, concurrency duplicate-salary lock, IDOR & audit rollback", async () => {
      const cashBefore = await loadFinancialAccountsAndCashPositionUnchecked();
      const bankAcc = cashBefore.accounts.find((a) => a.isDefaultBank)!;
      const cashAcc = cashBefore.accounts.find((a) => a.isDefaultCash)!;

      // 1. Create Employee 1 (linked to memberA login) + Employee 2 (staff-only, no app login)
      const emp1Res = await createEmployeeService(
        memberA,
        {
          fullName: "QA Linked Developer",
          designation: "Senior Developer",
          linkedUserPublicId: memberA.publicId,
          joiningDate: "2026-06-01",
          initialMonthlySalaryInr: "20000.00",
          initialSalaryEffectiveFrom: "2026-06-01",
          initialSalaryReason: "Initial joining salary",
        },
        testCtx,
      );
      expect(emp1Res.ok, emp1Res.error).toBe(true);
      createdEmployeePublicIds.push(emp1Res.data!.publicId);

      // Duplicate linked user MUST fail cleanly
      const dupLink = await createEmployeeService(
        memberB,
        {
          fullName: "QA Duplicate Link Attempt",
          designation: "Developer",
          linkedUserPublicId: memberA.publicId,
          joiningDate: "2026-06-01",
        },
        testCtx,
      );
      expect(dupLink.ok).toBe(false);

      const emp2Res = await createEmployeeService(
        memberB,
        {
          fullName: "QA Staff Without Login",
          designation: "Graphic Designer",
          linkedUserPublicId: null,
          joiningDate: "2026-09-10",
          initialMonthlySalaryInr: "15000.00",
          initialSalaryReason: "Initial retainer salary",
        },
        testCtx,
      );
      expect(emp2Res.ok, emp2Res.error).toBe(true);
      createdEmployeePublicIds.push(emp2Res.data!.publicId);

      // 2. Decision 5 Mid-Month Salary Revision: ₹25,000 effective 2026-12-15 -> applies from 2027-01 (NOT Dec 2026!)
      const revMidMonth = await createSalaryRevisionService(
        memberA,
        {
          employeePublicId: emp1Res.data!.publicId,
          monthlySalaryInr: "25000.00",
          effectiveFrom: "2026-12-15",
          revisionReason: "Mid-month performance appraisal",
        },
        testCtx,
      );
      expect(revMidMonth.ok, revMidMonth.error).toBe(true);
      expect(revMidMonth.data?.effectivePayrollPeriod).toBe("2027-01");

      // Overlapping/backdated revision MUST fail
      const overlapRev = await createSalaryRevisionService(
        memberB,
        {
          employeePublicId: emp1Res.data!.publicId,
          monthlySalaryInr: "22000.00",
          effectiveFrom: "2026-12-01",
          revisionReason: "Should fail due to later revision",
        },
        testCtx,
      );
      expect(overlapRev.ok).toBe(false);

      // 3. Batch Generate December 2026 Payroll (accrual ONLY — ZERO cash outflow!)
      const genDec = await generateSalaryPeriodsService(
        memberA,
        { periodKey: "2026-12" },
        testCtx,
      );
      expect(genDec.ok, genDec.error).toBe(true);
      expect(genDec.data?.createdCount).toBe(2);

      // Confirm ZERO cash change from generating unpaid salary accrual
      const cashAfterAccrual =
        await loadFinancialAccountsAndCashPositionUnchecked();
      expect(cashAfterAccrual.cashPosition.consolidatedBalancePaise).toBe(
        cashBefore.cashPosition.consolidatedBalancePaise,
      );

      // Verify Dec 2026 used ₹20,000 for Employee 1 (mid-month Dec 15 raise does NOT apply until Jan 2027)
      const decWorkspace = await loadMonthlySalaryWorkspaceUnchecked("2026-12");
      const emp1Dec = decWorkspace.payrollRows.find(
        (r) => r.employeePublicId === emp1Res.data!.publicId,
      )!;
      const emp2Dec = decWorkspace.payrollRows.find(
        (r) => r.employeePublicId === emp2Res.data!.publicId,
      )!;
      expect(emp1Dec.summary.grossSalaryPaise).toBe(2_000_000);
      expect(emp2Dec.summary.grossSalaryPaise).toBe(1_500_000);

      // Verify Jan 2027 resolves ₹25,000 for Employee 1
      const genJan = await generateSalaryPeriodsService(
        memberB,
        { periodKey: "2027-01", employeePublicId: emp1Res.data!.publicId },
        testCtx,
      );
      expect(genJan.ok).toBe(true);
      const janWorkspace = await loadMonthlySalaryWorkspaceUnchecked("2027-01");
      expect(janWorkspace.payrollRows[0]!.summary.grossSalaryPaise).toBe(
        2_500_000,
      );

      // 4. Partial Salary Payment on Employee 1 (₹12,000 paid -> ₹8,000 remaining)
      const partialPay = await createSalaryPaymentService(
        memberA,
        {
          employeePublicId: emp1Res.data!.publicId,
          salaryPeriodPublicId: emp1Dec.periodPublicId,
          periodKey: "2026-12",
          paymentKind: "PARTIAL",
          amountInr: "12000.00",
          paymentDate: "2026-12-25",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(partialPay.ok, partialPay.error).toBe(true);

      // Cannot exceed remaining ₹8,000
      const overPay = await createSalaryPaymentService(
        memberB,
        {
          employeePublicId: emp1Res.data!.publicId,
          salaryPeriodPublicId: emp1Dec.periodPublicId,
          periodKey: "2026-12",
          paymentKind: "PARTIAL",
          amountInr: "9000.00",
          paymentDate: "2026-12-26",
          paymentMethod: "BANK_TRANSFER",
          accountPublicId: bankAcc.publicId,
        },
        testCtx,
      );
      expect(overPay.ok).toBe(false);

      // 5. Concurrency duplicate-salary race on Employee 2: 5 simultaneous REGULAR payouts -> EXACTLY 1 succeeds!
      const concurrentPayouts = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          createSalaryPaymentService(
            allSixActors[i % allSixActors.length]!,
            {
              employeePublicId: emp2Res.data!.publicId,
              salaryPeriodPublicId: emp2Dec.periodPublicId,
              periodKey: "2026-12",
              paymentKind: "REGULAR",
              amountInr: "15000.00",
              paymentDate: "2026-12-28",
              paymentMethod: "BANK_TRANSFER",
              accountPublicId: bankAcc.publicId,
            },
            testCtx,
          ),
        ),
      );
      const paidOk = concurrentPayouts.filter((r) => r.ok);
      expect(paidOk.length).toBe(1);
      expect(concurrentPayouts.filter((r) => !r.ok).length).toBe(4);

      const emp2PaymentPublicId = paidOk[0]!.data!.publicId;

      // Cross-employee IDOR void attempt MUST fail
      const idorVoidSal = await voidSalaryPaymentService(
        memberA,
        {
          employeePublicId: emp1Res.data!.publicId, // Wrong employee!
          paymentPublicId: emp2PaymentPublicId,
          voidReason: "Cross-employee IDOR test",
        },
        testCtx,
      );
      expect(idorVoidSal.ok).toBe(false);

      // Void Employee 2's payment cleanly to leave worked numerical verification exact!
      const voidEmp2Sal = await voidSalaryPaymentService(
        memberB,
        {
          employeePublicId: emp2Res.data!.publicId,
          paymentPublicId: emp2PaymentPublicId,
          voidReason: "Voiding concurrency test payout for clean reconciliation",
        },
        testCtx,
        { now: new Date("2026-12-29T08:00:00Z") },
      );
      expect(voidEmp2Sal.ok, voidEmp2Sal.error).toBe(true);

      // Authorized deduction adjustment on Employee 2 + verify salary revision history remained untouched
      const adjDed = await updateSalaryPeriodService(
        memberA,
        {
          salaryPeriodPublicId: emp2Dec.periodPublicId,
          grossSalaryInr: "15000.00",
          deductionsInr: "1000.00",
          deductionReason: "2 days unpaid leave",
        },
        testCtx,
      );
      expect(adjDed.ok, adjDed.error).toBe(true);
      expect(adjDed.data?.netPayablePaise).toBe(1_400_000);

      const emp1Profile = await loadEmployeeProfileUnchecked(
        emp1Res.data!.publicId,
      );
      expect(emp1Profile!.revisions.length).toBe(2);
      // Historical revision ₹20,000 preserved with effectiveTo = 2026-12-14
      const histRev = emp1Profile!.revisions.find(
        (r) => r.effectiveFrom === "2026-06-01",
      )!;
      expect(histRev.monthlySalaryPaise).toBe(2_000_000);
      expect(histRev.effectiveTo).toBe("2026-12-14");

      // 6. Fail-closed transactional audit rollback test (company expense + salary payout)
      const beforeFailCash =
        await loadFinancialAccountsAndCashPositionUnchecked();
      await expect(
        createCompanyExpenseService(
          memberA,
          {
            category: "Maintenance",
            amountInr: "777.00",
            expenseDate: "2026-12-29",
            description: "Should roll back on audit failure",
            paymentMethod: "CASH",
            accountPublicId: cashAcc.publicId,
          },
          testCtx,
          {
            auditWriterOverride: async () => {
              throw new Error("Simulated Phase 5 audit failure");
            },
          },
        ),
      ).rejects.toThrow("Simulated Phase 5 audit failure");

      const afterFailCash =
        await loadFinancialAccountsAndCashPositionUnchecked();
      expect(afterFailCash.cashPosition.consolidatedBalancePaise).toBe(
        beforeFailCash.cashPosition.consolidatedBalancePaise,
      );

      // 7. Final End-to-End Worked Numerical Reconciliation (Dec 2026) — verified as exact deltas over live baseline
      // Opening +₹55,000 (Bank +₹50,000, Cash +₹5,000)
      // + Project Payment ₹2,000 (Bank) + Other Income ₹200 (Bank) = ₹2,200 Income
      // - Project Expense ₹500 (Bank) - Company Exp ₹8,000 (Bank) - Company Exp ₹300 (Cash) - Salary Paid ₹12,000 (Bank) = ₹20,800 Expenditure
      // Transfer Bank -> Cash ₹2,000 (net consolidated 0)
      // Expected deltas: Bank +₹29,700, Cash +₹6,700, Consolidated +₹36,400, Net Cash Flow -₹18,600
      const finalCash = await loadFinancialAccountsAndCashPositionUnchecked();
      expect(
        finalCash.cashPosition.openingBalancePaise -
          baselineCash.openingBalancePaise,
      ).toBe(5_500_000);
      expect(
        finalCash.cashPosition.bankBalancePaise - baselineCash.bankBalancePaise,
      ).toBe(2_970_000);
      expect(
        finalCash.cashPosition.cashBalancePaise - baselineCash.cashBalancePaise,
      ).toBe(670_000);
      expect(
        finalCash.cashPosition.upiBalancePaise - baselineCash.upiBalancePaise,
      ).toBe(0);
      expect(
        finalCash.cashPosition.consolidatedBalancePaise -
          baselineCash.consolidatedBalancePaise,
      ).toBe(3_640_000);

      const decFlow = await loadPeriodCashFlowUnchecked(
        "2026-12-01",
        "2026-12-31",
      );
      expect(decFlow.totalIncomePaise - baselineDecFlow.totalIncomePaise).toBe(
        220_000,
      );
      expect(
        decFlow.totalExpenditurePaise - baselineDecFlow.totalExpenditurePaise,
      ).toBe(2_080_000);
      expect(decFlow.netCashFlowPaise - baselineDecFlow.netCashFlowPaise).toBe(
        -1_860_000,
      );
      expect(
        decFlow.periodClosingCashPaise - baselineDecFlow.periodClosingCashPaise,
      ).toBe(3_640_000);
    }, 60_000);
  },
);
