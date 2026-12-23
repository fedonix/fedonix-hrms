import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  clients,
  financialAccounts,
  projectExpenses,
  projectPaymentRefunds,
  projectPayments,
  projects,
  users,
  type ClientStatus,
  type PaymentMethod,
  type PaymentType,
  type ProjectStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateProjectFinanceFromTotals,
  calculateProjectFinanceSummary,
  type ProjectFinanceSummary,
} from "@/lib/money";
import {
  projectFinanceListFilterSchema,
  type ProjectFinanceListFilterInput,
} from "@/lib/validators/finance";
import { requireMemberAccess } from "@/server/auth/guards";
import { getAttachmentCountsByTransactionIds } from "@/server/queries/attachments";
import { escapeLikePattern } from "@/server/queries/clients";

export interface LedgerActorDto {
  username: string;
  displayName: string;
}

export interface ProjectPaymentDto {
  publicId: string;
  paymentCode: string;
  paymentType: PaymentType;
  amountPaise: number;
  refundedAmountPaise: number;
  refundableRemainingPaise: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  accountName: string | null;
  accountCode: string | null;
  referenceNumber: string | null;
  description: string | null;
  notes: string | null;
  receiptUrl: string | null;
  receiptPublicId: string | null;
  attachmentCount: number;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface ProjectPaymentRefundDto {
  publicId: string;
  refundCode: string;
  paymentPublicId: string;
  paymentCode: string;
  amountPaise: number;
  refundDate: string;
  paymentMethod: PaymentMethod;
  accountName: string | null;
  accountCode: string | null;
  referenceNumber: string | null;
  reason: string;
  notes: string | null;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface ProjectExpenseDto {
  publicId: string;
  expenseCode: string;
  category: string;
  amountPaise: number;
  expenseDate: string;
  description: string;
  vendorName: string | null;
  paymentMethod: PaymentMethod;
  accountName: string | null;
  accountCode: string | null;
  referenceNumber: string | null;
  notes: string | null;
  receiptUrl: string | null;
  receiptPublicId: string | null;
  attachmentCount: number;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface ProjectFinanceWorkspaceDto {
  project: {
    publicId: string;
    projectCode: string;
    name: string;
    status: ProjectStatus;
    isArchived: boolean;
    archivedAt: string | null;
    contractAmountPaise: number;
    client: {
      publicId: string;
      clientCode: string;
      displayName: string;
      status: ClientStatus;
    };
  };
  summary: ProjectFinanceSummary;
  payments: ProjectPaymentDto[];
  refunds: ProjectPaymentRefundDto[];
  expenses: ProjectExpenseDto[];
  voidedPaymentCount: number;
  voidedRefundCount: number;
  voidedExpenseCount: number;
}

export interface GlobalProjectFinanceRowDto {
  projectPublicId: string;
  projectCode: string;
  projectName: string;
  projectType: string | null;
  status: ProjectStatus;
  isArchived: boolean;
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
    status: ClientStatus;
  };
  summary: ProjectFinanceSummary;
  updatedAt: string;
}

export interface GlobalProjectFinanceTotalsDto {
  projectCount: number;
  totalContractPaise: number;
  totalReceivedPaise: number;
  totalOutstandingPaise: number;
  totalProjectExpensesPaise: number;
  totalAvailableProjectCashPaise: number;
  totalProjectProfitPaise: number;
}

export interface GlobalProjectFinanceResult {
  items: GlobalProjectFinanceRowDto[];
  totals: GlobalProjectFinanceTotalsDto;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    active: number;
    archived: number;
  };
}

/**
 * Pure server query loading the complete Project Finance workspace for a single project.
 * Accessible to all 6 active internal accounts (1 SUPER_ADMIN + 5 MEMBER).
 */
export async function getProjectFinanceWorkspace(
  projectPublicId: string,
): Promise<ProjectFinanceWorkspaceDto | null> {
  await requireMemberAccess();

  if (
    !projectPublicId ||
    projectPublicId.length !== 26 ||
    !isDatabaseConfigured()
  ) {
    return null;
  }

  return loadProjectFinanceWorkspaceUnchecked(projectPublicId);
}

/**
 * Internal query helper shared by authenticated queries and live TiDB tests
 * after authorization has already been established.
 */
export async function loadProjectFinanceWorkspaceUnchecked(
  projectPublicId: string,
): Promise<ProjectFinanceWorkspaceDto | null> {
  const db = getDb();
  const projectRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      status: projects.status,
      isArchived: projects.isArchived,
      archivedAt: projects.archivedAt,
      contractAmountPaise: projects.contractAmountPaise,
      clientPublicId: clients.publicId,
      clientCode: clients.clientCode,
      clientDisplayName: clients.displayName,
      clientStatus: clients.status,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, projectPublicId))
    .limit(1);

  const project = projectRows[0];
  if (!project) return null;

  const [paymentRows, refundRows, expenseRows] = await Promise.all([
    db
      .select()
      .from(projectPayments)
      .where(eq(projectPayments.projectId, project.id))
      .orderBy(
        desc(projectPayments.paymentDate),
        desc(projectPayments.createdAt),
        desc(projectPayments.id),
      ),
    db
      .select()
      .from(projectPaymentRefunds)
      .where(eq(projectPaymentRefunds.projectId, project.id))
      .orderBy(
        desc(projectPaymentRefunds.refundDate),
        desc(projectPaymentRefunds.createdAt),
        desc(projectPaymentRefunds.id),
      ),
    db
      .select()
      .from(projectExpenses)
      .where(eq(projectExpenses.projectId, project.id))
      .orderBy(
        desc(projectExpenses.expenseDate),
        desc(projectExpenses.createdAt),
        desc(projectExpenses.id),
      ),
  ]);

  const userIds = Array.from(
    new Set(
      [
        ...paymentRows.flatMap((p) => [p.recordedByUserId, p.voidedByUserId]),
        ...refundRows.flatMap((r) => [r.recordedByUserId, r.voidedByUserId]),
        ...expenseRows.flatMap((e) => [e.recordedByUserId, e.voidedByUserId]),
      ].filter((id): id is number => typeof id === "number"),
    ),
  );

  const accountIds = Array.from(
    new Set(
      [
        ...paymentRows.map((p) => p.accountId),
        ...refundRows.map((r) => r.accountId),
        ...expenseRows.map((e) => e.accountId),
      ].filter((id): id is number => typeof id === "number"),
    ),
  );

  const [
    actorRows,
    accountRows,
    paymentAttachmentCounts,
    expenseAttachmentCounts,
  ] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
    accountIds.length > 0
      ? db
          .select({
            id: financialAccounts.id,
            accountCode: financialAccounts.accountCode,
            name: financialAccounts.name,
          })
          .from(financialAccounts)
          .where(inArray(financialAccounts.id, accountIds))
      : Promise.resolve([]),
    getAttachmentCountsByTransactionIds(
      "PROJECT_PAYMENT",
      paymentRows.map((p) => p.id),
    ),
    getAttachmentCountsByTransactionIds(
      "PROJECT_EXPENSE",
      expenseRows.map((e) => e.id),
    ),
  ]);

  const actorMap = new Map<number, LedgerActorDto>(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );
  const accountMap = new Map(
    accountRows.map((a) => [a.id, { name: a.name, code: a.accountCode }]),
  );

  const paymentById = new Map(
    paymentRows.map((p) => [
      p.id,
      { publicId: p.publicId, paymentCode: p.paymentCode },
    ]),
  );

  const activeRefundByPaymentId = new Map<number, number>();
  const activeRefundAmountsPaise: number[] = [];
  let voidedRefundCount = 0;

  const refunds: ProjectPaymentRefundDto[] = refundRows.map((row) => {
    const amountPaise = Number(row.amountPaise);
    const isVoided = row.voidedAt !== null;
    if (isVoided) {
      voidedRefundCount += 1;
    } else {
      activeRefundAmountsPaise.push(amountPaise);
      activeRefundByPaymentId.set(
        row.projectPaymentId,
        (activeRefundByPaymentId.get(row.projectPaymentId) ?? 0) + amountPaise,
      );
    }

    const parentPayment = paymentById.get(row.projectPaymentId);
    const acc = accountMap.get(row.accountId);

    return {
      publicId: row.publicId,
      refundCode: row.refundCode,
      paymentPublicId: parentPayment?.publicId ?? "",
      paymentCode: parentPayment?.paymentCode ?? "—",
      amountPaise,
      refundDate: row.refundDate,
      paymentMethod: row.paymentMethod,
      accountName: acc?.name ?? null,
      accountCode: acc?.code ?? null,
      referenceNumber: row.referenceNumber,
      reason: row.reason,
      notes: row.notes,
      recordedBy: row.recordedByUserId
        ? (actorMap.get(row.recordedByUserId) ?? null)
        : null,
      createdAt: row.createdAt.toISOString(),
      isVoided,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidedBy: row.voidedByUserId
        ? (actorMap.get(row.voidedByUserId) ?? null)
        : null,
      voidReason: row.voidReason,
    };
  });

  const activePaymentAmountsPaise: number[] = [];
  let voidedPaymentCount = 0;

  const payments: ProjectPaymentDto[] = paymentRows.map((row) => {
    const amountPaise = Number(row.amountPaise);
    const isVoided = row.voidedAt !== null;
    if (isVoided) {
      voidedPaymentCount += 1;
    } else {
      activePaymentAmountsPaise.push(amountPaise);
    }
    const refundedAmountPaise = activeRefundByPaymentId.get(row.id) ?? 0;
    const refundableRemainingPaise = isVoided
      ? 0
      : Math.max(0, amountPaise - refundedAmountPaise);
    const acc = row.accountId ? accountMap.get(row.accountId) : null;

    return {
      publicId: row.publicId,
      paymentCode: row.paymentCode,
      paymentType: row.paymentType,
      amountPaise,
      refundedAmountPaise,
      refundableRemainingPaise,
      paymentDate: row.paymentDate,
      paymentMethod: row.paymentMethod,
      accountName: acc?.name ?? null,
      accountCode: acc?.code ?? null,
      referenceNumber: row.referenceNumber,
      description: row.description,
      notes: row.notes,
      receiptUrl: row.receiptUrl,
      receiptPublicId: row.receiptPublicId,
      attachmentCount: paymentAttachmentCounts.get(row.id) ?? 0,
      recordedBy: row.recordedByUserId
        ? (actorMap.get(row.recordedByUserId) ?? null)
        : null,
      createdAt: row.createdAt.toISOString(),
      isVoided,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidedBy: row.voidedByUserId
        ? (actorMap.get(row.voidedByUserId) ?? null)
        : null,
      voidReason: row.voidReason,
    };
  });

  const activeExpenseAmountsPaise: number[] = [];
  let voidedExpenseCount = 0;

  const expenses: ProjectExpenseDto[] = expenseRows.map((row) => {
    const amountPaise = Number(row.amountPaise);
    const isVoided = row.voidedAt !== null;
    if (isVoided) {
      voidedExpenseCount += 1;
    } else {
      activeExpenseAmountsPaise.push(amountPaise);
    }
    const acc = row.accountId ? accountMap.get(row.accountId) : null;

    return {
      publicId: row.publicId,
      expenseCode: row.expenseCode,
      category: row.category,
      amountPaise,
      expenseDate: row.expenseDate,
      description: row.description,
      vendorName: row.vendorName,
      paymentMethod: row.paymentMethod,
      accountName: acc?.name ?? null,
      accountCode: acc?.code ?? null,
      referenceNumber: row.referenceNumber,
      notes: row.notes,
      receiptUrl: row.receiptUrl,
      receiptPublicId: row.receiptPublicId,
      attachmentCount: expenseAttachmentCounts.get(row.id) ?? 0,
      recordedBy: row.recordedByUserId
        ? (actorMap.get(row.recordedByUserId) ?? null)
        : null,
      createdAt: row.createdAt.toISOString(),
      isVoided,
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidedBy: row.voidedByUserId
        ? (actorMap.get(row.voidedByUserId) ?? null)
        : null,
      voidReason: row.voidReason,
    };
  });

  const contractAmountPaise = Number(project.contractAmountPaise);
  const summary = calculateProjectFinanceSummary({
    contractAmountPaise,
    activePaymentAmountsPaise,
    activeExpenseAmountsPaise,
    activeRefundAmountsPaise,
  });

  return {
    project: {
      publicId: project.publicId,
      projectCode: project.projectCode,
      name: project.name,
      status: project.status,
      isArchived: project.isArchived,
      archivedAt: project.archivedAt ? project.archivedAt.toISOString() : null,
      contractAmountPaise,
      client: {
        publicId: project.clientPublicId,
        clientCode: project.clientCode,
        displayName: project.clientDisplayName,
        status: project.clientStatus,
      },
    },
    summary,
    payments,
    refunds,
    expenses,
    voidedPaymentCount,
    voidedRefundCount,
    voidedExpenseCount,
  };
}

/**
 * Global Project Finance Overview across all projects.
 * Accessible to all 6 active internal accounts regardless of project assignments.
 */
export async function listProjectFinanceOverview(
  rawFilter: Partial<ProjectFinanceListFilterInput> = {},
): Promise<GlobalProjectFinanceResult> {
  await requireMemberAccess();

  const parsed = projectFinanceListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : projectFinanceListFilterSchema.parse({});

  const emptyTotals: GlobalProjectFinanceTotalsDto = {
    projectCount: 0,
    totalContractPaise: 0,
    totalReceivedPaise: 0,
    totalOutstandingPaise: 0,
    totalProjectExpensesPaise: 0,
    totalAvailableProjectCashPaise: 0,
    totalProjectProfitPaise: 0,
  };

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      totals: emptyTotals,
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      counts: { active: 0, archived: 0 },
    };
  }

  const db = getDb();
  const conditions = [];

  if (filter.archive === "ACTIVE") {
    conditions.push(eq(projects.isArchived, false));
  } else if (filter.archive === "ARCHIVED") {
    conditions.push(eq(projects.isArchived, true));
  }

  if (filter.status !== "ALL") {
    conditions.push(eq(projects.status, filter.status));
  }

  if (filter.clientPublicId) {
    conditions.push(eq(clients.publicId, filter.clientPublicId));
  }

  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${projects.projectCode}) LIKE ${pattern}`,
        sql`LOWER(${projects.name}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projects.projectType}, '')) LIKE ${pattern}`,
        sql`LOWER(${clients.displayName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.businessName}, '')) LIKE ${pattern}`,
        sql`LOWER(${clients.clientCode}) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [archiveCountRows, projectRows] = await Promise.all([
    db
      .select({
        isArchived: projects.isArchived,
        total: count(),
      })
      .from(projects)
      .groupBy(projects.isArchived),
    db
      .select({
        id: projects.id,
        publicId: projects.publicId,
        projectCode: projects.projectCode,
        name: projects.name,
        projectType: projects.projectType,
        status: projects.status,
        isArchived: projects.isArchived,
        contractAmountPaise: projects.contractAmountPaise,
        updatedAt: projects.updatedAt,
        clientPublicId: clients.publicId,
        clientCode: clients.clientCode,
        clientDisplayName: clients.displayName,
        clientStatus: clients.status,
      })
      .from(projects)
      .innerJoin(clients, eq(projects.clientId, clients.id))
      .where(whereClause)
      .orderBy(desc(projects.updatedAt), desc(projects.id)),
  ]);

  let activeCount = 0;
  let archivedCount = 0;
  for (const row of archiveCountRows) {
    if (row.isArchived) archivedCount = Number(row.total);
    else activeCount = Number(row.total);
  }

  if (projectRows.length === 0) {
    return {
      items: [],
      totals: emptyTotals,
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      counts: { active: activeCount, archived: archivedCount },
    };
  }

  const projectIds = projectRows.map((p) => p.id);

  const [paymentAggRows, refundAggRows, expenseAggRows] = await Promise.all([
    db
      .select({
        projectId: projectPayments.projectId,
        totalReceivedPaise: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
        activePaymentCount: count(),
      })
      .from(projectPayments)
      .where(
        and(
          inArray(projectPayments.projectId, projectIds),
          isNull(projectPayments.voidedAt),
        ),
      )
      .groupBy(projectPayments.projectId),
    db
      .select({
        projectId: projectPaymentRefunds.projectId,
        totalRefundedPaise: sql<string>`COALESCE(SUM(${projectPaymentRefunds.amountPaise}), 0)`,
        activeRefundCount: count(),
      })
      .from(projectPaymentRefunds)
      .where(
        and(
          inArray(projectPaymentRefunds.projectId, projectIds),
          isNull(projectPaymentRefunds.voidedAt),
        ),
      )
      .groupBy(projectPaymentRefunds.projectId),
    db
      .select({
        projectId: projectExpenses.projectId,
        projectExpensesPaise: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
        activeExpenseCount: count(),
      })
      .from(projectExpenses)
      .where(
        and(
          inArray(projectExpenses.projectId, projectIds),
          isNull(projectExpenses.voidedAt),
        ),
      )
      .groupBy(projectExpenses.projectId),
  ]);

  const paymentAggMap = new Map(
    paymentAggRows.map((r) => [
      r.projectId,
      {
        totalReceivedPaise: Number(BigInt(r.totalReceivedPaise ?? "0")),
        activePaymentCount: Number(r.activePaymentCount ?? 0),
      },
    ]),
  );

  const refundAggMap = new Map(
    refundAggRows.map((r) => [
      r.projectId,
      {
        totalRefundedPaise: Number(BigInt(r.totalRefundedPaise ?? "0")),
        activeRefundCount: Number(r.activeRefundCount ?? 0),
      },
    ]),
  );

  const expenseAggMap = new Map(
    expenseAggRows.map((r) => [
      r.projectId,
      {
        projectExpensesPaise: Number(BigInt(r.projectExpensesPaise ?? "0")),
        activeExpenseCount: Number(r.activeExpenseCount ?? 0),
      },
    ]),
  );

  const allComputedRows: GlobalProjectFinanceRowDto[] = projectRows.map((p) => {
    const payAgg = paymentAggMap.get(p.id);
    const refAgg = refundAggMap.get(p.id);
    const expAgg = expenseAggMap.get(p.id);
    const summary = calculateProjectFinanceFromTotals({
      contractAmountPaise: Number(p.contractAmountPaise),
      totalReceivedPaise: payAgg?.totalReceivedPaise ?? 0,
      totalRefundedPaise: refAgg?.totalRefundedPaise ?? 0,
      projectExpensesPaise: expAgg?.projectExpensesPaise ?? 0,
      activePaymentCount: payAgg?.activePaymentCount ?? 0,
      activeRefundCount: refAgg?.activeRefundCount ?? 0,
      activeExpenseCount: expAgg?.activeExpenseCount ?? 0,
    });

    return {
      projectPublicId: p.publicId,
      projectCode: p.projectCode,
      projectName: p.name,
      projectType: p.projectType,
      status: p.status,
      isArchived: p.isArchived,
      client: {
        publicId: p.clientPublicId,
        clientCode: p.clientCode,
        displayName: p.clientDisplayName,
        status: p.clientStatus,
      },
      summary,
      updatedAt: p.updatedAt.toISOString(),
    };
  });

  const balanceFiltered = allComputedRows.filter((row) => {
    if (filter.balance === "OUTSTANDING") {
      return row.summary.outstandingAmountPaise > 0;
    }
    if (filter.balance === "FULLY_PAID") {
      return (
        row.summary.contractAmountPaise > 0 &&
        row.summary.outstandingAmountPaise === 0
      );
    }
    if (filter.balance === "NEGATIVE_CASH") {
      return row.summary.availableProjectCashPaise < 0;
    }
    if (filter.balance === "NO_CONTRACT") {
      return row.summary.contractAmountPaise === 0;
    }
    return true;
  });

  // Aggregate portfolio totals across all matching filtered rows using BigInt
  let totalContract = 0n;
  let totalReceived = 0n;
  let totalOutstanding = 0n;
  let totalExpenses = 0n;
  let totalCash = 0n;
  let totalProfit = 0n;

  for (const row of balanceFiltered) {
    totalContract += BigInt(row.summary.contractAmountPaise);
    totalReceived += BigInt(row.summary.totalReceivedPaise);
    totalOutstanding += BigInt(row.summary.outstandingAmountPaise);
    totalExpenses += BigInt(row.summary.projectExpensesPaise);
    totalCash += BigInt(row.summary.availableProjectCashPaise);
    totalProfit += BigInt(row.summary.projectProfitPaise);
  }

  const total = balanceFiltered.length;
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));
  const safePage = Math.min(filter.page, totalPages);
  const startIndex = (safePage - 1) * filter.pageSize;
  const paginatedItems = balanceFiltered.slice(
    startIndex,
    startIndex + filter.pageSize,
  );

  return {
    items: paginatedItems,
    totals: {
      projectCount: total,
      totalContractPaise: Number(totalContract),
      totalReceivedPaise: Number(totalReceived),
      totalOutstandingPaise: Number(totalOutstanding),
      totalProjectExpensesPaise: Number(totalExpenses),
      totalAvailableProjectCashPaise: Number(totalCash),
      totalProjectProfitPaise: Number(totalProfit),
    },
    total,
    page: safePage,
    pageSize: filter.pageSize,
    totalPages,
    counts: { active: activeCount, archived: archivedCount },
  };
}

/**
 * Lists distinct previously-used direct project expense categories for ComboboxInput suggestions.
 */
export async function listDistinctProjectExpenseCategories(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ category: projectExpenses.category })
    .from(projectExpenses)
    .orderBy(asc(projectExpenses.category));

  return rows
    .map((r) => r.category)
    .filter((val): val is string => Boolean(val && val.trim().length > 0));
}
