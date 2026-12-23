import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  accountTransfers,
  companyExpenses,
  companyLedgerEntries,
  companyOtherIncomes,
  financialAccounts,
  projects,
  salaryPayments,
  salaryPeriods,
  users,
  type FinancialAccountStatus,
  type FinancialAccountType,
  type LedgerEntryDirection,
  type LedgerEntryRole,
  type LedgerSourceType,
  type OtherIncomeType,
  type PaymentMethod,
} from "@/db/schema";
import {
  getCurrentBusinessMonth,
  getMonthDateRange,
  isValidSalaryPeriod,
} from "@/lib/dates";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateCompanyCashPosition,
  calculatePeriodCashFlowSummary,
  type CompanyCashPositionSummary,
  type PeriodCashFlowSummary,
} from "@/lib/money";
import {
  cashRegisterFilterSchema,
  companyExpenseFilterSchema,
  companyIncomeFilterSchema,
  type CashRegisterFilterInput,
  type CompanyExpenseFilterInput,
  type CompanyIncomeFilterInput,
} from "@/lib/validators/company-finance";
import { requireMemberAccess } from "@/server/auth/guards";
import { getAttachmentCountsByTransactionIds } from "@/server/queries/attachments";
import { escapeLikePattern } from "@/server/queries/clients";
import type { LedgerActorDto } from "@/server/queries/finance";
import {
  ensureDefaultFinancialAccountsTx,
  syncDefaultAccountsAndHistoricalLedgerService,
} from "@/server/services/company-ledger";
import { runWithSequenceRetry } from "@/server/codes/sequence";

export interface FinancialAccountOptionDto {
  publicId: string;
  accountCode: string;
  name: string;
  accountType: FinancialAccountType;
  status: FinancialAccountStatus;
  isDefaultBank: boolean;
  isDefaultCash: boolean;
}

export interface FinancialAccountWithBalanceDto extends FinancialAccountOptionDto {
  institutionName: string | null;
  accountMask: string | null;
  notes: string | null;
  hasOpeningBalance: boolean;
  openingBalanceDate: string | null;
  openingBalancePaise: number;
  currentBalancePaise: number;
  transactionCount: number;
}

export interface CashRegisterEntryDto {
  publicId: string;
  entryCode: string;
  entryDate: string;
  direction: LedgerEntryDirection;
  amountPaise: number;
  signedAmountPaise: number;
  sourceType: LedgerSourceType;
  sourcePublicId: string | null;
  sourceCode: string | null;
  entryRole: LedgerEntryRole;
  accountPublicId: string | null;
  accountCode: string | null;
  accountName: string | null;
  accountType: FinancialAccountType | null;
  projectPublicId: string | null;
  projectCode: string | null;
  category: string | null;
  description: string;
  counterpartyName: string | null;
  paymentMethod: PaymentMethod | null;
  referenceNumber: string | null;
  reason: string | null;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  runningBalancePaise: number | null;
}

export interface CompanyExpenseDto {
  publicId: string;
  expenseCode: string;
  category: string;
  amountPaise: number;
  expenseDate: string;
  description: string;
  vendorName: string | null;
  paymentMethod: PaymentMethod;
  accountPublicId: string;
  accountCode: string;
  accountName: string;
  referenceNumber: string | null;
  notes: string | null;
  receiptUrl: string | null;
  attachmentCount: number;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface CompanyOtherIncomeDto {
  publicId: string;
  incomeCode: string;
  incomeType: OtherIncomeType;
  category: string;
  amountPaise: number;
  receiptDate: string;
  description: string;
  payerName: string | null;
  paymentMethod: PaymentMethod;
  accountPublicId: string;
  accountCode: string;
  accountName: string;
  referenceNumber: string | null;
  notes: string | null;
  receiptUrl: string | null;
  attachmentCount: number;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface AccountTransferDto {
  publicId: string;
  transferCode: string;
  fromAccountPublicId: string;
  fromAccountCode: string;
  fromAccountName: string;
  toAccountPublicId: string;
  toAccountCode: string;
  toAccountName: string;
  amountPaise: number;
  transferDate: string;
  description: string;
  referenceNumber: string | null;
  notes: string | null;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

async function ensureBootstrapReady(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const db = getDb();
  const accCount = await db
    .select({ id: financialAccounts.id })
    .from(financialAccounts)
    .limit(1);
  if (accCount.length === 0) {
    await syncDefaultAccountsAndHistoricalLedgerService(null, {
      ipAddress: "system",
      userAgent: "system-phase5-init",
    });
  }
}

async function loadActorMap(
  userIds: Array<number | null | undefined>,
): Promise<Map<number, LedgerActorDto>> {
  const uniqueIds = Array.from(
    new Set(userIds.filter((id): id is number => typeof id === "number")),
  );
  if (uniqueIds.length === 0) return new Map();

  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
    })
    .from(users)
    .where(inArray(users.id, uniqueIds));

  return new Map(
    rows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );
}

/**
 * Lightweight list of financial accounts for dropdown selectors (Phase 4 & Phase 5 modals).
 */
export async function listFinancialAccountOptions(
  options: { activeOnly?: boolean } = { activeOnly: true },
): Promise<FinancialAccountOptionDto[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  await ensureBootstrapReady();
  const db = getDb();
  const rows = await db
    .select({
      publicId: financialAccounts.publicId,
      accountCode: financialAccounts.accountCode,
      name: financialAccounts.name,
      accountType: financialAccounts.accountType,
      status: financialAccounts.status,
      isDefaultBank: financialAccounts.isDefaultBank,
      isDefaultCash: financialAccounts.isDefaultCash,
    })
    .from(financialAccounts)
    .where(
      options.activeOnly ? eq(financialAccounts.status, "ACTIVE") : undefined,
    )
    .orderBy(
      desc(financialAccounts.isDefaultBank),
      desc(financialAccounts.isDefaultCash),
      asc(financialAccounts.id),
    );

  return rows;
}

/**
 * Unchecked internal helper shared by authenticated queries and live TiDB tests.
 */
export async function loadFinancialAccountsAndCashPositionUnchecked(): Promise<{
  accounts: FinancialAccountWithBalanceDto[];
  cashPosition: CompanyCashPositionSummary;
  unassignedEntryCount: number;
  hasAnyOpeningBalanceConfigured: boolean;
}> {
  const db = getDb();
  const accCheck = await db
    .select({ id: financialAccounts.id })
    .from(financialAccounts)
    .limit(1);
  if (accCheck.length === 0) {
    await runWithSequenceRetry(() =>
      db.transaction(async (tx) => {
        await ensureDefaultFinancialAccountsTx(tx, null);
      }),
    );
  }

  const [accountRows, balanceAggRows, openingAggRows, primaryOpeningRows] =
    await Promise.all([
      db
        .select()
        .from(financialAccounts)
        .orderBy(
          desc(financialAccounts.isDefaultBank),
          desc(financialAccounts.isDefaultCash),
          asc(financialAccounts.id),
        ),
      db
        .select({
          accountId: companyLedgerEntries.accountId,
          balancePaise: sql<string>`COALESCE(SUM(${companyLedgerEntries.signedAmountPaise}), 0)`,
          txCount: count(),
        })
        .from(companyLedgerEntries)
        .groupBy(companyLedgerEntries.accountId),
      db
        .select({
          accountId: companyLedgerEntries.accountId,
          openingPaise: sql<string>`COALESCE(SUM(${companyLedgerEntries.signedAmountPaise}), 0)`,
        })
        .from(companyLedgerEntries)
        .where(
          inArray(companyLedgerEntries.sourceType, [
            "OPENING_BALANCE",
            "OPENING_BALANCE_ADJUSTMENT",
          ]),
        )
        .groupBy(companyLedgerEntries.accountId),
      db
        .select({
          accountId: companyLedgerEntries.accountId,
          entryDate: companyLedgerEntries.entryDate,
        })
        .from(companyLedgerEntries)
        .where(
          and(
            eq(companyLedgerEntries.sourceType, "OPENING_BALANCE"),
            eq(companyLedgerEntries.entryRole, "PRIMARY"),
          ),
        ),
    ]);

  let unassignedBalancePaise = 0;
  let unassignedEntryCount = 0;
  const balanceMap = new Map<number, { balancePaise: number; txCount: number }>();

  for (const row of balanceAggRows) {
    const bal = Number(BigInt(row.balancePaise ?? "0"));
    const cnt = Number(row.txCount ?? 0);
    if (row.accountId === null) {
      unassignedBalancePaise = bal;
      unassignedEntryCount = cnt;
    } else {
      balanceMap.set(row.accountId, { balancePaise: bal, txCount: cnt });
    }
  }

  const openingSumMap = new Map<number, number>();
  for (const row of openingAggRows) {
    if (row.accountId !== null) {
      openingSumMap.set(row.accountId, Number(BigInt(row.openingPaise ?? "0")));
    }
  }

  const primaryOpeningDateMap = new Map<number, string>();
  for (const row of primaryOpeningRows) {
    if (row.accountId !== null) {
      primaryOpeningDateMap.set(row.accountId, row.entryDate);
    }
  }

  const accounts: FinancialAccountWithBalanceDto[] = accountRows.map((a) => {
    const balInfo = balanceMap.get(a.id);
    const hasOpeningBalance = primaryOpeningDateMap.has(a.id);
    return {
      publicId: a.publicId,
      accountCode: a.accountCode,
      name: a.name,
      accountType: a.accountType,
      status: a.status,
      isDefaultBank: a.isDefaultBank,
      isDefaultCash: a.isDefaultCash,
      institutionName: a.institutionName,
      accountMask: a.accountMask,
      notes: a.notes,
      hasOpeningBalance,
      openingBalanceDate: primaryOpeningDateMap.get(a.id) ?? null,
      openingBalancePaise: openingSumMap.get(a.id) ?? 0,
      currentBalancePaise: balInfo?.balancePaise ?? 0,
      transactionCount: balInfo?.txCount ?? 0,
    };
  });

  const cashPosition = calculateCompanyCashPosition(
    accounts.map((a) => ({
      accountType: a.accountType,
      balancePaise: a.currentBalancePaise,
      openingBalancePaise: a.openingBalancePaise,
    })),
    unassignedBalancePaise,
  );

  return {
    accounts,
    cashPosition,
    unassignedEntryCount,
    hasAnyOpeningBalanceConfigured: accounts.some((a) => a.hasOpeningBalance),
  };
}

export async function getCompanyCashPosition(): Promise<{
  accounts: FinancialAccountWithBalanceDto[];
  cashPosition: CompanyCashPositionSummary;
  unassignedEntryCount: number;
  hasAnyOpeningBalanceConfigured: boolean;
}> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) {
    return {
      accounts: [],
      cashPosition: {
        openingBalancePaise: 0,
        cashBalancePaise: 0,
        bankBalancePaise: 0,
        upiBalancePaise: 0,
        unassignedHistoricalBalancePaise: 0,
        consolidatedBalancePaise: 0,
      },
      unassignedEntryCount: 0,
      hasAnyOpeningBalanceConfigured: false,
    };
  }
  await ensureBootstrapReady();
  return loadFinancialAccountsAndCashPositionUnchecked();
}

/**
 * Unchecked period cash-flow aggregator used by both dashboard and reports.
 */
export async function loadPeriodCashFlowUnchecked(
  fromDate: string,
  toDate: string,
): Promise<PeriodCashFlowSummary> {
  const db = getDb();
  const [periodRows, priorCashRow] = await Promise.all([
    db
      .select({
        sourceType: companyLedgerEntries.sourceType,
        totalSigned: sql<string>`COALESCE(SUM(${companyLedgerEntries.signedAmountPaise}), 0)`,
      })
      .from(companyLedgerEntries)
      .where(
        and(
          gte(companyLedgerEntries.entryDate, fromDate),
          lte(companyLedgerEntries.entryDate, toDate),
        ),
      )
      .groupBy(companyLedgerEntries.sourceType),
    db
      .select({
        priorTotal: sql<string>`COALESCE(SUM(${companyLedgerEntries.signedAmountPaise}), 0)`,
      })
      .from(companyLedgerEntries)
      .where(lt(companyLedgerEntries.entryDate, fromDate)),
  ]);

  const bySource = new Map<LedgerSourceType, number>();
  for (const r of periodRows) {
    bySource.set(r.sourceType, Number(BigInt(r.totalSigned ?? "0")));
  }

  const openingAndAdj =
    (bySource.get("OPENING_BALANCE") ?? 0) +
    (bySource.get("OPENING_BALANCE_ADJUSTMENT") ?? 0) +
    (bySource.get("LEDGER_ADJUSTMENT") ?? 0);

  return calculatePeriodCashFlowSummary({
    projectReceiptsSignedPaise: bySource.get("PROJECT_PAYMENT") ?? 0,
    otherIncomeSignedPaise: bySource.get("OTHER_INCOME") ?? 0,
    projectExpensesSignedPaise: bySource.get("PROJECT_EXPENSE") ?? 0,
    companyExpensesSignedPaise: bySource.get("COMPANY_EXPENSE") ?? 0,
    salaryPaidSignedPaise: bySource.get("SALARY_PAYMENT") ?? 0,
    clientRefundsSignedPaise: bySource.get("CLIENT_REFUND") ?? 0,
    openingAndAdjustmentsSignedPaise: openingAndAdj,
    periodOpeningCashPaise: Number(BigInt(priorCashRow[0]?.priorTotal ?? "0")),
  });
}

export interface CompanyFinanceDashboardDto {
  selectedMonth: string;
  accounts: FinancialAccountWithBalanceDto[];
  cashPosition: CompanyCashPositionSummary;
  hasAnyOpeningBalanceConfigured: boolean;
  unassignedEntryCount: number;
  monthlyCashFlow: PeriodCashFlowSummary;
  salaryLiability: {
    totalAccruedAllTimePaise: number;
    totalPaidTowardBaseAllTimePaise: number;
    totalRemainingPayablePaise: number;
    monthAccruedPaise: number;
    monthRemainingPayablePaise: number;
  };
  recentEntries: CashRegisterEntryDto[];
}

export async function getCompanyFinanceDashboard(
  rawMonth?: string,
): Promise<CompanyFinanceDashboardDto> {
  await requireMemberAccess();
  const selectedMonth =
    rawMonth && isValidSalaryPeriod(rawMonth)
      ? rawMonth
      : getCurrentBusinessMonth();
  const { startDate, endDate } = getMonthDateRange(selectedMonth);

  if (!isDatabaseConfigured()) {
    return {
      selectedMonth,
      accounts: [],
      cashPosition: {
        openingBalancePaise: 0,
        cashBalancePaise: 0,
        bankBalancePaise: 0,
        upiBalancePaise: 0,
        unassignedHistoricalBalancePaise: 0,
        consolidatedBalancePaise: 0,
      },
      hasAnyOpeningBalanceConfigured: false,
      unassignedEntryCount: 0,
      monthlyCashFlow: calculatePeriodCashFlowSummary({
        projectReceiptsSignedPaise: 0,
        otherIncomeSignedPaise: 0,
        projectExpensesSignedPaise: 0,
        companyExpensesSignedPaise: 0,
        salaryPaidSignedPaise: 0,
        clientRefundsSignedPaise: 0,
      }),
      salaryLiability: {
        totalAccruedAllTimePaise: 0,
        totalPaidTowardBaseAllTimePaise: 0,
        totalRemainingPayablePaise: 0,
        monthAccruedPaise: 0,
        monthRemainingPayablePaise: 0,
      },
      recentEntries: [],
    };
  }

  await ensureBootstrapReady();
  const db = getDb();

  const [
    cashData,
    monthlyCashFlow,
    allPeriods,
    allBasePayouts,
    recentRaw,
  ] = await Promise.all([
    loadFinancialAccountsAndCashPositionUnchecked(),
    loadPeriodCashFlowUnchecked(startDate, endDate),
    db
      .select({
        id: salaryPeriods.id,
        periodKey: salaryPeriods.periodKey,
        netPayablePaise: salaryPeriods.netPayablePaise,
      })
      .from(salaryPeriods),
    db
      .select({
        salaryPeriodId: salaryPayments.salaryPeriodId,
        paidTotal: sql<string>`COALESCE(SUM(${salaryPayments.amountPaise}), 0)`,
      })
      .from(salaryPayments)
      .where(
        and(
          isNull(salaryPayments.voidedAt),
          inArray(salaryPayments.paymentKind, [
            "REGULAR",
            "PARTIAL",
            "ADJUSTMENT",
          ]),
        ),
      )
      .groupBy(salaryPayments.salaryPeriodId),
    db
      .select({
        entry: companyLedgerEntries,
        accountPublicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
        accountType: financialAccounts.accountType,
        projectPublicId: projects.publicId,
        projectCode: projects.projectCode,
      })
      .from(companyLedgerEntries)
      .leftJoin(
        financialAccounts,
        eq(companyLedgerEntries.accountId, financialAccounts.id),
      )
      .leftJoin(projects, eq(companyLedgerEntries.projectId, projects.id))
      .orderBy(
        desc(companyLedgerEntries.entryDate),
        desc(companyLedgerEntries.id),
      )
      .limit(12),
  ]);

  const paidByPeriodId = new Map<number, bigint>();
  for (const r of allBasePayouts) {
    if (r.salaryPeriodId !== null) {
      paidByPeriodId.set(r.salaryPeriodId, BigInt(r.paidTotal ?? "0"));
    }
  }

  let totalAccruedAll = 0n;
  let totalPaidAll = 0n;
  let totalRemainingAll = 0n;
  let monthAccrued = 0n;
  let monthRemaining = 0n;

  for (const p of allPeriods) {
    const net = BigInt(p.netPayablePaise);
    const paid = paidByPeriodId.get(p.id) ?? 0n;
    const rem = net > paid ? net - paid : 0n;
    totalAccruedAll += net;
    totalPaidAll += paid;
    totalRemainingAll += rem;
    if (p.periodKey === selectedMonth) {
      monthAccrued += net;
      monthRemaining += rem;
    }
  }

  const actorMap = await loadActorMap(
    recentRaw.map((r) => r.entry.recordedByUserId),
  );

  const recentEntries: CashRegisterEntryDto[] = recentRaw.map((r) => ({
    publicId: r.entry.publicId,
    entryCode: r.entry.entryCode,
    entryDate: r.entry.entryDate,
    direction: r.entry.direction,
    amountPaise: Number(r.entry.amountPaise),
    signedAmountPaise: Number(r.entry.signedAmountPaise),
    sourceType: r.entry.sourceType,
    sourcePublicId: r.entry.sourcePublicId,
    sourceCode: r.entry.sourceCode,
    entryRole: r.entry.entryRole,
    accountPublicId: r.accountPublicId,
    accountCode: r.accountCode,
    accountName: r.accountName,
    accountType: r.accountType,
    projectPublicId: r.projectPublicId,
    projectCode: r.projectCode,
    category: r.entry.category,
    description: r.entry.description,
    counterpartyName: r.entry.counterpartyName,
    paymentMethod: r.entry.paymentMethod,
    referenceNumber: r.entry.referenceNumber,
    reason: r.entry.reason,
    recordedBy: r.entry.recordedByUserId
      ? (actorMap.get(r.entry.recordedByUserId) ?? null)
      : null,
    createdAt: r.entry.createdAt.toISOString(),
    runningBalancePaise: null,
  }));

  return {
    selectedMonth,
    accounts: cashData.accounts,
    cashPosition: cashData.cashPosition,
    hasAnyOpeningBalanceConfigured: cashData.hasAnyOpeningBalanceConfigured,
    unassignedEntryCount: cashData.unassignedEntryCount,
    monthlyCashFlow,
    salaryLiability: {
      totalAccruedAllTimePaise: Number(totalAccruedAll),
      totalPaidTowardBaseAllTimePaise: Number(totalPaidAll),
      totalRemainingPayablePaise: Number(totalRemainingAll),
      monthAccruedPaise: Number(monthAccrued),
      monthRemainingPayablePaise: Number(monthRemaining),
    },
    recentEntries,
  };
}

/**
 * Daily Cash Register query with filters, pagination, running balance (when unfiltered by search/sourceType),
 * unassigned historical entries list, and recent transfers.
 */
export async function listCashRegisterWorkspace(
  rawFilter: Partial<CashRegisterFilterInput> = {},
): Promise<{
  accounts: FinancialAccountWithBalanceDto[];
  cashPosition: CompanyCashPositionSummary;
  hasAnyOpeningBalanceConfigured: boolean;
  unassignedEntryCount: number;
  entries: CashRegisterEntryDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  transfers: AccountTransferDto[];
}> {
  await requireMemberAccess();
  const parsed = cashRegisterFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : cashRegisterFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      accounts: [],
      cashPosition: {
        openingBalancePaise: 0,
        cashBalancePaise: 0,
        bankBalancePaise: 0,
        upiBalancePaise: 0,
        unassignedHistoricalBalancePaise: 0,
        consolidatedBalancePaise: 0,
      },
      hasAnyOpeningBalanceConfigured: false,
      unassignedEntryCount: 0,
      entries: [],
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      transfers: [],
    };
  }

  await ensureBootstrapReady();
  const db = getDb();
  const cashData = await loadFinancialAccountsAndCashPositionUnchecked();

  const conditions = [];
  let selectedAccountId: number | null | undefined = undefined;

  if (filter.accountPublicId === "UNASSIGNED") {
    conditions.push(isNull(companyLedgerEntries.accountId));
  } else if (filter.accountPublicId) {
    const accRow = await db
      .select({ id: financialAccounts.id })
      .from(financialAccounts)
      .where(eq(financialAccounts.publicId, filter.accountPublicId))
      .limit(1);
    if (accRow[0]) {
      selectedAccountId = accRow[0].id;
      conditions.push(eq(companyLedgerEntries.accountId, accRow[0].id));
    } else {
      conditions.push(sql`1 = 0`);
    }
  }

  if (filter.sourceType !== "ALL") {
    conditions.push(eq(companyLedgerEntries.sourceType, filter.sourceType));
  }
  if (filter.fromDate) {
    conditions.push(gte(companyLedgerEntries.entryDate, filter.fromDate));
  }
  if (filter.toDate) {
    conditions.push(lte(companyLedgerEntries.entryDate, filter.toDate));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${companyLedgerEntries.entryCode}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyLedgerEntries.sourceCode}, '')) LIKE ${pattern}`,
        sql`LOWER(${companyLedgerEntries.description}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyLedgerEntries.counterpartyName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyLedgerEntries.category}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyLedgerEntries.referenceNumber}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRows, rawEntries, rawTransfers] = await Promise.all([
    db
      .select({ total: count() })
      .from(companyLedgerEntries)
      .where(whereClause),
    db
      .select({
        entry: companyLedgerEntries,
        accountPublicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
        accountType: financialAccounts.accountType,
        projectPublicId: projects.publicId,
        projectCode: projects.projectCode,
      })
      .from(companyLedgerEntries)
      .leftJoin(
        financialAccounts,
        eq(companyLedgerEntries.accountId, financialAccounts.id),
      )
      .leftJoin(projects, eq(companyLedgerEntries.projectId, projects.id))
      .where(whereClause)
      .orderBy(
        desc(companyLedgerEntries.entryDate),
        desc(companyLedgerEntries.id),
      )
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize),
    db
      .select()
      .from(accountTransfers)
      .orderBy(desc(accountTransfers.transferDate), desc(accountTransfers.id))
      .limit(25),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  // Compute running balance cleanly when viewing unfiltered register or single-account register
  const canComputeRunning =
    filter.q === "" &&
    filter.sourceType === "ALL" &&
    filter.accountPublicId !== "UNASSIGNED" &&
    rawEntries.length > 0;

  const runningBalanceById = new Map<number, number>();
  if (canComputeRunning) {
    const oldestRow = rawEntries[rawEntries.length - 1]!.entry;
    const priorConditions = [
      or(
        lt(companyLedgerEntries.entryDate, oldestRow.entryDate),
        and(
          eq(companyLedgerEntries.entryDate, oldestRow.entryDate),
          lt(companyLedgerEntries.id, oldestRow.id),
        ),
      ),
    ];
    if (selectedAccountId !== undefined && selectedAccountId !== null) {
      priorConditions.push(eq(companyLedgerEntries.accountId, selectedAccountId));
    }

    const priorSumRows = await db
      .select({
        totalSigned: sql<string>`COALESCE(SUM(${companyLedgerEntries.signedAmountPaise}), 0)`,
      })
      .from(companyLedgerEntries)
      .where(and(...priorConditions));

    let running = BigInt(priorSumRows[0]?.totalSigned ?? "0");
    // Iterate from oldest to newest within the page slice
    for (let i = rawEntries.length - 1; i >= 0; i--) {
      const e = rawEntries[i]!.entry;
      running += BigInt(e.signedAmountPaise);
      runningBalanceById.set(e.id, Number(running));
    }
  }

  const actorMap = await loadActorMap([
    ...rawEntries.map((r) => r.entry.recordedByUserId),
    ...rawTransfers.flatMap((t) => [t.recordedByUserId, t.voidedByUserId]),
  ]);

  const accountById = new Map<
    number,
    { publicId: string; code: string; name: string }
  >();
  const transferAccountIds = Array.from(
    new Set(
      rawTransfers.flatMap((t) => [t.fromAccountId, t.toAccountId]),
    ),
  );
  if (transferAccountIds.length > 0) {
    const tAccs = await db
      .select({
        id: financialAccounts.id,
        publicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        name: financialAccounts.name,
      })
      .from(financialAccounts)
      .where(inArray(financialAccounts.id, transferAccountIds));
    for (const a of tAccs) {
      accountById.set(a.id, {
        publicId: a.publicId,
        code: a.accountCode,
        name: a.name,
      });
    }
  }

  const entries: CashRegisterEntryDto[] = rawEntries.map((r) => ({
    publicId: r.entry.publicId,
    entryCode: r.entry.entryCode,
    entryDate: r.entry.entryDate,
    direction: r.entry.direction,
    amountPaise: Number(r.entry.amountPaise),
    signedAmountPaise: Number(r.entry.signedAmountPaise),
    sourceType: r.entry.sourceType,
    sourcePublicId: r.entry.sourcePublicId,
    sourceCode: r.entry.sourceCode,
    entryRole: r.entry.entryRole,
    accountPublicId: r.accountPublicId,
    accountCode: r.accountCode,
    accountName: r.accountName,
    accountType: r.accountType,
    projectPublicId: r.projectPublicId,
    projectCode: r.projectCode,
    category: r.entry.category,
    description: r.entry.description,
    counterpartyName: r.entry.counterpartyName,
    paymentMethod: r.entry.paymentMethod,
    referenceNumber: r.entry.referenceNumber,
    reason: r.entry.reason,
    recordedBy: r.entry.recordedByUserId
      ? (actorMap.get(r.entry.recordedByUserId) ?? null)
      : null,
    createdAt: r.entry.createdAt.toISOString(),
    runningBalancePaise: runningBalanceById.get(r.entry.id) ?? null,
  }));

  const transfers: AccountTransferDto[] = rawTransfers.map((t) => {
    const fromA = accountById.get(t.fromAccountId);
    const toA = accountById.get(t.toAccountId);
    return {
      publicId: t.publicId,
      transferCode: t.transferCode,
      fromAccountPublicId: fromA?.publicId ?? "",
      fromAccountCode: fromA?.code ?? "—",
      fromAccountName: fromA?.name ?? "—",
      toAccountPublicId: toA?.publicId ?? "",
      toAccountCode: toA?.code ?? "—",
      toAccountName: toA?.name ?? "—",
      amountPaise: Number(t.amountPaise),
      transferDate: t.transferDate,
      description: t.description,
      referenceNumber: t.referenceNumber,
      notes: t.notes,
      recordedBy: t.recordedByUserId
        ? (actorMap.get(t.recordedByUserId) ?? null)
        : null,
      createdAt: t.createdAt.toISOString(),
      isVoided: t.voidedAt !== null,
      voidedAt: t.voidedAt ? t.voidedAt.toISOString() : null,
      voidedBy: t.voidedByUserId
        ? (actorMap.get(t.voidedByUserId) ?? null)
        : null,
      voidReason: t.voidReason,
    };
  });

  return {
    accounts: cashData.accounts,
    cashPosition: cashData.cashPosition,
    hasAnyOpeningBalanceConfigured: cashData.hasAnyOpeningBalanceConfigured,
    unassignedEntryCount: cashData.unassignedEntryCount,
    entries,
    total,
    page: Math.min(filter.page, totalPages),
    pageSize: filter.pageSize,
    totalPages,
    transfers,
  };
}

/**
 * Lists company operating expenses with filters & aggregate totals.
 */
export async function listCompanyExpensesWorkspace(
  rawFilter: Partial<CompanyExpenseFilterInput> = {},
): Promise<{
  items: CompanyExpenseDto[];
  activeTotalPaise: number;
  activeCount: number;
  voidedCount: number;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categories: string[];
}> {
  await requireMemberAccess();
  const parsed = companyExpenseFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : companyExpenseFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      activeTotalPaise: 0,
      activeCount: 0,
      voidedCount: 0,
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      categories: [],
    };
  }

  await ensureBootstrapReady();
  const db = getDb();
  const baseConditions = [];

  if (filter.category) {
    baseConditions.push(eq(companyExpenses.category, filter.category));
  }
  if (filter.accountPublicId) {
    baseConditions.push(eq(financialAccounts.publicId, filter.accountPublicId));
  }
  if (filter.fromDate) {
    baseConditions.push(gte(companyExpenses.expenseDate, filter.fromDate));
  }
  if (filter.toDate) {
    baseConditions.push(lte(companyExpenses.expenseDate, filter.toDate));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    baseConditions.push(
      or(
        sql`LOWER(${companyExpenses.expenseCode}) LIKE ${pattern}`,
        sql`LOWER(${companyExpenses.category}) LIKE ${pattern}`,
        sql`LOWER(${companyExpenses.description}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyExpenses.vendorName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyExpenses.referenceNumber}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const listConditions = filter.includeVoided
    ? baseConditions
    : [...baseConditions, isNull(companyExpenses.voidedAt)];

  const baseWhere = baseConditions.length > 0 ? and(...baseConditions) : undefined;
  const listWhere = listConditions.length > 0 ? and(...listConditions) : undefined;

  const [aggRows, countRows, rows, catRows] = await Promise.all([
    db
      .select({
        activeTotal: sql<string>`COALESCE(SUM(CASE WHEN ${companyExpenses.voidedAt} IS NULL THEN ${companyExpenses.amountPaise} ELSE 0 END), 0)`,
        activeCount: sql<string>`SUM(CASE WHEN ${companyExpenses.voidedAt} IS NULL THEN 1 ELSE 0 END)`,
        voidedCount: sql<string>`SUM(CASE WHEN ${companyExpenses.voidedAt} IS NOT NULL THEN 1 ELSE 0 END)`,
      })
      .from(companyExpenses)
      .innerJoin(
        financialAccounts,
        eq(companyExpenses.accountId, financialAccounts.id),
      )
      .where(baseWhere),
    db
      .select({ total: count() })
      .from(companyExpenses)
      .innerJoin(
        financialAccounts,
        eq(companyExpenses.accountId, financialAccounts.id),
      )
      .where(listWhere),
    db
      .select({
        exp: companyExpenses,
        accountPublicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
      })
      .from(companyExpenses)
      .innerJoin(
        financialAccounts,
        eq(companyExpenses.accountId, financialAccounts.id),
      )
      .where(listWhere)
      .orderBy(desc(companyExpenses.expenseDate), desc(companyExpenses.id))
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize),
    db
      .selectDistinct({ category: companyExpenses.category })
      .from(companyExpenses)
      .orderBy(asc(companyExpenses.category)),
  ]);

  const [actorMap, attachmentCounts] = await Promise.all([
    loadActorMap(
      rows.flatMap((r) => [r.exp.recordedByUserId, r.exp.voidedByUserId]),
    ),
    getAttachmentCountsByTransactionIds(
      "COMPANY_EXPENSE",
      rows.map((r) => r.exp.id),
    ),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  return {
    items: rows.map((r) => ({
      publicId: r.exp.publicId,
      expenseCode: r.exp.expenseCode,
      category: r.exp.category,
      amountPaise: Number(r.exp.amountPaise),
      expenseDate: r.exp.expenseDate,
      description: r.exp.description,
      vendorName: r.exp.vendorName,
      paymentMethod: r.exp.paymentMethod,
      accountPublicId: r.accountPublicId,
      accountCode: r.accountCode,
      accountName: r.accountName,
      referenceNumber: r.exp.referenceNumber,
      notes: r.exp.notes,
      receiptUrl: r.exp.receiptUrl,
      attachmentCount: attachmentCounts.get(r.exp.id) ?? 0,
      recordedBy: r.exp.recordedByUserId
        ? (actorMap.get(r.exp.recordedByUserId) ?? null)
        : null,
      createdAt: r.exp.createdAt.toISOString(),
      isVoided: r.exp.voidedAt !== null,
      voidedAt: r.exp.voidedAt ? r.exp.voidedAt.toISOString() : null,
      voidedBy: r.exp.voidedByUserId
        ? (actorMap.get(r.exp.voidedByUserId) ?? null)
        : null,
      voidReason: r.exp.voidReason,
    })),
    activeTotalPaise: Number(BigInt(aggRows[0]?.activeTotal ?? "0")),
    activeCount: Number(aggRows[0]?.activeCount ?? 0),
    voidedCount: Number(aggRows[0]?.voidedCount ?? 0),
    total,
    page: Math.min(filter.page, totalPages),
    pageSize: filter.pageSize,
    totalPages,
    categories: catRows.map((c) => c.category),
  };
}

/**
 * Lists non-project company income & vendor refunds with filters & totals.
 */
export async function listCompanyOtherIncomesWorkspace(
  rawFilter: Partial<CompanyIncomeFilterInput> = {},
): Promise<{
  items: CompanyOtherIncomeDto[];
  activeTotalPaise: number;
  activeCount: number;
  voidedCount: number;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  await requireMemberAccess();
  const parsed = companyIncomeFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : companyIncomeFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      activeTotalPaise: 0,
      activeCount: 0,
      voidedCount: 0,
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
    };
  }

  await ensureBootstrapReady();
  const db = getDb();
  const baseConditions = [];

  if (filter.incomeType !== "ALL") {
    baseConditions.push(eq(companyOtherIncomes.incomeType, filter.incomeType));
  }
  if (filter.accountPublicId) {
    baseConditions.push(eq(financialAccounts.publicId, filter.accountPublicId));
  }
  if (filter.fromDate) {
    baseConditions.push(gte(companyOtherIncomes.receiptDate, filter.fromDate));
  }
  if (filter.toDate) {
    baseConditions.push(lte(companyOtherIncomes.receiptDate, filter.toDate));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    baseConditions.push(
      or(
        sql`LOWER(${companyOtherIncomes.incomeCode}) LIKE ${pattern}`,
        sql`LOWER(${companyOtherIncomes.category}) LIKE ${pattern}`,
        sql`LOWER(${companyOtherIncomes.description}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyOtherIncomes.payerName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${companyOtherIncomes.referenceNumber}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const listConditions = filter.includeVoided
    ? baseConditions
    : [...baseConditions, isNull(companyOtherIncomes.voidedAt)];

  const baseWhere = baseConditions.length > 0 ? and(...baseConditions) : undefined;
  const listWhere = listConditions.length > 0 ? and(...listConditions) : undefined;

  const [aggRows, countRows, rows] = await Promise.all([
    db
      .select({
        activeTotal: sql<string>`COALESCE(SUM(CASE WHEN ${companyOtherIncomes.voidedAt} IS NULL THEN ${companyOtherIncomes.amountPaise} ELSE 0 END), 0)`,
        activeCount: sql<string>`SUM(CASE WHEN ${companyOtherIncomes.voidedAt} IS NULL THEN 1 ELSE 0 END)`,
        voidedCount: sql<string>`SUM(CASE WHEN ${companyOtherIncomes.voidedAt} IS NOT NULL THEN 1 ELSE 0 END)`,
      })
      .from(companyOtherIncomes)
      .innerJoin(
        financialAccounts,
        eq(companyOtherIncomes.accountId, financialAccounts.id),
      )
      .where(baseWhere),
    db
      .select({ total: count() })
      .from(companyOtherIncomes)
      .innerJoin(
        financialAccounts,
        eq(companyOtherIncomes.accountId, financialAccounts.id),
      )
      .where(listWhere),
    db
      .select({
        inc: companyOtherIncomes,
        accountPublicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
      })
      .from(companyOtherIncomes)
      .innerJoin(
        financialAccounts,
        eq(companyOtherIncomes.accountId, financialAccounts.id),
      )
      .where(listWhere)
      .orderBy(desc(companyOtherIncomes.receiptDate), desc(companyOtherIncomes.id))
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize),
  ]);

  const [actorMap, attachmentCounts] = await Promise.all([
    loadActorMap(
      rows.flatMap((r) => [r.inc.recordedByUserId, r.inc.voidedByUserId]),
    ),
    getAttachmentCountsByTransactionIds(
      "OTHER_INCOME",
      rows.map((r) => r.inc.id),
    ),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  return {
    items: rows.map((r) => ({
      publicId: r.inc.publicId,
      incomeCode: r.inc.incomeCode,
      incomeType: r.inc.incomeType,
      category: r.inc.category,
      amountPaise: Number(r.inc.amountPaise),
      receiptDate: r.inc.receiptDate,
      description: r.inc.description,
      payerName: r.inc.payerName,
      paymentMethod: r.inc.paymentMethod,
      accountPublicId: r.accountPublicId,
      accountCode: r.accountCode,
      accountName: r.accountName,
      referenceNumber: r.inc.referenceNumber,
      notes: r.inc.notes,
      receiptUrl: r.inc.receiptUrl,
      attachmentCount: attachmentCounts.get(r.inc.id) ?? 0,
      recordedBy: r.inc.recordedByUserId
        ? (actorMap.get(r.inc.recordedByUserId) ?? null)
        : null,
      createdAt: r.inc.createdAt.toISOString(),
      isVoided: r.inc.voidedAt !== null,
      voidedAt: r.inc.voidedAt ? r.inc.voidedAt.toISOString() : null,
      voidedBy: r.inc.voidedByUserId
        ? (actorMap.get(r.inc.voidedByUserId) ?? null)
        : null,
      voidReason: r.inc.voidReason,
    })),
    activeTotalPaise: Number(BigInt(aggRows[0]?.activeTotal ?? "0")),
    activeCount: Number(aggRows[0]?.activeCount ?? 0),
    voidedCount: Number(aggRows[0]?.voidedCount ?? 0),
    total,
    page: Math.min(filter.page, totalPages),
    pageSize: filter.pageSize,
    totalPages,
  };
}
