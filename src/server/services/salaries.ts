import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  employees,
  employeeSalaryRevisions,
  salaryPayments,
  salaryPeriods,
} from "@/db/schema";
import {
  getCurrentBusinessDate,
  getEffectivePayrollPeriodForRevision,
  getMonthDateRange,
  parseSalaryPeriod,
} from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  createSalaryPaymentSchema,
  generateSalaryPeriodsSchema,
  updateSalaryPeriodSchema,
  voidSalaryPaymentSchema,
} from "@/lib/validators/employees";
import {
  AUDIT_ACTIONS,
  buildSafeEmployeeSalaryAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextSalaryPaymentCode,
  allocateNextSalaryPeriodCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";
import {
  getAffectedRows,
  getInsertId,
  postLedgerEntryTx,
  postReversalLedgerEntryTx,
  resolveActiveAccountForTransactionTx,
  type CompanyFinanceServiceOptions,
} from "@/server/services/company-ledger";

function zodFieldErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export interface RevisionCandidate {
  id: number;
  monthlySalaryPaise: number;
  effectiveFrom: string;
}

/**
 * Approved Decision 5 — Resolves the authoritative historical salary revision
 * applicable to `periodKey` (YYYY-MM) from an employee's ordered revision list
 * (`effectiveFrom ASC, id ASC`):
 * - First (joining) revision takes effect starting in its joining month.
 * - Subsequent revisions dated on day 01 take effect from that month.
 * - Subsequent mid-month revisions (day > 01) take effect from the following month.
 * - Zero automatic pro-rata calculation.
 */
export function resolveSalaryRevisionForPeriod<T extends RevisionCandidate>(
  orderedRevisions: readonly T[],
  periodKey: string,
): T | null {
  let matched: T | null = null;
  for (let i = 0; i < orderedRevisions.length; i++) {
    const rev = orderedRevisions[i]!;
    const effectivePeriod = getEffectivePayrollPeriodForRevision(
      rev.effectiveFrom,
      i === 0,
    );
    if (effectivePeriod <= periodKey) {
      matched = rev;
    }
  }
  return matched;
}

/**
 * Generates monthly salary accrual period(s) (`salary_periods`) for a single employee
 * or in batch for all eligible active employees for `periodKey` (`YYYY-MM`).
 *
 * Strictly accrual-only: creates ZERO rows in `company_ledger_entries`.
 * Idempotent: skips any employee who already has a period row for `periodKey`.
 */
export async function generateSalaryPeriodsService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    periodKey: string;
    createdCount: number;
    skippedExistingCount: number;
    skippedNoRevisionCount: number;
    createdPeriodPublicIds: string[];
  }>
> {
  const parsed = generateSalaryPeriodsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid payroll generation request.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const { year, month } = parseSalaryPeriod(data.periodKey);
  const { startDate: monthStart, endDate: monthEnd } = getMonthDateRange(
    data.periodKey,
  );

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const candidateEmployees = data.employeePublicId
        ? await tx
            .select()
            .from(employees)
            .where(eq(employees.publicId, data.employeePublicId))
            .for("update")
        : await tx
            .select()
            .from(employees)
            .where(inArray(employees.employmentStatus, ["ACTIVE", "ON_LEAVE"]))
            .orderBy(asc(employees.employeeCode))
            .for("update");

      if (data.employeePublicId && candidateEmployees.length === 0) {
        return { ok: false as const, error: "Employee not found." };
      }

      const eligibleEmployees = candidateEmployees.filter((emp) => {
        const joinedInTime = emp.joiningDate <= monthEnd;
        const notExitedBeforeMonth =
          emp.exitDate === null || emp.exitDate >= monthStart;
        return joinedInTime && notExitedBeforeMonth;
      });

      if (eligibleEmployees.length === 0) {
        return {
          ok: true as const,
          message: `No eligible employees found for ${data.periodKey}.`,
          data: {
            periodKey: data.periodKey,
            createdCount: 0,
            skippedExistingCount: 0,
            skippedNoRevisionCount: 0,
            createdPeriodPublicIds: [],
          },
        };
      }

      const empIds = eligibleEmployees.map((e) => e.id);
      const [existingPeriods, allRevisions] = await Promise.all([
        tx
          .select({ employeeId: salaryPeriods.employeeId })
          .from(salaryPeriods)
          .where(
            and(
              inArray(salaryPeriods.employeeId, empIds),
              eq(salaryPeriods.periodKey, data.periodKey),
            ),
          )
          .for("update"),
        tx
          .select()
          .from(employeeSalaryRevisions)
          .where(inArray(employeeSalaryRevisions.employeeId, empIds))
          .orderBy(
            asc(employeeSalaryRevisions.effectiveFrom),
            asc(employeeSalaryRevisions.id),
          ),
      ]);

      const existingSet = new Set(existingPeriods.map((p) => p.employeeId));
      const revisionsByEmp = new Map<
        number,
        Array<{ id: number; monthlySalaryPaise: number; effectiveFrom: string }>
      >();
      for (const rev of allRevisions) {
        const arr = revisionsByEmp.get(rev.employeeId) ?? [];
        arr.push({
          id: rev.id,
          monthlySalaryPaise: Number(rev.monthlySalaryPaise),
          effectiveFrom: rev.effectiveFrom,
        });
        revisionsByEmp.set(rev.employeeId, arr);
      }

      let createdCount = 0;
      let skippedExistingCount = 0;
      let skippedNoRevisionCount = 0;
      const createdPeriodPublicIds: string[] = [];

      for (const emp of eligibleEmployees) {
        if (existingSet.has(emp.id)) {
          skippedExistingCount += 1;
          continue;
        }

        const rev = resolveSalaryRevisionForPeriod(
          revisionsByEmp.get(emp.id) ?? [],
          data.periodKey,
        );
        if (!rev) {
          skippedNoRevisionCount += 1;
          continue;
        }

        const publicId = ulid();
        const periodCode = await allocateNextSalaryPeriodCode(tx);

        await tx.insert(salaryPeriods).values({
          publicId,
          periodCode,
          employeeId: emp.id,
          salaryYear: year,
          salaryMonth: month,
          periodKey: data.periodKey,
          salaryRevisionId: rev.id,
          baseRevisionSalaryPaise: rev.monthlySalaryPaise,
          grossSalaryPaise: rev.monthlySalaryPaise,
          grossAdjustmentReason: null,
          deductionsPaise: 0,
          deductionReason: null,
          netPayablePaise: rev.monthlySalaryPaise,
          notes: null,
          recordedByUserId: actor.id,
          updatedByUserId: actor.id,
        });

        await auditWriter(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            actorRole: actor.role,
            action: AUDIT_ACTIONS.SALARY_PERIOD_CREATED,
            entityType: "SALARY_PERIOD",
            entityId: publicId,
            metadata: buildSafeEmployeeSalaryAuditMetadata({
              employeeCode: emp.employeeCode,
              periodCode,
              periodKey: data.periodKey,
              baseRevisionSalaryPaise: rev.monthlySalaryPaise,
              grossSalaryPaise: rev.monthlySalaryPaise,
              deductionsPaise: 0,
              netPayablePaise: rev.monthlySalaryPaise,
            }),
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
          },
          tx,
        );

        createdCount += 1;
        createdPeriodPublicIds.push(publicId);
      }

      return {
        ok: true as const,
        message:
          createdCount > 0
            ? `Generated ${createdCount} payroll period(s) for ${data.periodKey}.`
            : `All eligible payroll periods for ${data.periodKey} are already generated (or awaiting salary revision setup).`,
        data: {
          periodKey: data.periodKey,
          createdCount,
          skippedExistingCount,
          skippedNoRevisionCount,
          createdPeriodPublicIds,
        },
      };
    }),
  );
}

/**
 * Authorized gross & deduction adjustments on a monthly `salary_periods` accrual row
 * (Decision 5). Preserves `baseRevisionSalaryPaise` and `employee_salary_revisions`
 * untouched, and prevents reducing `netPayablePaise` below already-disbursed base cash.
 */
export async function updateSalaryPeriodService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    periodCode: string;
    grossSalaryPaise: number;
    deductionsPaise: number;
    netPayablePaise: number;
  }>
> {
  const parsed = updateSalaryPeriodSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid salary period adjustment.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let grossSalaryPaise: number;
  let deductionsPaise: number;
  try {
    grossSalaryPaise = parseInrToPaise(data.grossSalaryInr, { allowZero: true });
    deductionsPaise = parseInrToPaise(data.deductionsInr, { allowZero: true });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid salary amount.";
    return { ok: false, error: msg };
  }

  if (deductionsPaise > grossSalaryPaise) {
    return {
      ok: false,
      error: "Deductions cannot exceed gross salary.",
      fieldErrors: { deductionsInr: "Deductions cannot exceed gross salary." },
    };
  }

  const netPayablePaise = grossSalaryPaise - deductionsPaise;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const periodRows = await tx
        .select({
          period: salaryPeriods,
          employeeCode: employees.employeeCode,
        })
        .from(salaryPeriods)
        .innerJoin(employees, eq(salaryPeriods.employeeId, employees.id))
        .where(eq(salaryPeriods.publicId, data.salaryPeriodPublicId))
        .for("update");

      const row = periodRows[0];
      if (!row) {
        return { ok: false as const, error: "Salary period record not found." };
      }
      const period = row.period;

      if (
        grossSalaryPaise !== Number(period.baseRevisionSalaryPaise) &&
        (!data.grossAdjustmentReason || data.grossAdjustmentReason.trim().length < 3)
      ) {
        return {
          ok: false as const,
          error:
            "Provide a reason when adjusting gross salary away from the revision rate.",
          fieldErrors: {
            grossAdjustmentReason:
              "Reason is required when overriding the revision gross salary.",
          } as Record<string, string>,
        };
      }

      if (
        deductionsPaise > 0 &&
        (!data.deductionReason || data.deductionReason.trim().length < 3)
      ) {
        return {
          ok: false as const,
          error: "Provide a deduction reason when deductions are greater than ₹0.00.",
          fieldErrors: {
            deductionReason: "Deduction reason is required.",
          } as Record<string, string>,
        };
      }

      const paidRows = await tx
        .select({
          amountPaise: salaryPayments.amountPaise,
        })
        .from(salaryPayments)
        .where(
          and(
            eq(salaryPayments.salaryPeriodId, period.id),
            isNull(salaryPayments.voidedAt),
            inArray(salaryPayments.paymentKind, [
              "REGULAR",
              "PARTIAL",
              "ADJUSTMENT",
            ]),
          ),
        )
        .for("update");

      let alreadyPaidPaiseBig = 0n;
      for (const r of paidRows) {
        alreadyPaidPaiseBig += BigInt(r.amountPaise);
      }
      const alreadyPaidPaise = Number(alreadyPaidPaiseBig);
      if (netPayablePaise < alreadyPaidPaise) {
        return {
          ok: false as const,
          error:
            "Net payable cannot be reduced below the cash salary already disbursed for this period. Void the excess payment first.",
        };
      }

      await tx
        .update(salaryPeriods)
        .set({
          grossSalaryPaise,
          grossAdjustmentReason:
            grossSalaryPaise === Number(period.baseRevisionSalaryPaise)
              ? null
              : data.grossAdjustmentReason,
          deductionsPaise,
          deductionReason: deductionsPaise === 0 ? null : data.deductionReason,
          netPayablePaise,
          notes: data.notes,
          updatedByUserId: actor.id,
        })
        .where(eq(salaryPeriods.id, period.id));

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.SALARY_PERIOD_UPDATED,
          entityType: "SALARY_PERIOD",
          entityId: period.publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode: row.employeeCode,
            periodCode: period.periodCode,
            periodKey: period.periodKey,
            baseRevisionSalaryPaise: Number(period.baseRevisionSalaryPaise),
            grossSalaryPaise,
            deductionsPaise,
            netPayablePaise,
            grossAdjustmentReason: data.grossAdjustmentReason,
            deductionReason: data.deductionReason,
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Updated ${period.periodCode} (${period.periodKey}).`,
        data: {
          publicId: period.publicId,
          periodCode: period.periodCode,
          grossSalaryPaise,
          deductionsPaise,
          netPayablePaise,
        },
      };
    }),
  );
}

/**
 * Records an actual salary cash disbursement (`salary_payments`) and posts
 * 1:1 to `company_ledger_entries` (`sourceType = SALARY_PAYMENT`) atomically.
 *
 * Enforces row-locked duplicate-salary prevention on `salary_periods` while
 * cleanly supporting PARTIAL installments, ADVANCE payouts, BONUS payouts, and
 * ADJUSTMENT payouts without double-counting into `company_expenses`.
 */
export async function createSalaryPaymentService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    ledgerEntryCode: string;
    amountPaise: number;
  }>
> {
  const parsed = createSalaryPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid salary payment details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const { year, month } = parseSalaryPeriod(data.periodKey);

  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: false });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid salary payment amount.";
    return { ok: false, error: msg, fieldErrors: { amountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.publicId, data.employeePublicId))
        .for("update");

      const employee = empRows[0];
      if (!employee) {
        return { ok: false as const, error: "Employee not found." };
      }

      let salaryPeriodId: number | null = null;
      let periodCode: string | null = null;

      if (data.salaryPeriodPublicId) {
        // Strict IDOR check: period MUST belong to the locked employee
        const periodRows = await tx
          .select()
          .from(salaryPeriods)
          .where(
            and(
              eq(salaryPeriods.publicId, data.salaryPeriodPublicId),
              eq(salaryPeriods.employeeId, employee.id),
            ),
          )
          .for("update");

        const period = periodRows[0];
        if (!period) {
          return {
            ok: false as const,
            error: "Salary period not found for this employee.",
          };
        }
        if (period.periodKey !== data.periodKey) {
          return {
            ok: false as const,
            error: `Selected salary period (${period.periodKey}) does not match requested month (${data.periodKey}).`,
          };
        }

        salaryPeriodId = period.id;
        periodCode = period.periodCode;

        // Enforce duplicate & overpayment prevention for base salary payouts.
        // Use FOR UPDATE current-read so TiDB Snapshot Isolation always sees
        // payouts committed by earlier transactions serialized on `period`.
        if (
          data.paymentKind === "REGULAR" ||
          data.paymentKind === "PARTIAL" ||
          data.paymentKind === "ADJUSTMENT"
        ) {
          const paidRows = await tx
            .select({
              amountPaise: salaryPayments.amountPaise,
            })
            .from(salaryPayments)
            .where(
              and(
                eq(salaryPayments.salaryPeriodId, period.id),
                isNull(salaryPayments.voidedAt),
                inArray(salaryPayments.paymentKind, [
                  "REGULAR",
                  "PARTIAL",
                  "ADJUSTMENT",
                ]),
              ),
            )
            .for("update");

          let alreadyPaid = 0n;
          for (const r of paidRows) {
            alreadyPaid += BigInt(r.amountPaise);
          }
          const netPayable = BigInt(period.netPayablePaise);
          const remaining = netPayable > alreadyPaid ? netPayable - alreadyPaid : 0n;

          if (remaining === 0n) {
            return {
              ok: false as const,
              error: `Salary for ${employee.fullName} (${period.periodKey}) is already fully paid. Duplicate salary payments are blocked.`,
            };
          }

          if (data.paymentKind === "REGULAR" && alreadyPaid > 0n) {
            return {
              ok: false as const,
              error: `A salary payment has already been recorded for ${employee.fullName} (${period.periodKey}). Use Partial Payment or Adjustment for the remaining balance.`,
            };
          }

          if (BigInt(amountPaise) > remaining) {
            return {
              ok: false as const,
              error: `Payment exceeds remaining salary payable for ${employee.fullName} (${period.periodKey}).`,
              fieldErrors: {
                amountInr:
                  "Amount exceeds remaining salary payable for this period.",
              },
            };
          }
        }
      }

      const accountRes = await resolveActiveAccountForTransactionTx(tx, {
        accountPublicId: data.accountPublicId,
        paymentMethod: data.paymentMethod,
        actorUserId: actor.id,
      });
      if (!accountRes.ok) {
        return { ok: false as const, error: accountRes.error };
      }
      const account = accountRes.account;

      const paymentCode = await allocateNextSalaryPaymentCode(tx);
      const insertRes = await tx.insert(salaryPayments).values({
        publicId,
        paymentCode,
        employeeId: employee.id,
        salaryPeriodId,
        salaryYear: year,
        salaryMonth: month,
        periodKey: data.periodKey,
        paymentKind: data.paymentKind,
        amountPaise,
        paymentDate: data.paymentDate,
        paymentMethod: data.paymentMethod,
        accountId: account.id,
        referenceNumber: data.referenceNumber,
        notes: data.notes,
        recordedByUserId: actor.id,
      });
      const paymentId = getInsertId(insertRes);

      const ledgerEntry = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.paymentDate,
        direction: "OUTFLOW",
        amountPaise,
        sourceType: "SALARY_PAYMENT",
        sourceId: paymentId,
        sourcePublicId: publicId,
        sourceCode: paymentCode,
        entryRole: "PRIMARY",
        category: `Salary (${data.paymentKind})`,
        description: `Salary ${data.paymentKind.toLowerCase()} · ${employee.fullName} (${employee.employeeCode}) · ${data.periodKey}`,
        counterpartyName: employee.fullName,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.SALARY_PAYMENT_CREATED,
          entityType: "SALARY_PAYMENT",
          entityId: publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode: employee.employeeCode,
            periodCode,
            periodKey: data.periodKey,
            paymentCode,
            paymentKind: data.paymentKind,
            amountPaise,
            paymentDate: data.paymentDate,
            paymentMethod: data.paymentMethod,
            accountCode: account.accountCode,
            ledgerEntryCode: ledgerEntry.entryCode,
            hasReference: Boolean(data.referenceNumber),
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Salary payout ${paymentCode} recorded.`,
        data: {
          publicId,
          paymentCode,
          ledgerEntryCode: ledgerEntry.entryCode,
          amountPaise,
        },
      };
    });
  });
}

/**
 * Transactionally voids an erroneous salary payment and posts a compensating
 * INFLOW reversal on the IST void date (Decision 3), restoring remaining payable.
 */
export async function voidSalaryPaymentService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    employeePublicId: string;
  }>
> {
  const parsed = voidSalaryPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid void request.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;
  const now = options?.now ?? new Date();
  const reversalDate = getCurrentBusinessDate(now);

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const empRows = await tx
        .select({
          id: employees.id,
          publicId: employees.publicId,
          employeeCode: employees.employeeCode,
        })
        .from(employees)
        .where(eq(employees.publicId, data.employeePublicId))
        .for("update");

      const employee = empRows[0];
      if (!employee) {
        return { ok: false as const, error: "Employee not found." };
      }

      // Cross-employee IDOR protection: strictly scope lookup to locked employee.id
      const payRows = await tx
        .select()
        .from(salaryPayments)
        .where(
          and(
            eq(salaryPayments.publicId, data.paymentPublicId),
            eq(salaryPayments.employeeId, employee.id),
          ),
        )
        .for("update");

      const payment = payRows[0];
      if (!payment) {
        return {
          ok: false as const,
          error: "Salary payment record not found for this employee.",
        };
      }
      if (payment.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Salary payment ${payment.paymentCode} has already been voided.`,
        };
      }

      const updateRes = await tx
        .update(salaryPayments)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(salaryPayments.id, payment.id),
            eq(salaryPayments.employeeId, employee.id),
            isNull(salaryPayments.voidedAt),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Salary payment ${payment.paymentCode} has already been voided.`,
        };
      }

      const reversal = await postReversalLedgerEntryTx(tx, {
        sourceType: "SALARY_PAYMENT",
        sourceId: payment.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.SALARY_PAYMENT_VOIDED,
          entityType: "SALARY_PAYMENT",
          entityId: payment.publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode: employee.employeeCode,
            periodKey: payment.periodKey,
            paymentCode: payment.paymentCode,
            paymentKind: payment.paymentKind,
            amountPaise: Number(payment.amountPaise),
            paymentDate: payment.paymentDate,
            ledgerEntryCode: reversal?.entryCode,
            reversalDate,
            voidReason: data.voidReason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Salary payment ${payment.paymentCode} voided and reversed.`,
        data: {
          publicId: payment.publicId,
          paymentCode: payment.paymentCode,
          employeePublicId: employee.publicId,
        },
      };
    }),
  );
}
