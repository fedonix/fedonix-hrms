import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  companyExpenseCategories,
  companyExpenses,
  companyIncomes,
  projectExpenses,
  projectPayments,
  projects,
  users,
} from "@/db/schema/simplified";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateCompanyFinanceSummary,
  getMonthDateBounds,
  type CompanyFinanceSummary,
} from "@/lib/money-simplified";
import { requireMemberAccess } from "@/server/auth/guards";

export interface ExpenseCategoryDto {
  publicId: string;
  name: string;
  isSystem: boolean;
  isActive: boolean;
}

export interface CompanyExpenseItemDto {
  publicId: string;
  categoryPublicId: string;
  categoryName: string;
  amountPaise: number;
  expenseDate: string;
  description: string;
  employeeName: string | null;
  salaryMonth: string | null;
  notes: string | null;
  customFields: Array<{ name: string; value: string }>;
  createdAt: string;
}

export interface CompanyIncomeItemDto {
  publicId: string;
  sourceName: string;
  amountPaise: number;
  incomeDate: string;
  description: string;
  notes: string | null;
  createdAt: string;
}

export interface UnifiedTransactionDto {
  id: string;
  source:
    | "PROJECT_PAYMENT"
    | "COMPANY_INCOME"
    | "PROJECT_EXPENSE"
    | "COMPANY_EXPENSE";
  date: string;
  category: string;
  description: string;
  projectName: string | null;
  projectPublicId: string | null;
  amountPaise: number;
  direction: "INFLOW" | "OUTFLOW";
}

export interface MonthlySummaryDto {
  month: string;
  projectIncomePaise: number;
  companyIncomePaise: number;
  projectExpensesPaise: number;
  companyExpensesPaise: number;
  netCashMovementPaise: number;
}

export interface CompanyFinanceWorkspaceDto {
  selectedMonth: string; // "ALL" or "YYYY-MM"
  summary: CompanyFinanceSummary;
  categories: ExpenseCategoryDto[];
  companyExpenses: CompanyExpenseItemDto[];
  companyIncomes: CompanyIncomeItemDto[];
  transactions: UnifiedTransactionDto[];
  monthlySummaries: MonthlySummaryDto[];
}

export interface QuickProjectOptionDto {
  publicId: string;
  name: string;
  status: string;
  bdaExecutiveName: string | null;
}

export interface ActiveMemberOptionDto {
  publicId: string;
  displayName: string;
  role: string;
}

export interface SimplifiedDashboardDto {
  activeProjects: number;
  completedProjects: number;
  totalContractPaise: number;
  totalReceiptsPaise: number;
  totalPendingPaise: number;
  totalProjectExpensesPaise: number;
  totalCompanyExpensesPaise: number;
  companyNetCashMovementPaise: number;
  recentProjects: Array<{
    publicId: string;
    name: string;
    status: string;
    contractAmountPaise: number;
    receivedPaise: number;
  }>;
  recentTransactions: UnifiedTransactionDto[];
  activeCategories: ExpenseCategoryDto[];
  quickProjects: QuickProjectOptionDto[];
  activeMembers: ActiveMemberOptionDto[];
  bdaExecutives: string[];
}

export async function getCompanyFinanceWorkspace(
  rawMonth?: string,
): Promise<CompanyFinanceWorkspaceDto> {
  await requireMemberAccess();

  const selectedMonth =
    rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : "ALL";
  const bounds =
    selectedMonth !== "ALL" ? getMonthDateBounds(selectedMonth) : null;

  if (!isDatabaseConfigured()) {
    return {
      selectedMonth,
      summary: calculateCompanyFinanceSummary({
        projectIncomePaise: 0,
        companyIncomePaise: 0,
        projectExpensesPaise: 0,
        companyExpensesPaise: 0,
        salariesPaidPaise: 0,
      }),
      categories: [],
      companyExpenses: [],
      companyIncomes: [],
      transactions: [],
      monthlySummaries: [],
    };
  }

  const db = getDb();

  const ppWhere = bounds
    ? and(
        gte(projectPayments.paymentDate, bounds.startDate),
        lte(projectPayments.paymentDate, bounds.endDate),
      )
    : undefined;

  const peWhere = bounds
    ? and(
        gte(projectExpenses.expenseDate, bounds.startDate),
        lte(projectExpenses.expenseDate, bounds.endDate),
      )
    : undefined;

  const ceWhere = bounds
    ? and(
        gte(companyExpenses.expenseDate, bounds.startDate),
        lte(companyExpenses.expenseDate, bounds.endDate),
      )
    : undefined;

  const ciWhere = bounds
    ? and(
        gte(companyIncomes.incomeDate, bounds.startDate),
        lte(companyIncomes.incomeDate, bounds.endDate),
      )
    : undefined;

  const [
    ppSumRows,
    ciSumRows,
    peSumRows,
    ceSumRows,
    salarySumRows,
    categoriesRows,
    ceListRows,
    ciListRows,
    ppHistoryRows,
    peHistoryRows,
    ppMonthlyRows,
    ciMonthlyRows,
    peMonthlyRows,
    ceMonthlyRows,
  ] = await Promise.all([
    db
      .select({
        total: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
      })
      .from(projectPayments)
      .where(ppWhere),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${companyIncomes.amountPaise}), 0)`,
      })
      .from(companyIncomes)
      .where(ciWhere),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
      })
      .from(projectExpenses)
      .where(peWhere),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
      })
      .from(companyExpenses)
      .where(ceWhere),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
      })
      .from(companyExpenses)
      .innerJoin(
        companyExpenseCategories,
        eq(companyExpenses.categoryId, companyExpenseCategories.id),
      )
      .where(
        ceWhere
          ? and(ceWhere, sql`LOWER(${companyExpenseCategories.name}) = 'salary'`)
          : sql`LOWER(${companyExpenseCategories.name}) = 'salary'`,
      ),

    db
      .select({
        publicId: companyExpenseCategories.publicId,
        name: companyExpenseCategories.name,
        isSystem: companyExpenseCategories.isSystem,
        isActive: companyExpenseCategories.isActive,
      })
      .from(companyExpenseCategories)
      .orderBy(asc(companyExpenseCategories.id)),

    db
      .select({
        publicId: companyExpenses.publicId,
        categoryPublicId: companyExpenseCategories.publicId,
        categoryName: companyExpenseCategories.name,
        amountPaise: companyExpenses.amountPaise,
        expenseDate: companyExpenses.expenseDate,
        description: companyExpenses.description,
        employeeName: companyExpenses.employeeName,
        salaryMonth: companyExpenses.salaryMonth,
        notes: companyExpenses.notes,
        customFieldsJson: companyExpenses.customFieldsJson,
        createdAt: companyExpenses.createdAt,
      })
      .from(companyExpenses)
      .innerJoin(
        companyExpenseCategories,
        eq(companyExpenses.categoryId, companyExpenseCategories.id),
      )
      .where(ceWhere)
      .orderBy(desc(companyExpenses.expenseDate), desc(companyExpenses.id))
      .limit(100),

    db
      .select({
        publicId: companyIncomes.publicId,
        sourceName: companyIncomes.sourceName,
        amountPaise: companyIncomes.amountPaise,
        incomeDate: companyIncomes.incomeDate,
        description: companyIncomes.description,
        notes: companyIncomes.notes,
        createdAt: companyIncomes.createdAt,
      })
      .from(companyIncomes)
      .where(ciWhere)
      .orderBy(desc(companyIncomes.incomeDate), desc(companyIncomes.id))
      .limit(100),

    db
      .select({
        publicId: projectPayments.publicId,
        amountPaise: projectPayments.amountPaise,
        paymentDate: projectPayments.paymentDate,
        description: projectPayments.description,
        projectName: projects.name,
        projectPublicId: projects.publicId,
      })
      .from(projectPayments)
      .innerJoin(projects, eq(projectPayments.projectId, projects.id))
      .where(ppWhere)
      .orderBy(desc(projectPayments.paymentDate), desc(projectPayments.id))
      .limit(100),

    db
      .select({
        publicId: projectExpenses.publicId,
        amountPaise: projectExpenses.amountPaise,
        expenseDate: projectExpenses.expenseDate,
        category: projectExpenses.category,
        description: projectExpenses.description,
        projectName: projects.name,
        projectPublicId: projects.publicId,
      })
      .from(projectExpenses)
      .innerJoin(projects, eq(projectExpenses.projectId, projects.id))
      .where(peWhere)
      .orderBy(desc(projectExpenses.expenseDate), desc(projectExpenses.id))
      .limit(100),

    // Monthly breakdowns (overall)
    db
      .select({
        month: sql<string>`DATE_FORMAT(${projectPayments.paymentDate}, '%Y-%m') AS month_key`,
        total: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
      })
      .from(projectPayments)
      .groupBy(sql.raw("month_key")),

    db
      .select({
        month: sql<string>`DATE_FORMAT(${companyIncomes.incomeDate}, '%Y-%m') AS month_key`,
        total: sql<string>`COALESCE(SUM(${companyIncomes.amountPaise}), 0)`,
      })
      .from(companyIncomes)
      .groupBy(sql.raw("month_key")),

    db
      .select({
        month: sql<string>`DATE_FORMAT(${projectExpenses.expenseDate}, '%Y-%m') AS month_key`,
        total: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
      })
      .from(projectExpenses)
      .groupBy(sql.raw("month_key")),

    db
      .select({
        month: sql<string>`DATE_FORMAT(${companyExpenses.expenseDate}, '%Y-%m') AS month_key`,
        total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
      })
      .from(companyExpenses)
      .groupBy(sql.raw("month_key")),
  ]);

  const summary = calculateCompanyFinanceSummary({
    projectIncomePaise: BigInt(ppSumRows[0]?.total ?? "0"),
    companyIncomePaise: BigInt(ciSumRows[0]?.total ?? "0"),
    projectExpensesPaise: BigInt(peSumRows[0]?.total ?? "0"),
    companyExpensesPaise: BigInt(ceSumRows[0]?.total ?? "0"),
    salariesPaidPaise: BigInt(salarySumRows[0]?.total ?? "0"),
  });

  const companyIncomesDto: CompanyIncomeItemDto[] = ciListRows.map((r) => ({
    publicId: r.publicId,
    sourceName: r.sourceName,
    amountPaise: r.amountPaise,
    incomeDate: r.incomeDate,
    description: r.description,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  }));

  const companyExpensesDto: CompanyExpenseItemDto[] = ceListRows.map((r) => ({
    publicId: r.publicId,
    categoryPublicId: r.categoryPublicId,
    categoryName: r.categoryName,
    amountPaise: r.amountPaise,
    expenseDate: r.expenseDate,
    description: r.description,
    employeeName: r.employeeName,
    salaryMonth: r.salaryMonth,
    notes: r.notes,
    customFields: r.customFieldsJson ?? [],
    createdAt: r.createdAt.toISOString(),
  }));

  const transactions: UnifiedTransactionDto[] = [
    ...ppHistoryRows.map((p) => ({
      id: `pp-${p.publicId}`,
      source: "PROJECT_PAYMENT" as const,
      date: p.paymentDate,
      category: "Project Payment",
      description: p.description ?? "Project receipt",
      projectName: p.projectName,
      projectPublicId: p.projectPublicId,
      amountPaise: p.amountPaise,
      direction: "INFLOW" as const,
    })),
    ...companyIncomesDto.map((ci) => ({
      id: `ci-${ci.publicId}`,
      source: "COMPANY_INCOME" as const,
      date: ci.incomeDate,
      category: ci.sourceName,
      description: ci.description,
      projectName: null,
      projectPublicId: null,
      amountPaise: ci.amountPaise,
      direction: "INFLOW" as const,
    })),
    ...peHistoryRows.map((e) => ({
      id: `pe-${e.publicId}`,
      source: "PROJECT_EXPENSE" as const,
      date: e.expenseDate,
      category: e.category,
      description: e.description,
      projectName: e.projectName,
      projectPublicId: e.projectPublicId,
      amountPaise: e.amountPaise,
      direction: "OUTFLOW" as const,
    })),
    ...companyExpensesDto.map((c) => ({
      id: `ce-${c.publicId}`,
      source: "COMPANY_EXPENSE" as const,
      date: c.expenseDate,
      category: c.categoryName,
      description: c.employeeName
        ? `${c.description} (${c.employeeName}${c.salaryMonth ? ` · ${c.salaryMonth}` : ""})`
        : c.description,
      projectName: null,
      projectPublicId: null,
      amountPaise: c.amountPaise,
      direction: "OUTFLOW" as const,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const monthMap = new Map<
    string,
    { income: bigint; compIncome: bigint; projExp: bigint; compExp: bigint }
  >();
  for (const r of ppMonthlyRows) {
    if (!r.month) continue;
    const entry = monthMap.get(r.month) ?? {
      income: 0n,
      compIncome: 0n,
      projExp: 0n,
      compExp: 0n,
    };
    entry.income += BigInt(r.total ?? "0");
    monthMap.set(r.month, entry);
  }
  for (const r of ciMonthlyRows) {
    if (!r.month) continue;
    const entry = monthMap.get(r.month) ?? {
      income: 0n,
      compIncome: 0n,
      projExp: 0n,
      compExp: 0n,
    };
    entry.compIncome += BigInt(r.total ?? "0");
    monthMap.set(r.month, entry);
  }
  for (const r of peMonthlyRows) {
    if (!r.month) continue;
    const entry = monthMap.get(r.month) ?? {
      income: 0n,
      compIncome: 0n,
      projExp: 0n,
      compExp: 0n,
    };
    entry.projExp += BigInt(r.total ?? "0");
    monthMap.set(r.month, entry);
  }
  for (const r of ceMonthlyRows) {
    if (!r.month) continue;
    const entry = monthMap.get(r.month) ?? {
      income: 0n,
      compIncome: 0n,
      projExp: 0n,
      compExp: 0n,
    };
    entry.compExp += BigInt(r.total ?? "0");
    monthMap.set(r.month, entry);
  }

  const monthlySummaries: MonthlySummaryDto[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, v]) => ({
      month,
      projectIncomePaise: Number(v.income),
      companyIncomePaise: Number(v.compIncome),
      projectExpensesPaise: Number(v.projExp),
      companyExpensesPaise: Number(v.compExp),
      netCashMovementPaise: Number(
        v.income + v.compIncome - v.projExp - v.compExp,
      ),
    }));

  return {
    selectedMonth,
    summary,
    categories: categoriesRows,
    companyExpenses: companyExpensesDto,
    companyIncomes: companyIncomesDto,
    transactions: transactions.slice(0, 100),
    monthlySummaries,
  };
}

export async function getSimplifiedDashboardData(): Promise<SimplifiedDashboardDto> {
  await requireMemberAccess();

  if (!isDatabaseConfigured()) {
    return {
      activeProjects: 0,
      completedProjects: 0,
      totalContractPaise: 0,
      totalReceiptsPaise: 0,
      totalPendingPaise: 0,
      totalProjectExpensesPaise: 0,
      totalCompanyExpensesPaise: 0,
      companyNetCashMovementPaise: 0,
      recentProjects: [],
      recentTransactions: [],
      activeCategories: [],
      quickProjects: [],
      activeMembers: [],
      bdaExecutives: [],
    };
  }

  const db = getDb();

  const [
    projTotalsRows,
    ciSumRows,
    peSumRows,
    ceSumRows,
    recentProjRows,
    recentPpRows,
    recentCiRows,
    recentPeRows,
    recentCeRows,
    activeCategories,
    activeMembers,
  ] = await Promise.all([
    db
      .select({
        publicId: projects.publicId,
        name: projects.name,
        status: projects.status,
        bdaExecutiveName: projects.bdaExecutiveName,
        contractAmountPaise: projects.contractAmountPaise,
        receivedPaise: sql<string>`COALESCE(SUM(${projectPayments.amountPaise}), 0)`,
      })
      .from(projects)
      .leftJoin(projectPayments, eq(projects.id, projectPayments.projectId))
      .groupBy(projects.id),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${companyIncomes.amountPaise}), 0)`,
      })
      .from(companyIncomes),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${projectExpenses.amountPaise}), 0)`,
      })
      .from(projectExpenses),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${companyExpenses.amountPaise}), 0)`,
      })
      .from(companyExpenses),

    db
      .select({
        id: projects.id,
        publicId: projects.publicId,
        name: projects.name,
        status: projects.status,
        contractAmountPaise: projects.contractAmountPaise,
      })
      .from(projects)
      .orderBy(desc(projects.updatedAt), desc(projects.id))
      .limit(5),

    db
      .select({
        publicId: projectPayments.publicId,
        amountPaise: projectPayments.amountPaise,
        paymentDate: projectPayments.paymentDate,
        description: projectPayments.description,
        projectName: projects.name,
        projectPublicId: projects.publicId,
      })
      .from(projectPayments)
      .innerJoin(projects, eq(projectPayments.projectId, projects.id))
      .orderBy(desc(projectPayments.paymentDate), desc(projectPayments.id))
      .limit(5),

    db
      .select({
        publicId: companyIncomes.publicId,
        amountPaise: companyIncomes.amountPaise,
        incomeDate: companyIncomes.incomeDate,
        sourceName: companyIncomes.sourceName,
        description: companyIncomes.description,
      })
      .from(companyIncomes)
      .orderBy(desc(companyIncomes.incomeDate), desc(companyIncomes.id))
      .limit(5),

    db
      .select({
        publicId: projectExpenses.publicId,
        amountPaise: projectExpenses.amountPaise,
        expenseDate: projectExpenses.expenseDate,
        category: projectExpenses.category,
        description: projectExpenses.description,
        projectName: projects.name,
        projectPublicId: projects.publicId,
      })
      .from(projectExpenses)
      .innerJoin(projects, eq(projectExpenses.projectId, projects.id))
      .orderBy(desc(projectExpenses.expenseDate), desc(projectExpenses.id))
      .limit(5),

    db
      .select({
        publicId: companyExpenses.publicId,
        amountPaise: companyExpenses.amountPaise,
        expenseDate: companyExpenses.expenseDate,
        categoryName: companyExpenseCategories.name,
        description: companyExpenses.description,
      })
      .from(companyExpenses)
      .innerJoin(
        companyExpenseCategories,
        eq(companyExpenses.categoryId, companyExpenseCategories.id),
      )
      .orderBy(desc(companyExpenses.expenseDate), desc(companyExpenses.id))
      .limit(5),

    db
      .select({
        publicId: companyExpenseCategories.publicId,
        name: companyExpenseCategories.name,
        isSystem: companyExpenseCategories.isSystem,
        isActive: companyExpenseCategories.isActive,
      })
      .from(companyExpenseCategories)
      .where(eq(companyExpenseCategories.isActive, true))
      .orderBy(asc(companyExpenseCategories.id)),

    db
      .select({
        publicId: users.publicId,
        displayName: users.displayName,
        role: users.role,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.displayName)),
  ]);

  let activeProjects = 0;
  let completedProjects = 0;
  let totalContractBig = 0n;
  let totalReceiptsBig = 0n;
  let totalPendingBig = 0n;

  const receivedByProjPublicId = new Map<string, number>();

  for (const r of projTotalsRows) {
    if (r.status === "ACTIVE") activeProjects++;
    if (r.status === "COMPLETED") completedProjects++;

    const contractBig = BigInt(r.contractAmountPaise);
    const receivedBig = BigInt(r.receivedPaise ?? "0");
    receivedByProjPublicId.set(r.publicId, Number(receivedBig));

    totalContractBig += contractBig;
    totalReceiptsBig += receivedBig;
    if (contractBig > receivedBig) {
      totalPendingBig += contractBig - receivedBig;
    }
  }

  const totalCompanyIncomeBig = BigInt(ciSumRows[0]?.total ?? "0");
  const totalProjectExpensesBig = BigInt(peSumRows[0]?.total ?? "0");
  const totalCompanyExpensesBig = BigInt(ceSumRows[0]?.total ?? "0");
  const netCashMovementBig =
    totalReceiptsBig +
    totalCompanyIncomeBig -
    totalProjectExpensesBig -
    totalCompanyExpensesBig;

  const recentTransactions: UnifiedTransactionDto[] = [
    ...recentPpRows.map((p) => ({
      id: `pp-${p.publicId}`,
      source: "PROJECT_PAYMENT" as const,
      date: p.paymentDate,
      category: "Project Payment",
      description: p.description ?? "Project receipt",
      projectName: p.projectName,
      projectPublicId: p.projectPublicId,
      amountPaise: p.amountPaise,
      direction: "INFLOW" as const,
    })),
    ...recentCiRows.map((ci) => ({
      id: `ci-${ci.publicId}`,
      source: "COMPANY_INCOME" as const,
      date: ci.incomeDate,
      category: ci.sourceName,
      description: ci.description,
      projectName: null,
      projectPublicId: null,
      amountPaise: ci.amountPaise,
      direction: "INFLOW" as const,
    })),
    ...recentPeRows.map((e) => ({
      id: `pe-${e.publicId}`,
      source: "PROJECT_EXPENSE" as const,
      date: e.expenseDate,
      category: e.category,
      description: e.description,
      projectName: e.projectName,
      projectPublicId: e.projectPublicId,
      amountPaise: e.amountPaise,
      direction: "OUTFLOW" as const,
    })),
    ...recentCeRows.map((c) => ({
      id: `ce-${c.publicId}`,
      source: "COMPANY_EXPENSE" as const,
      date: c.expenseDate,
      category: c.categoryName,
      description: c.description,
      projectName: null,
      projectPublicId: null,
      amountPaise: c.amountPaise,
      direction: "OUTFLOW" as const,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  const bdaSet = new Map<string, string>();
  for (const r of projTotalsRows) {
    const trimmed = r.bdaExecutiveName?.trim();
    if (trimmed && !bdaSet.has(trimmed.toLowerCase())) {
      bdaSet.set(trimmed.toLowerCase(), trimmed);
    }
  }

  const quickProjects: QuickProjectOptionDto[] = projTotalsRows
    .filter((r) => r.status !== "ARCHIVED")
    .map((r) => ({
      publicId: r.publicId,
      name: r.name,
      status: r.status,
      bdaExecutiveName: r.bdaExecutiveName,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const bdaExecutives = Array.from(bdaSet.values()).sort((a, b) =>
    a.localeCompare(b),
  );

  return {
    activeProjects,
    completedProjects,
    totalContractPaise: Number(totalContractBig),
    totalReceiptsPaise: Number(totalReceiptsBig),
    totalPendingPaise: Number(totalPendingBig),
    totalProjectExpensesPaise: Number(totalProjectExpensesBig),
    totalCompanyExpensesPaise: Number(totalCompanyExpensesBig),
    companyNetCashMovementPaise: Number(netCashMovementBig),
    recentProjects: recentProjRows.map((p) => ({
      publicId: p.publicId,
      name: p.name,
      status: p.status,
      contractAmountPaise: p.contractAmountPaise,
      receivedPaise: receivedByProjPublicId.get(p.publicId) ?? 0,
    })),
    recentTransactions,
    activeCategories,
    quickProjects,
    activeMembers,
    bdaExecutives,
  };
}
