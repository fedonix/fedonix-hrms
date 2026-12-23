import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  employees,
  employeeSalaryRevisions,
  financialAccounts,
  salaryPayments,
  salaryPeriods,
  users,
  type EmployeeStatus,
  type PaymentMethod,
  type SalaryPaymentKind,
  type UserRole,
} from "@/db/schema";
import {
  getCurrentBusinessMonth,
  getEffectivePayrollPeriodForRevision,
} from "@/lib/dates";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateSalaryPeriodSummary,
  type SalaryPeriodSummary,
} from "@/lib/money";
import {
  employeeListFilterSchema,
  type EmployeeListFilterInput,
} from "@/lib/validators/employees";
import { requireMemberAccess } from "@/server/auth/guards";
import { getAttachmentCountsByTransactionIds } from "@/server/queries/attachments";
import { escapeLikePattern } from "@/server/queries/clients";
import type { LedgerActorDto } from "@/server/queries/finance";
import { resolveSalaryRevisionForPeriod } from "@/server/services/salaries";

export interface LinkableUserOptionDto {
  publicId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  linkedEmployeeCode: string | null;
}

export interface EmployeeListRowDto {
  publicId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string | null;
  email: string | null;
  phone: string | null;
  employmentStatus: EmployeeStatus;
  joiningDate: string;
  exitDate: string | null;
  linkedUser: {
    publicId: string;
    username: string;
    displayName: string;
    role: UserRole;
    isActive: boolean;
  } | null;
  currentMonthlySalaryPaise: number | null;
  latestRevisionEffectiveFrom: string | null;
}

export interface SalaryRevisionDto {
  publicId: string;
  monthlySalaryPaise: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  effectivePayrollPeriod: string;
  revisionReason: string;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isCurrent: boolean;
}

export interface EmployeeSalaryPeriodRowDto {
  publicId: string;
  periodCode: string;
  periodKey: string;
  baseRevisionSalaryPaise: number;
  grossAdjustmentReason: string | null;
  deductionReason: string | null;
  notes: string | null;
  summary: SalaryPeriodSummary;
}

export interface EmployeeSalaryPaymentRowDto {
  publicId: string;
  paymentCode: string;
  periodKey: string;
  paymentKind: SalaryPaymentKind;
  amountPaise: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  accountCode: string;
  accountName: string;
  referenceNumber: string | null;
  notes: string | null;
  attachmentCount: number;
  recordedBy: LedgerActorDto | null;
  createdAt: string;
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: LedgerActorDto | null;
  voidReason: string | null;
}

export interface EmployeeProfileDto {
  employee: {
    publicId: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    department: string | null;
    email: string | null;
    phone: string | null;
    whatsappNumber: string | null;
    address: string | null;
    employmentStatus: EmployeeStatus;
    joiningDate: string;
    exitDate: string | null;
    notes: string | null;
    linkedUser: {
      publicId: string;
      username: string;
      displayName: string;
      role: UserRole;
      isActive: boolean;
    } | null;
    createdAt: string;
  };
  currentMonthlySalaryPaise: number | null;
  revisions: SalaryRevisionDto[];
  periods: EmployeeSalaryPeriodRowDto[];
  payments: EmployeeSalaryPaymentRowDto[];
  totals: {
    totalAccruedPaise: number;
    totalPaidTowardBasePaise: number;
    totalRemainingPayablePaise: number;
    totalAdvancesPaidPaise: number;
    totalBonusesPaidPaise: number;
  };
}

export async function listUsersForEmployeeLinking(): Promise<
  LinkableUserOptionDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const [allUsers, linkedEmps] = await Promise.all([
    db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
      })
      .from(users)
      .orderBy(desc(users.role), asc(users.username)),
    db
      .select({
        linkedUserId: employees.linkedUserId,
        employeeCode: employees.employeeCode,
      })
      .from(employees)
      .where(isNotNull(employees.linkedUserId)),
  ]);

  const linkedMap = new Map<number, string>();
  for (const e of linkedEmps) {
    if (e.linkedUserId !== null) linkedMap.set(e.linkedUserId, e.employeeCode);
  }

  return allUsers.map((u) => ({
    publicId: u.publicId,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    isActive: u.isActive,
    linkedEmployeeCode: linkedMap.get(u.id) ?? null,
  }));
}

export async function listEmployeesDirectory(
  rawFilter: Partial<EmployeeListFilterInput> = {},
): Promise<{
  items: EmployeeListRowDto[];
  counts: {
    total: number;
    active: number;
    onLeave: number;
    inactive: number;
    exited: number;
    linked: number;
    staffOnly: number;
  };
}> {
  await requireMemberAccess();
  const parsed = employeeListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : employeeListFilterSchema.parse({});

  const emptyCounts = {
    total: 0,
    active: 0,
    onLeave: 0,
    inactive: 0,
    exited: 0,
    linked: 0,
    staffOnly: 0,
  };

  if (!isDatabaseConfigured()) {
    return { items: [], counts: emptyCounts };
  }

  const db = getDb();
  const allRows = await db
    .select({
      emp: employees,
      userPublicId: users.publicId,
      userUsername: users.username,
      userDisplayName: users.displayName,
      userRole: users.role,
      userIsActive: users.isActive,
    })
    .from(employees)
    .leftJoin(users, eq(employees.linkedUserId, users.id))
    .orderBy(asc(employees.employeeCode));

  const counts = { ...emptyCounts, total: allRows.length };
  for (const r of allRows) {
    if (r.emp.employmentStatus === "ACTIVE") counts.active += 1;
    else if (r.emp.employmentStatus === "ON_LEAVE") counts.onLeave += 1;
    else if (r.emp.employmentStatus === "INACTIVE") counts.inactive += 1;
    else if (r.emp.employmentStatus === "EXITED") counts.exited += 1;
    if (r.emp.linkedUserId !== null) counts.linked += 1;
    else counts.staffOnly += 1;
  }

  const conditions = [];
  if (filter.status !== "ALL") {
    conditions.push(eq(employees.employmentStatus, filter.status));
  }
  if (filter.linked === "LINKED") {
    conditions.push(isNotNull(employees.linkedUserId));
  } else if (filter.linked === "UNLINKED") {
    conditions.push(isNull(employees.linkedUserId));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${employees.employeeCode}) LIKE ${pattern}`,
        sql`LOWER(${employees.fullName}) LIKE ${pattern}`,
        sql`LOWER(${employees.designation}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${employees.department}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${employees.email}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${users.username}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const filteredRows = await db
    .select({
      emp: employees,
      userPublicId: users.publicId,
      userUsername: users.username,
      userDisplayName: users.displayName,
      userRole: users.role,
      userIsActive: users.isActive,
    })
    .from(employees)
    .leftJoin(users, eq(employees.linkedUserId, users.id))
    .where(whereClause)
    .orderBy(asc(employees.employeeCode));

  const empIds = filteredRows.map((r) => r.emp.id);
  const revRows =
    empIds.length > 0
      ? await db
          .select()
          .from(employeeSalaryRevisions)
          .where(inArray(employeeSalaryRevisions.employeeId, empIds))
          .orderBy(
            asc(employeeSalaryRevisions.effectiveFrom),
            asc(employeeSalaryRevisions.id),
          )
      : [];

  const revByEmp = new Map<
    number,
    Array<{ id: number; monthlySalaryPaise: number; effectiveFrom: string }>
  >();
  for (const rev of revRows) {
    const list = revByEmp.get(rev.employeeId) ?? [];
    list.push({
      id: rev.id,
      monthlySalaryPaise: Number(rev.monthlySalaryPaise),
      effectiveFrom: rev.effectiveFrom,
    });
    revByEmp.set(rev.employeeId, list);
  }

  const currentMonth = getCurrentBusinessMonth();

  return {
    items: filteredRows.map((r) => {
      const empRevs = revByEmp.get(r.emp.id) ?? [];
      const currentApplicable = resolveSalaryRevisionForPeriod(
        empRevs,
        currentMonth,
      );
      const latestRev = empRevs[empRevs.length - 1] ?? null;

      return {
        publicId: r.emp.publicId,
        employeeCode: r.emp.employeeCode,
        fullName: r.emp.fullName,
        designation: r.emp.designation,
        department: r.emp.department,
        email: r.emp.email,
        phone: r.emp.phone,
        employmentStatus: r.emp.employmentStatus,
        joiningDate: r.emp.joiningDate,
        exitDate: r.emp.exitDate,
        linkedUser:
          r.userPublicId && r.userUsername && r.userDisplayName && r.userRole
            ? {
                publicId: r.userPublicId,
                username: r.userUsername,
                displayName: r.userDisplayName,
                role: r.userRole,
                isActive: Boolean(r.userIsActive),
              }
            : null,
        currentMonthlySalaryPaise:
          currentApplicable?.monthlySalaryPaise ??
          latestRev?.monthlySalaryPaise ??
          null,
        latestRevisionEffectiveFrom: latestRev?.effectiveFrom ?? null,
      };
    }),
    counts,
  };
}

export async function getEmployeeProfile(
  employeePublicId: string,
): Promise<EmployeeProfileDto | null> {
  await requireMemberAccess();
  if (
    !employeePublicId ||
    employeePublicId.length !== 26 ||
    !isDatabaseConfigured()
  ) {
    return null;
  }
  return loadEmployeeProfileUnchecked(employeePublicId);
}

export async function loadEmployeeProfileUnchecked(
  employeePublicId: string,
): Promise<EmployeeProfileDto | null> {
  const db = getDb();
  const empRows = await db
    .select({
      emp: employees,
      userPublicId: users.publicId,
      userUsername: users.username,
      userDisplayName: users.displayName,
      userRole: users.role,
      userIsActive: users.isActive,
    })
    .from(employees)
    .leftJoin(users, eq(employees.linkedUserId, users.id))
    .where(eq(employees.publicId, employeePublicId))
    .limit(1);

  const row = empRows[0];
  if (!row) return null;

  const [revRows, periodRows, payRows] = await Promise.all([
    db
      .select()
      .from(employeeSalaryRevisions)
      .where(eq(employeeSalaryRevisions.employeeId, row.emp.id))
      .orderBy(
        asc(employeeSalaryRevisions.effectiveFrom),
        asc(employeeSalaryRevisions.id),
      ),
    db
      .select()
      .from(salaryPeriods)
      .where(eq(salaryPeriods.employeeId, row.emp.id))
      .orderBy(desc(salaryPeriods.periodKey)),
    db
      .select({
        pay: salaryPayments,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
      })
      .from(salaryPayments)
      .innerJoin(
        financialAccounts,
        eq(salaryPayments.accountId, financialAccounts.id),
      )
      .where(eq(salaryPayments.employeeId, row.emp.id))
      .orderBy(desc(salaryPayments.paymentDate), desc(salaryPayments.id)),
  ]);

  const userIds = Array.from(
    new Set(
      [
        ...revRows.map((r) => r.recordedByUserId),
        ...payRows.flatMap((p) => [p.pay.recordedByUserId, p.pay.voidedByUserId]),
      ].filter((id): id is number => typeof id === "number"),
    ),
  );

  const [actorRows, attachmentCounts] = await Promise.all([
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
    getAttachmentCountsByTransactionIds(
      "SALARY_PAYMENT",
      payRows.map((p) => p.pay.id),
    ),
  ]);
  const actorMap = new Map<number, LedgerActorDto>(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  const currentMonth = getCurrentBusinessMonth();
  const applicableRev = resolveSalaryRevisionForPeriod(
    revRows.map((r) => ({
      id: r.id,
      monthlySalaryPaise: Number(r.monthlySalaryPaise),
      effectiveFrom: r.effectiveFrom,
    })),
    currentMonth,
  );

  const revisions: SalaryRevisionDto[] = revRows
    .map((r, idx) => ({
      publicId: r.publicId,
      monthlySalaryPaise: Number(r.monthlySalaryPaise),
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
      effectivePayrollPeriod: getEffectivePayrollPeriodForRevision(
        r.effectiveFrom,
        idx === 0,
      ),
      revisionReason: r.revisionReason,
      recordedBy: r.recordedByUserId
        ? (actorMap.get(r.recordedByUserId) ?? null)
        : null,
      createdAt: r.createdAt.toISOString(),
      isCurrent: applicableRev ? applicableRev.id === r.id : r.effectiveTo === null,
    }))
    .reverse();

  // Group active payments by salary_period_id
  const basePayoutsByPeriod = new Map<number, number[]>();
  const bonusPayoutsByPeriod = new Map<number, number[]>();
  let totalAdvances = 0n;
  let totalBonuses = 0n;

  for (const p of payRows) {
    if (p.pay.voidedAt !== null) continue;
    const amt = Number(p.pay.amountPaise);
    if (p.pay.paymentKind === "ADVANCE") {
      totalAdvances += BigInt(amt);
    } else if (p.pay.paymentKind === "BONUS") {
      totalBonuses += BigInt(amt);
      if (p.pay.salaryPeriodId !== null) {
        const arr = bonusPayoutsByPeriod.get(p.pay.salaryPeriodId) ?? [];
        arr.push(amt);
        bonusPayoutsByPeriod.set(p.pay.salaryPeriodId, arr);
      }
    } else if (p.pay.salaryPeriodId !== null) {
      const arr = basePayoutsByPeriod.get(p.pay.salaryPeriodId) ?? [];
      arr.push(amt);
      basePayoutsByPeriod.set(p.pay.salaryPeriodId, arr);
    }
  }

  let totalAccrued = 0n;
  let totalPaidBase = 0n;
  let totalRemaining = 0n;

  const periods: EmployeeSalaryPeriodRowDto[] = periodRows.map((p) => {
    const summary = calculateSalaryPeriodSummary({
      grossSalaryPaise: Number(p.grossSalaryPaise),
      deductionsPaise: Number(p.deductionsPaise),
      paidTowardBaseAmountsPaise: basePayoutsByPeriod.get(p.id) ?? [],
      bonusAmountsPaise: bonusPayoutsByPeriod.get(p.id) ?? [],
    });
    totalAccrued += BigInt(summary.netPayablePaise);
    totalPaidBase += BigInt(summary.paidTowardBasePaise);
    totalRemaining += BigInt(summary.remainingPayablePaise);

    return {
      publicId: p.publicId,
      periodCode: p.periodCode,
      periodKey: p.periodKey,
      baseRevisionSalaryPaise: Number(p.baseRevisionSalaryPaise),
      grossAdjustmentReason: p.grossAdjustmentReason,
      deductionReason: p.deductionReason,
      notes: p.notes,
      summary,
    };
  });

  const payments: EmployeeSalaryPaymentRowDto[] = payRows.map((p) => ({
    publicId: p.pay.publicId,
    paymentCode: p.pay.paymentCode,
    periodKey: p.pay.periodKey,
    paymentKind: p.pay.paymentKind,
    amountPaise: Number(p.pay.amountPaise),
    paymentDate: p.pay.paymentDate,
    paymentMethod: p.pay.paymentMethod,
    accountCode: p.accountCode,
    accountName: p.accountName,
    referenceNumber: p.pay.referenceNumber,
    notes: p.pay.notes,
    attachmentCount: attachmentCounts.get(p.pay.id) ?? 0,
    recordedBy: p.pay.recordedByUserId
      ? (actorMap.get(p.pay.recordedByUserId) ?? null)
      : null,
    createdAt: p.pay.createdAt.toISOString(),
    isVoided: p.pay.voidedAt !== null,
    voidedAt: p.pay.voidedAt ? p.pay.voidedAt.toISOString() : null,
    voidedBy: p.pay.voidedByUserId
      ? (actorMap.get(p.pay.voidedByUserId) ?? null)
      : null,
    voidReason: p.pay.voidReason,
  }));

  return {
    employee: {
      publicId: row.emp.publicId,
      employeeCode: row.emp.employeeCode,
      fullName: row.emp.fullName,
      designation: row.emp.designation,
      department: row.emp.department,
      email: row.emp.email,
      phone: row.emp.phone,
      whatsappNumber: row.emp.whatsappNumber,
      address: row.emp.address,
      employmentStatus: row.emp.employmentStatus,
      joiningDate: row.emp.joiningDate,
      exitDate: row.emp.exitDate,
      notes: row.emp.notes,
      linkedUser:
        row.userPublicId &&
        row.userUsername &&
        row.userDisplayName &&
        row.userRole
          ? {
              publicId: row.userPublicId,
              username: row.userUsername,
              displayName: row.userDisplayName,
              role: row.userRole,
              isActive: Boolean(row.userIsActive),
            }
          : null,
      createdAt: row.emp.createdAt.toISOString(),
    },
    currentMonthlySalaryPaise:
      applicableRev?.monthlySalaryPaise ??
      (revRows[revRows.length - 1]
        ? Number(revRows[revRows.length - 1]!.monthlySalaryPaise)
        : null),
    revisions,
    periods,
    payments,
    totals: {
      totalAccruedPaise: Number(totalAccrued),
      totalPaidTowardBasePaise: Number(totalPaidBase),
      totalRemainingPayablePaise: Number(totalRemaining),
      totalAdvancesPaidPaise: Number(totalAdvances),
      totalBonusesPaidPaise: Number(totalBonuses),
    },
  };
}
