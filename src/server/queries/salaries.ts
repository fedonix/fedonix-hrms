import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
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
} from "@/db/schema";
import {
  getCurrentBusinessMonth,
  getMonthDateRange,
  isValidSalaryPeriod,
} from "@/lib/dates";
import { isDatabaseConfigured } from "@/lib/env";
import {
  calculateSalaryPeriodSummary,
  type SalaryPeriodSummary,
} from "@/lib/money";
import { requireMemberAccess } from "@/server/auth/guards";
import { getAttachmentCountsByTransactionIds } from "@/server/queries/attachments";
import type { LedgerActorDto } from "@/server/queries/finance";
import { resolveSalaryRevisionForPeriod } from "@/server/services/salaries";

export interface MonthlyPayrollRowDto {
  periodPublicId: string;
  periodCode: string;
  periodKey: string;
  employeePublicId: string;
  employeeCode: string;
  employeeName: string;
  designation: string;
  employmentStatus: EmployeeStatus;
  baseRevisionSalaryPaise: number;
  grossAdjustmentReason: string | null;
  deductionReason: string | null;
  notes: string | null;
  summary: SalaryPeriodSummary;
}

export interface MonthlySalaryPaymentDto {
  publicId: string;
  paymentCode: string;
  employeePublicId: string;
  employeeCode: string;
  employeeName: string;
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

export interface UnaccruedEmployeeOptionDto {
  publicId: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  applicableMonthlySalaryPaise: number | null;
}

export interface MonthlySalaryWorkspaceDto {
  periodKey: string;
  payrollRows: MonthlyPayrollRowDto[];
  payments: MonthlySalaryPaymentDto[];
  unaccruedEligibleEmployees: UnaccruedEmployeeOptionDto[];
  allEmployees: Array<{
    publicId: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    employmentStatus: EmployeeStatus;
  }>;
  totals: {
    totalGrossPaise: number;
    totalDeductionsPaise: number;
    totalNetPayablePaise: number;
    totalPaidTowardBasePaise: number;
    totalRemainingPayablePaise: number;
    totalBonusesForPeriodPaise: number;
    totalAdvancesForPeriodPaise: number;
    cashOutflowInMonthPaise: number;
    unpaidCount: number;
    partiallyPaidCount: number;
    paidCount: number;
  };
}

export async function getMonthlySalaryWorkspace(
  rawPeriodKey?: string,
): Promise<MonthlySalaryWorkspaceDto> {
  await requireMemberAccess();
  const periodKey =
    rawPeriodKey && isValidSalaryPeriod(rawPeriodKey)
      ? rawPeriodKey
      : getCurrentBusinessMonth();

  if (!isDatabaseConfigured()) {
    return {
      periodKey,
      payrollRows: [],
      payments: [],
      unaccruedEligibleEmployees: [],
      allEmployees: [],
      totals: {
        totalGrossPaise: 0,
        totalDeductionsPaise: 0,
        totalNetPayablePaise: 0,
        totalPaidTowardBasePaise: 0,
        totalRemainingPayablePaise: 0,
        totalBonusesForPeriodPaise: 0,
        totalAdvancesForPeriodPaise: 0,
        cashOutflowInMonthPaise: 0,
        unpaidCount: 0,
        partiallyPaidCount: 0,
        paidCount: 0,
      },
    };
  }

  return loadMonthlySalaryWorkspaceUnchecked(periodKey);
}

export async function loadMonthlySalaryWorkspaceUnchecked(
  periodKey: string,
): Promise<MonthlySalaryWorkspaceDto> {
  const db = getDb();
  const { startDate: monthStart, endDate: monthEnd } =
    getMonthDateRange(periodKey);

  const [
    periodRows,
    periodPaymentRows,
    monthCashRow,
    allEmployeeRows,
    allRevisions,
  ] = await Promise.all([
    db
      .select({
        period: salaryPeriods,
        empPublicId: employees.publicId,
        empCode: employees.employeeCode,
        empName: employees.fullName,
        designation: employees.designation,
        employmentStatus: employees.employmentStatus,
      })
      .from(salaryPeriods)
      .innerJoin(employees, eq(salaryPeriods.employeeId, employees.id))
      .where(eq(salaryPeriods.periodKey, periodKey))
      .orderBy(asc(employees.employeeCode)),
    db
      .select({
        pay: salaryPayments,
        empPublicId: employees.publicId,
        empCode: employees.employeeCode,
        empName: employees.fullName,
        accountCode: financialAccounts.accountCode,
        accountName: financialAccounts.name,
      })
      .from(salaryPayments)
      .innerJoin(employees, eq(salaryPayments.employeeId, employees.id))
      .innerJoin(
        financialAccounts,
        eq(salaryPayments.accountId, financialAccounts.id),
      )
      .where(eq(salaryPayments.periodKey, periodKey))
      .orderBy(desc(salaryPayments.paymentDate), desc(salaryPayments.id)),
    db
      .select({
        cashTotal: sql<string>`COALESCE(SUM(${salaryPayments.amountPaise}), 0)`,
      })
      .from(salaryPayments)
      .where(
        and(
          isNull(salaryPayments.voidedAt),
          gte(salaryPayments.paymentDate, monthStart),
          lte(salaryPayments.paymentDate, monthEnd),
        ),
      ),
    db.select().from(employees).orderBy(asc(employees.employeeCode)),
    db
      .select()
      .from(employeeSalaryRevisions)
      .orderBy(
        asc(employeeSalaryRevisions.effectiveFrom),
        asc(employeeSalaryRevisions.id),
      ),
  ]);

  const userIds = Array.from(
    new Set(
      periodPaymentRows
        .flatMap((p) => [p.pay.recordedByUserId, p.pay.voidedByUserId])
        .filter((id): id is number => typeof id === "number"),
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
      periodPaymentRows.map((p) => p.pay.id),
    ),
  ]);
  const actorMap = new Map<number, LedgerActorDto>(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  const basePayoutsByPeriod = new Map<number, number[]>();
  const bonusPayoutsByPeriod = new Map<number, number[]>();
  let totalAdvances = 0n;
  let totalBonuses = 0n;

  for (const row of periodPaymentRows) {
    if (row.pay.voidedAt !== null) continue;
    const amt = Number(row.pay.amountPaise);
    if (row.pay.paymentKind === "ADVANCE") {
      totalAdvances += BigInt(amt);
    } else if (row.pay.paymentKind === "BONUS") {
      totalBonuses += BigInt(amt);
      if (row.pay.salaryPeriodId !== null) {
        const arr = bonusPayoutsByPeriod.get(row.pay.salaryPeriodId) ?? [];
        arr.push(amt);
        bonusPayoutsByPeriod.set(row.pay.salaryPeriodId, arr);
      }
    } else if (row.pay.salaryPeriodId !== null) {
      const arr = basePayoutsByPeriod.get(row.pay.salaryPeriodId) ?? [];
      arr.push(amt);
      basePayoutsByPeriod.set(row.pay.salaryPeriodId, arr);
    }
  }

  let totalGross = 0n;
  let totalDeductions = 0n;
  let totalNetPayable = 0n;
  let totalPaidBase = 0n;
  let totalRemaining = 0n;
  let unpaidCount = 0;
  let partiallyPaidCount = 0;
  let paidCount = 0;

  const accruedEmpIds = new Set<number>();

  const payrollRows: MonthlyPayrollRowDto[] = periodRows.map((r) => {
    accruedEmpIds.add(r.period.employeeId);
    const summary = calculateSalaryPeriodSummary({
      grossSalaryPaise: Number(r.period.grossSalaryPaise),
      deductionsPaise: Number(r.period.deductionsPaise),
      paidTowardBaseAmountsPaise: basePayoutsByPeriod.get(r.period.id) ?? [],
      bonusAmountsPaise: bonusPayoutsByPeriod.get(r.period.id) ?? [],
    });

    totalGross += BigInt(summary.grossSalaryPaise);
    totalDeductions += BigInt(summary.deductionsPaise);
    totalNetPayable += BigInt(summary.netPayablePaise);
    totalPaidBase += BigInt(summary.paidTowardBasePaise);
    totalRemaining += BigInt(summary.remainingPayablePaise);

    if (summary.status === "UNPAID") unpaidCount += 1;
    else if (summary.status === "PARTIALLY_PAID") partiallyPaidCount += 1;
    else paidCount += 1;

    return {
      periodPublicId: r.period.publicId,
      periodCode: r.period.periodCode,
      periodKey: r.period.periodKey,
      employeePublicId: r.empPublicId,
      employeeCode: r.empCode,
      employeeName: r.empName,
      designation: r.designation,
      employmentStatus: r.employmentStatus,
      baseRevisionSalaryPaise: Number(r.period.baseRevisionSalaryPaise),
      grossAdjustmentReason: r.period.grossAdjustmentReason,
      deductionReason: r.period.deductionReason,
      notes: r.period.notes,
      summary,
    };
  });

  const revByEmp = new Map<
    number,
    Array<{ id: number; monthlySalaryPaise: number; effectiveFrom: string }>
  >();
  for (const rev of allRevisions) {
    const arr = revByEmp.get(rev.employeeId) ?? [];
    arr.push({
      id: rev.id,
      monthlySalaryPaise: Number(rev.monthlySalaryPaise),
      effectiveFrom: rev.effectiveFrom,
    });
    revByEmp.set(rev.employeeId, arr);
  }

  const unaccruedEligibleEmployees: UnaccruedEmployeeOptionDto[] =
    allEmployeeRows
      .filter((emp) => {
        if (accruedEmpIds.has(emp.id)) return false;
        if (
          emp.employmentStatus !== "ACTIVE" &&
          emp.employmentStatus !== "ON_LEAVE"
        ) {
          return false;
        }
        return (
          emp.joiningDate <= monthEnd &&
          (emp.exitDate === null || emp.exitDate >= monthStart)
        );
      })
      .map((emp) => {
        const rev = resolveSalaryRevisionForPeriod(
          revByEmp.get(emp.id) ?? [],
          periodKey,
        );
        return {
          publicId: emp.publicId,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          designation: emp.designation,
          applicableMonthlySalaryPaise: rev?.monthlySalaryPaise ?? null,
        };
      });

  const payments: MonthlySalaryPaymentDto[] = periodPaymentRows.map((p) => ({
    publicId: p.pay.publicId,
    paymentCode: p.pay.paymentCode,
    employeePublicId: p.empPublicId,
    employeeCode: p.empCode,
    employeeName: p.empName,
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
    periodKey,
    payrollRows,
    payments,
    unaccruedEligibleEmployees,
    allEmployees: allEmployeeRows.map((e) => ({
      publicId: e.publicId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      designation: e.designation,
      employmentStatus: e.employmentStatus,
    })),
    totals: {
      totalGrossPaise: Number(totalGross),
      totalDeductionsPaise: Number(totalDeductions),
      totalNetPayablePaise: Number(totalNetPayable),
      totalPaidTowardBasePaise: Number(totalPaidBase),
      totalRemainingPayablePaise: Number(totalRemaining),
      totalBonusesForPeriodPaise: Number(totalBonuses),
      totalAdvancesForPeriodPaise: Number(totalAdvances),
      cashOutflowInMonthPaise: Number(BigInt(monthCashRow[0]?.cashTotal ?? "0")),
      unpaidCount,
      partiallyPaidCount,
      paidCount,
    },
  };
}
