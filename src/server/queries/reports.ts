import { and, count, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  clients,
  companyExpenses,
  financialAccounts,
  projectExpenses,
  projectPaymentRefunds,
  projectPayments,
  projects,
  salaryPayments,
  salaryPeriods,
} from "@/db/schema";
import {
  formatPeriodKey,
  getCurrentBusinessDate,
  getCurrentBusinessMonth,
  getCurrentBusinessYear,
  getMonthDateRange,
  isValidSalaryPeriod,
} from "@/lib/dates";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculatePeriodCashFlowSummary,
  calculateProjectFinanceFromTotals,
  type CompanyCashPositionSummary,
  type PeriodCashFlowSummary,
} from "@/lib/money";
import {
  financialReportFilterSchema,
  type FinancialReportFilterInput,
  type ReportMode,
} from "@/lib/validators/company-finance";
import { requireMemberAccess } from "@/server/auth/guards";
import {
  loadFinancialAccountsAndCashPositionUnchecked,
  loadPeriodCashFlowUnchecked,
  type FinancialAccountWithBalanceDto,
} from "@/server/queries/company-finance";

export interface ReportDateWindow {
  mode: ReportMode;
  label: string;
  fromDate: string;
  toDate: string;
  periodKeys: string[];
  month: string;
  year: number;
  quarter: number;
}

export function resolveReportDateWindow(
  filter: FinancialReportFilterInput,
): ReportDateWindow {
  const today = getCurrentBusinessDate();
  const currentYear = getCurrentBusinessYear();
  const currentMonth = getCurrentBusinessMonth();
  const currentQuarter = Math.floor((Number(currentMonth.slice(5, 7)) - 1) / 3) + 1;

  const year = filter.year ?? currentYear;
  const quarter = filter.quarter ?? currentQuarter;
  const month =
    filter.month && isValidSalaryPeriod(filter.month)
      ? filter.month
      : currentMonth;

  if (filter.mode === "QUARTERLY") {
    const startMonth = (quarter - 1) * 3 + 1;
    const p1 = formatPeriodKey(year, startMonth);
    const p2 = formatPeriodKey(year, startMonth + 1);
    const p3 = formatPeriodKey(year, startMonth + 2);
    const { startDate } = getMonthDateRange(p1);
    const { endDate } = getMonthDateRange(p3);
    return {
      mode: "QUARTERLY",
      label: `Q${quarter} ${year}`,
      fromDate: startDate,
      toDate: endDate,
      periodKeys: [p1, p2, p3],
      month,
      year,
      quarter,
    };
  }

  if (filter.mode === "YEARLY") {
    const periodKeys = Array.from({ length: 12 }, (_, idx) =>
      formatPeriodKey(year, idx + 1),
    );
    return {
      mode: "YEARLY",
      label: `Year ${year}`,
      fromDate: `${year}-01-01`,
      toDate: `${year}-12-31`,
      periodKeys,
      month,
      year,
      quarter,
    };
  }

  if (filter.mode === "CUSTOM" && filter.fromDate && filter.toDate) {
    const fromDate =
      filter.fromDate <= filter.toDate ? filter.fromDate : filter.toDate;
    const toDate =
      filter.fromDate <= filter.toDate ? filter.toDate : filter.fromDate;
    const startYm = fromDate.slice(0, 7);
    const endYm = toDate.slice(0, 7);
    const periodKeys: string[] = [];
    let curY = Number(startYm.slice(0, 4));
    let curM = Number(startYm.slice(5, 7));
    for (let guard = 0; guard < 120; guard++) {
      const k = formatPeriodKey(curY, curM);
      periodKeys.push(k);
      if (k >= endYm) break;
      curM += 1;
      if (curM > 12) {
        curM = 1;
        curY += 1;
      }
    }
    return {
      mode: "CUSTOM",
      label: `${fromDate} to ${toDate}`,
      fromDate,
      toDate,
      periodKeys,
      month,
      year,
      quarter,
    };
  }

  // Default: MONTHLY
  const { startDate, endDate } = getMonthDateRange(month);
  return {
    mode: "MONTHLY",
    label: month,
    fromDate: startDate || today,
    toDate: endDate || today,
    periodKeys: [month],
    month,
    year,
    quarter,
  };
}

export interface FinancialReportsDto {
  window: ReportDateWindow;
  cashPosition: CompanyCashPositionSummary;
  accounts: FinancialAccountWithBalanceDto[];
  cashFlow: PeriodCashFlowSummary;
  operatingExpensesByCategory: Array<{
    category: string;
    totalPaise: number;
    entryCount: number;
  }>;
  operatingExpensesByAccount: Array<{
    accountCode: string;
    accountName: string;
    totalPaise: number;
    entryCount: number;
  }>;
  salarySummary: {
    accruedGrossPaise: number;
    deductionsPaise: number;
    accruedNetPayablePaise: number;
    paidTowardAccruedPeriodsPaise: number;
    remainingSalaryPayablePaise: number;
    cashSalaryDisbursedInWindowPaise: number;
    advancesDisbursedInWindowPaise: number;
    bonusesDisbursedInWindowPaise: number;
  };
  projectProfitability: {
    projectCount: number;
    totalContractPaise: number;
    totalGrossReceivedPaise: number;
    totalClientRefundsPaise: number;
    totalNetReceivedPaise: number;
    totalOutstandingReceivablesPaise: number;
    totalProjectExpensesPaise: number;
    totalAvailableProjectCashPaise: number;
    totalProjectProfitPaise: number;
    projects: Array<{
      projectPublicId: string;
      projectCode: string;
      projectName: string;
      clientName: string;
      contractAmountPaise: number;
      grossReceivedPaise: number;
      totalRefundedPaise: number;
      netReceivedPaise: number;
      outstandingAmountPaise: number;
      projectExpensesPaise: number;
      availableProjectCashPaise: number;
      projectProfitPaise: number;
    }>;
  };
}

export async function getFinancialReports(
  rawFilter: Partial<FinancialReportFilterInput> = {},
): Promise<FinancialReportsDto> {
  await requireMemberAccess();
  const parsed = financialReportFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : financialReportFilterSchema.parse({});
  const window = resolveReportDateWindow(filter);

  if (!isDatabaseConfigured()) {
    return {
      window,
      cashPosition: {
        openingBalancePaise: 0,
        cashBalancePaise: 0,
        bankBalancePaise: 0,
        upiBalancePaise: 0,
        unassignedHistoricalBalancePaise: 0,
        consolidatedBalancePaise: 0,
      },
      accounts: [],
      cashFlow: calculatePeriodCashFlowSummary({
        projectReceiptsSignedPaise: 0,
        otherIncomeSignedPaise: 0,
        projectExpensesSignedPaise: 0,
        companyExpensesSignedPaise: 0,
        salaryPaidSignedPaise: 0,
        clientRefundsSignedPaise: 0,
      }),
      operatingExpensesByCategory: [],
      operatingExpensesByAccount: [],
      salarySummary: {
        accruedGrossPaise: 0,
        deductionsPaise: 0,
        accruedNetPayablePaise: 0,
        paidTowardAccruedPeriodsPaise: 0,
        remainingSalaryPayablePaise: 0,
        cashSalaryDisbursedInWindowPaise: 0,
        advancesDisbursedInWindowPaise: 0,
        bonusesDisbursedInWindowPaise: 0,
      },
      projectProfitability: {
        projectCount: 0,
        totalContractPaise: 0,
        totalGrossReceivedPaise: 0,
        totalClientRefundsPaise: 0,
        totalNetReceivedPaise: 0,
        totalOutstandingReceivablesPaise: 0,
        totalProjectExpensesPaise: 0,
        totalAvailableProjectCashPaise: 0,
        totalProjectProfitPaise: 0,
        projects: [],
      },
    };
  }

  return loadFinancialReportsUnchecked(window);
}

export async function loadFinancialReportsUnchecked(
  window: ReportDateWindow,
): Promise<FinancialReportsDto> {
  const db = getDb();

  const [
    cashData,
    cashFlow,
    expByCategoryRows,
    expByAccountRows,
    windowPeriods,
    windowCashSalRows,
    allProjects,
    projPayAgg,
    projRefAgg,
    projExpAgg,
  ] = await Promise.all([
    loadFinancialAccountsAndCashPositionUnchecked(),
    loadPeriodCashFlowUnchecked(window.fromDate, window.toDate),
    db
      .select({
        category: companyExpenses.category,
        totalPaise: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
        entryCount: count(),
      })
      .from(companyExpenses)
      .where(
        and(
          isNull(companyExpenses.voidedAt),
          gte(companyExpenses.expenseDate, window.fromDate),
          lte(companyExpenses.expenseDate, window.toDate),
        ),
      )
      .groupBy(companyExpenses.category),
    db
      .select({
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
        totalPaise: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
        entryCount: count(),
      })
      .from(companyExpenses)
      .innerJoin(
        financialAccounts,
        eq(companyExpenses.accountId, financialAccounts.id),
      )
      .where(
        and(
          isNull(companyExpenses.voidedAt),
          gte(companyExpenses.expenseDate, window.fromDate),
          lte(companyExpenses.expenseDate, window.toDate),
        ),
      )
      .groupBy(financialAccounts.accountCode, financialAccounts.name),
    window.periodKeys.length > 0
      ? db
          .select()
          .from(salaryPeriods)
          .where(inArray(salaryPeriods.periodKey, window.periodKeys))
      : Promise.resolve([]),
    db
      .select({
        paymentKind: salaryPayments.paymentKind,
        totalPaise: sql<string>`COALESCE(SUM(${salaryPayments.amountPaise}), 0)`,
      })
      .from(salaryPayments)
      .where(
        and(
          isNull(salaryPayments.voidedAt),
          gte(salaryPayments.paymentDate, window.fromDate),
          lte(salaryPayments.paymentDate, window.toDate),
        ),
      )
      .groupBy(salaryPayments.paymentKind),
    db
      .select({
        id: projects.id,
        publicId: projects.publicId,
        projectCode: projects.projectCode,
        name: projects.name,
        contractAmountPaise: projects.contractAmountPaise,
        clientName: clients.displayName,
      })
      .from(projects)
      .innerJoin(clients, eq(projects.clientId, clients.id)),
    db
      .select({
        projectId: projectPayments.projectId,
        totalPaise: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
      })
      .from(projectPayments)
      .where(isNull(projectPayments.voidedAt))
      .groupBy(projectPayments.projectId),
    db
      .select({
        projectId: projectPaymentRefunds.projectId,
        totalPaise: sql<string>`COALESCE(SUM(${projectPaymentRefunds.amountPaise}), 0)`,
      })
      .from(projectPaymentRefunds)
      .where(isNull(projectPaymentRefunds.voidedAt))
      .groupBy(projectPaymentRefunds.projectId),
    db
      .select({
        projectId: projectExpenses.projectId,
        totalPaise: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
      })
      .from(projectExpenses)
      .where(isNull(projectExpenses.voidedAt))
      .groupBy(projectExpenses.projectId),
  ]);

  // Salary accrual vs. disbursement
  const periodIds = windowPeriods.map((p) => p.id);
  const periodBasePaidRows =
    periodIds.length > 0
      ? await db
          .select({
            salaryPeriodId: salaryPayments.salaryPeriodId,
            paidTotal: sql<string>`COALESCE(SUM(${salaryPayments.amountPaise}), 0)`,
          })
          .from(salaryPayments)
          .where(
            and(
              inArray(salaryPayments.salaryPeriodId, periodIds),
              isNull(salaryPayments.voidedAt),
              inArray(salaryPayments.paymentKind, [
                "REGULAR",
                "PARTIAL",
                "ADJUSTMENT",
              ]),
            ),
          )
          .groupBy(salaryPayments.salaryPeriodId)
      : [];

  const paidByPeriod = new Map<number, bigint>();
  for (const r of periodBasePaidRows) {
    if (r.salaryPeriodId !== null) {
      paidByPeriod.set(r.salaryPeriodId, BigInt(r.paidTotal ?? "0"));
    }
  }

  let accGross = 0n;
  let accDed = 0n;
  let accNet = 0n;
  let paidTowardAccrued = 0n;
  let remainingPayable = 0n;

  for (const p of windowPeriods) {
    const gross = BigInt(p.grossSalaryPaise);
    const ded = BigInt(p.deductionsPaise);
    const net = BigInt(p.netPayablePaise);
    const paid = paidByPeriod.get(p.id) ?? 0n;
    accGross += gross;
    accDed += ded;
    accNet += net;
    paidTowardAccrued += paid;
    remainingPayable += net > paid ? net - paid : 0n;
  }

  let cashSalTotal = 0n;
  let cashAdvances = 0n;
  let cashBonuses = 0n;
  for (const r of windowCashSalRows) {
    const amt = BigInt(r.totalPaise ?? "0");
    cashSalTotal += amt;
    if (r.paymentKind === "ADVANCE") cashAdvances += amt;
    if (r.paymentKind === "BONUS") cashBonuses += amt;
  }

  // Project Profitability (Accrual / Contractual — strictly Phase 4 + Decision 4 formula)
  const payMap = new Map(
    projPayAgg.map((r) => [r.projectId, Number(BigInt(r.totalPaise ?? "0"))]),
  );
  const refMap = new Map(
    projRefAgg.map((r) => [r.projectId, Number(BigInt(r.totalPaise ?? "0"))]),
  );
  const expMap = new Map(
    projExpAgg.map((r) => [r.projectId, Number(BigInt(r.totalPaise ?? "0"))]),
  );

  let totalContract = 0n;
  let totalGrossReceived = 0n;
  let totalClientRefunds = 0n;
  let totalNetReceived = 0n;
  let totalOutstanding = 0n;
  let totalProjExp = 0n;
  let totalAvailCash = 0n;
  let totalProjProfit = 0n;

  const projectRows = allProjects.map((p) => {
    const summary = calculateProjectFinanceFromTotals({
      contractAmountPaise: Number(p.contractAmountPaise),
      totalReceivedPaise: payMap.get(p.id) ?? 0,
      totalRefundedPaise: refMap.get(p.id) ?? 0,
      projectExpensesPaise: expMap.get(p.id) ?? 0,
    });
    totalContract += BigInt(summary.contractAmountPaise);
    totalGrossReceived += BigInt(summary.grossReceivedPaise);
    totalClientRefunds += BigInt(summary.totalRefundedPaise);
    totalNetReceived += BigInt(summary.netReceivedPaise);
    totalOutstanding += BigInt(summary.outstandingAmountPaise);
    totalProjExp += BigInt(summary.projectExpensesPaise);
    totalAvailCash += BigInt(summary.availableProjectCashPaise);
    totalProjProfit += BigInt(summary.projectProfitPaise);

    return {
      projectPublicId: p.publicId,
      projectCode: p.projectCode,
      projectName: p.name,
      clientName: p.clientName,
      contractAmountPaise: summary.contractAmountPaise,
      grossReceivedPaise: summary.grossReceivedPaise,
      totalRefundedPaise: summary.totalRefundedPaise,
      netReceivedPaise: summary.netReceivedPaise,
      outstandingAmountPaise: summary.outstandingAmountPaise,
      projectExpensesPaise: summary.projectExpensesPaise,
      availableProjectCashPaise: summary.availableProjectCashPaise,
      projectProfitPaise: summary.projectProfitPaise,
    };
  });

  return {
    window,
    cashPosition: cashData.cashPosition,
    accounts: cashData.accounts,
    cashFlow,
    operatingExpensesByCategory: expByCategoryRows
      .map((r) => ({
        category: r.category,
        totalPaise: Number(BigInt(r.totalPaise ?? "0")),
        entryCount: Number(r.entryCount ?? 0),
      }))
      .sort((a, b) => b.totalPaise - a.totalPaise),
    operatingExpensesByAccount: expByAccountRows
      .map((r) => ({
        accountCode: r.accountCode,
        accountName: r.accountName,
        totalPaise: Number(BigInt(r.totalPaise ?? "0")),
        entryCount: Number(r.entryCount ?? 0),
      }))
      .sort((a, b) => b.totalPaise - a.totalPaise),
    salarySummary: {
      accruedGrossPaise: Number(accGross),
      deductionsPaise: Number(accDed),
      accruedNetPayablePaise: Number(accNet),
      paidTowardAccruedPeriodsPaise: Number(paidTowardAccrued),
      remainingSalaryPayablePaise: Number(remainingPayable),
      cashSalaryDisbursedInWindowPaise: Number(cashSalTotal),
      advancesDisbursedInWindowPaise: Number(cashAdvances),
      bonusesDisbursedInWindowPaise: Number(cashBonuses),
    },
    projectProfitability: {
      projectCount: projectRows.length,
      totalContractPaise: Number(totalContract),
      totalGrossReceivedPaise: Number(totalGrossReceived),
      totalClientRefundsPaise: Number(totalClientRefunds),
      totalNetReceivedPaise: Number(totalNetReceived),
      totalOutstandingReceivablesPaise: Number(totalOutstanding),
      totalProjectExpensesPaise: Number(totalProjExp),
      totalAvailableProjectCashPaise: Number(totalAvailCash),
      totalProjectProfitPaise: Number(totalProjProfit),
      projects: projectRows,
    },
  };
}
