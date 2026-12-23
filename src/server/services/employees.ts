import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  employees,
  employeeSalaryRevisions,
  users,
} from "@/db/schema";
import {
  addCalendarDays,
  getEffectivePayrollPeriodForRevision,
} from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  createEmployeeSchema,
  createSalaryRevisionSchema,
  updateEmployeeSchema,
} from "@/lib/validators/employees";
import {
  AUDIT_ACTIONS,
  buildSafeEmployeeSalaryAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextEmployeeCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";
import {
  getInsertId,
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

/**
 * Creates a staff record in `employees` (independent of login accounts, with
 * optional 1:1 link to an existing `users` record) and optionally appends the
 * initial immutable `employee_salary_revisions` entry in the same transaction.
 */
export async function createEmployeeService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    employeeCode: string;
    initialRevisionPublicId: string | null;
  }>
> {
  const parsed = createEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid employee details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let initialSalaryPaise: number | null = null;
  if (data.initialMonthlySalaryInr !== null) {
    try {
      initialSalaryPaise = parseInrToPaise(data.initialMonthlySalaryInr, {
        allowZero: true,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Invalid monthly salary.";
      return {
        ok: false,
        error: msg,
        fieldErrors: { initialMonthlySalaryInr: msg },
      };
    }
  }

  const effectiveFrom = data.initialSalaryEffectiveFrom ?? data.joiningDate;
  if (initialSalaryPaise !== null && effectiveFrom < data.joiningDate) {
    return {
      ok: false,
      error: "Initial salary effective date cannot be earlier than joining date.",
      fieldErrors: {
        initialSalaryEffectiveFrom:
          "Effective date cannot be earlier than joining date.",
      },
    };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    const initialRevisionPublicId = initialSalaryPaise !== null ? ulid() : null;

    return db.transaction(async (tx) => {
      let linkedUserId: number | null = null;
      let linkedUsername: string | null = null;

      if (data.linkedUserPublicId) {
        const userRows = await tx
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(eq(users.publicId, data.linkedUserPublicId))
          .limit(1);

        const targetUser = userRows[0];
        if (!targetUser) {
          return {
            ok: false as const,
            error: "Selected login user account not found.",
            fieldErrors: { linkedUserPublicId: "User account not found." },
          };
        }

        const existingLink = await tx
          .select({ employeeCode: employees.employeeCode })
          .from(employees)
          .where(eq(employees.linkedUserId, targetUser.id))
          .limit(1);

        if (existingLink[0]) {
          return {
            ok: false as const,
            error: `User @${targetUser.username} is already linked to employee ${existingLink[0].employeeCode}.`,
            fieldErrors: {
              linkedUserPublicId: `Already linked to ${existingLink[0].employeeCode}.`,
            },
          };
        }

        linkedUserId = targetUser.id;
        linkedUsername = targetUser.username;
      }

      const employeeCode = await allocateNextEmployeeCode(tx);
      const insertRes = await tx.insert(employees).values({
        publicId,
        employeeCode,
        linkedUserId,
        fullName: data.fullName,
        designation: data.designation,
        department: data.department,
        email: data.email,
        phone: data.phone,
        whatsappNumber: data.whatsappNumber,
        address: data.address,
        employmentStatus: data.employmentStatus,
        joiningDate: data.joiningDate,
        exitDate: data.exitDate,
        notes: data.notes,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
      });
      const employeeId = getInsertId(insertRes);

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.EMPLOYEE_CREATED,
          entityType: "EMPLOYEE",
          entityId: publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode,
            employeeStatus: data.employmentStatus,
            hasLinkedUser: linkedUserId !== null,
            linkedUsername,
            designation: data.designation,
            department: data.department,
            joiningDate: data.joiningDate,
            exitDate: data.exitDate,
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      if (initialSalaryPaise !== null && initialRevisionPublicId) {
        const revisionReason =
          data.initialSalaryReason || "Initial joining salary";
        await tx.insert(employeeSalaryRevisions).values({
          publicId: initialRevisionPublicId,
          employeeId,
          monthlySalaryPaise: initialSalaryPaise,
          effectiveFrom,
          effectiveTo: null,
          revisionReason,
          recordedByUserId: actor.id,
        });

        await auditWriter(
          {
            actorUserId: actor.id,
            actorUsername: actor.username,
            actorRole: actor.role,
            action: AUDIT_ACTIONS.SALARY_REVISION_CREATED,
            entityType: "SALARY_REVISION",
            entityId: initialRevisionPublicId,
            metadata: buildSafeEmployeeSalaryAuditMetadata({
              employeeCode,
              monthlySalaryPaise: initialSalaryPaise,
              effectiveFrom,
              effectivePayrollPeriod: getEffectivePayrollPeriodForRevision(
                effectiveFrom,
                true,
              ),
              revisionReason,
            }),
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
          },
          tx,
        );
      }

      return {
        ok: true as const,
        message: `Employee ${employeeCode} (${data.fullName}) created.`,
        data: { publicId, employeeCode, initialRevisionPublicId },
      };
    });
  });
}

/**
 * Updates employee profile, contact details, optional login linkage, or employment status.
 * Never mutates salary revisions or payment history.
 */
export async function updateEmployeeService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; employeeCode: string }>> {
  const parsed = updateEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid employee update.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.publicId, data.employeePublicId))
        .for("update");

      const employee = existingRows[0];
      if (!employee) {
        return { ok: false as const, error: "Employee not found." };
      }

      let linkedUserId: number | null = null;
      let linkedUsername: string | null = null;

      if (data.linkedUserPublicId) {
        const userRows = await tx
          .select({ id: users.id, username: users.username })
          .from(users)
          .where(eq(users.publicId, data.linkedUserPublicId))
          .limit(1);

        const targetUser = userRows[0];
        if (!targetUser) {
          return {
            ok: false as const,
            error: "Selected login user account not found.",
            fieldErrors: { linkedUserPublicId: "User account not found." },
          };
        }

        const otherLink = await tx
          .select({ employeeCode: employees.employeeCode })
          .from(employees)
          .where(
            and(
              eq(employees.linkedUserId, targetUser.id),
              ne(employees.id, employee.id),
            ),
          )
          .limit(1);

        if (otherLink[0]) {
          return {
            ok: false as const,
            error: `User @${targetUser.username} is already linked to employee ${otherLink[0].employeeCode}.`,
            fieldErrors: {
              linkedUserPublicId: `Already linked to ${otherLink[0].employeeCode}.`,
            },
          };
        }

        linkedUserId = targetUser.id;
        linkedUsername = targetUser.username;
      }

      await tx
        .update(employees)
        .set({
          linkedUserId,
          fullName: data.fullName,
          designation: data.designation,
          department: data.department,
          email: data.email,
          phone: data.phone,
          whatsappNumber: data.whatsappNumber,
          address: data.address,
          employmentStatus: data.employmentStatus,
          joiningDate: data.joiningDate,
          exitDate: data.exitDate,
          notes: data.notes,
          updatedByUserId: actor.id,
        })
        .where(eq(employees.id, employee.id));

      const statusChanged =
        employee.employmentStatus !== data.employmentStatus;

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: statusChanged
            ? AUDIT_ACTIONS.EMPLOYEE_STATUS_CHANGED
            : AUDIT_ACTIONS.EMPLOYEE_UPDATED,
          entityType: "EMPLOYEE",
          entityId: employee.publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode: employee.employeeCode,
            previousStatus: employee.employmentStatus,
            newStatus: data.employmentStatus,
            hasLinkedUser: linkedUserId !== null,
            linkedUsername,
            designation: data.designation,
            department: data.department,
            joiningDate: data.joiningDate,
            exitDate: data.exitDate,
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Employee ${employee.employeeCode} updated.`,
        data: {
          publicId: employee.publicId,
          employeeCode: employee.employeeCode,
        },
      };
    }),
  );
}

/**
 * Appends a new immutable effective-dated salary revision to `employee_salary_revisions`.
 * Automatically closes the previous open revision (`effective_to = effective_from - 1 day`)
 * while strictly preserving all historical salary values without overwriting.
 *
 * Approved Decision 5:
 * - Salary revisions take effect from the 1st of a month.
 * - Mid-month revision dates take effect from the following month (no pro-rata).
 */
export async function createSalaryRevisionService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    employeePublicId: string;
    monthlySalaryPaise: number;
    effectiveFrom: string;
    effectivePayrollPeriod: string;
  }>
> {
  const parsed = createSalaryRevisionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid salary revision.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let monthlySalaryPaise: number;
  try {
    monthlySalaryPaise = parseInrToPaise(data.monthlySalaryInr, {
      allowZero: true,
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid monthly salary.";
    return { ok: false, error: msg, fieldErrors: { monthlySalaryInr: msg } };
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

      if (data.effectiveFrom < employee.joiningDate) {
        return {
          ok: false as const,
          error: `Salary effective date (${data.effectiveFrom}) cannot be earlier than employee joining date (${employee.joiningDate}).`,
          fieldErrors: {
            effectiveFrom: "Cannot be earlier than joining date.",
          },
        };
      }

      const existingRevisions = await tx
        .select()
        .from(employeeSalaryRevisions)
        .where(eq(employeeSalaryRevisions.employeeId, employee.id))
        .orderBy(
          asc(employeeSalaryRevisions.effectiveFrom),
          asc(employeeSalaryRevisions.id),
        )
        .for("update");

      const latest = existingRevisions[existingRevisions.length - 1];
      let closedPreviousEffectiveTo: string | null = null;
      let previousMonthlySalaryPaise: number | undefined;

      if (latest) {
        if (data.effectiveFrom <= latest.effectiveFrom) {
          return {
            ok: false as const,
            error: `New revision effective date (${data.effectiveFrom}) must be strictly after the latest revision date (${latest.effectiveFrom}). Historical revisions cannot be overwritten.`,
            fieldErrors: {
              effectiveFrom: `Must be after ${latest.effectiveFrom}.`,
            },
          };
        }

        previousMonthlySalaryPaise = Number(latest.monthlySalaryPaise);
        closedPreviousEffectiveTo = addCalendarDays(data.effectiveFrom, -1);

        if (latest.effectiveTo === null) {
          await tx
            .update(employeeSalaryRevisions)
            .set({ effectiveTo: closedPreviousEffectiveTo })
            .where(
              and(
                eq(employeeSalaryRevisions.id, latest.id),
                isNull(employeeSalaryRevisions.effectiveTo),
              ),
            );
        }
      }

      const isInitial = existingRevisions.length === 0;
      const effectivePayrollPeriod = getEffectivePayrollPeriodForRevision(
        data.effectiveFrom,
        isInitial,
      );

      await tx.insert(employeeSalaryRevisions).values({
        publicId,
        employeeId: employee.id,
        monthlySalaryPaise,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: null,
        revisionReason: data.revisionReason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.SALARY_REVISION_CREATED,
          entityType: "SALARY_REVISION",
          entityId: publicId,
          metadata: buildSafeEmployeeSalaryAuditMetadata({
            employeeCode: employee.employeeCode,
            monthlySalaryPaise,
            previousMonthlySalaryPaise,
            effectiveFrom: data.effectiveFrom,
            effectivePayrollPeriod,
            closedPreviousEffectiveTo,
            revisionReason: data.revisionReason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Salary revision recorded (effective from ${effectivePayrollPeriod} payroll).`,
        data: {
          publicId,
          employeePublicId: employee.publicId,
          monthlySalaryPaise,
          effectiveFrom: data.effectiveFrom,
          effectivePayrollPeriod,
        },
      };
    });
  });
}
