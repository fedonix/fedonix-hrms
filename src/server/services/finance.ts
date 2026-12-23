import { and, eq, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { projectExpenses, projectPayments, projects } from "@/db/schema";
import { parseInrToPaise } from "@/lib/money";
import {
  createProjectExpenseSchema,
  createProjectPaymentSchema,
  updateProjectContractSchema,
  voidProjectExpenseSchema,
  voidProjectPaymentSchema,
} from "@/lib/validators/finance";
import {
  AUDIT_ACTIONS,
  buildSafeFinanceAuditMetadata,
  writeAuditLog,
  type AuditDbExecutor,
  type AuditLogInput,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { isValidCloudinaryAssetReference } from "@/server/cloudinary";
import {
  allocateNextPaymentCode,
  allocateNextProjectExpenseCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

export interface FinanceServiceOptions {
  now?: Date;
  auditWriterOverride?: (
    input: AuditLogInput,
    tx: AuditDbExecutor,
  ) => Promise<string>;
}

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

function getAffectedRows(result: unknown): number {
  if (Array.isArray(result) && result[0] && typeof result[0] === "object") {
    return Number((result[0] as { affectedRows?: number }).affectedRows ?? 0);
  }
  if (result && typeof result === "object") {
    return Number((result as { affectedRows?: number }).affectedRows ?? 0);
  }
  return 0;
}

function validateOptionalReceiptReference(
  receiptUrl: string | null | undefined,
  receiptPublicId: string | null | undefined,
): string | null {
  if (!receiptUrl && !receiptPublicId) return null;
  if (!receiptUrl || !receiptPublicId) {
    return "Both receipt URL and receipt public ID must be provided together.";
  }
  if (!isValidCloudinaryAssetReference(receiptUrl, receiptPublicId, "receipt")) {
    return "Receipt reference does not match the configured Cloudinary receipts folder.";
  }
  return null;
}

/**
 * Updates the agreed contract amount (`projects.contract_amount_paise`) inside a
 * row-locked transaction with mandatory atomic audit logging.
 */
export async function updateProjectContractAmountService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    projectPublicId: string;
    projectCode: string;
    previousContractAmountPaise: number;
    newContractAmountPaise: number;
  }>
> {
  const parsed = updateProjectContractSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid contract amount.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  let newContractAmountPaise: number;
  try {
    newContractAmountPaise = parseInrToPaise(parsed.data.contractAmountInr, {
      allowZero: true,
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid contract amount.";
    return {
      ok: false,
      error: msg,
      fieldErrors: { contractAmountInr: msg },
    };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  const outcome = await runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          isArchived: projects.isArchived,
          contractAmountPaise: projects.contractAmountPaise,
        })
        .from(projects)
        .where(eq(projects.publicId, parsed.data.projectPublicId))
        .for("update");

      const project = lockedProjects[0];
      if (!project) {
        return {
          ok: false as const,
          error: "Project not found.",
        };
      }

      if (project.isArchived) {
        return {
          ok: false as const,
          error:
            "Archived projects are read-only. Restore the project before updating its contract amount.",
        };
      }

      const previousContractAmountPaise = Number(project.contractAmountPaise);
      if (previousContractAmountPaise === newContractAmountPaise) {
        return {
          ok: true as const,
          message: "Contract amount unchanged.",
          data: {
            projectPublicId: project.publicId,
            projectCode: project.projectCode,
            previousContractAmountPaise,
            newContractAmountPaise,
          },
        };
      }

      await tx
        .update(projects)
        .set({
          contractAmountPaise: newContractAmountPaise,
          updatedByUserId: actor.id,
        })
        .where(eq(projects.id, project.id));

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_CONTRACT_UPDATED,
          entityType: "PROJECT",
          entityId: project.publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            previousContractAmountPaise,
            newContractAmountPaise,
            deltaPaise: newContractAmountPaise - previousContractAmountPaise,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: "Project contract amount updated.",
        data: {
          projectPublicId: project.publicId,
          projectCode: project.projectCode,
          previousContractAmountPaise,
          newContractAmountPaise,
        },
      };
    }),
  );

  return outcome;
}

/**
 * Appends a new payment receipt entry to `project_payments` with sequential
 * code generation (`PAY-0001`), row-locked project validation, and atomic audit logging.
 */
export async function createProjectPaymentService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  const parsed = createProjectPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid payment details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const receiptError = validateOptionalReceiptReference(
    data.receiptUrl,
    data.receiptPublicId,
  );
  if (receiptError) {
    return {
      ok: false,
      error: receiptError,
      fieldErrors: { receiptUrl: receiptError },
    };
  }

  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: false });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid payment amount.";
    return {
      ok: false,
      error: msg,
      fieldErrors: { amountInr: msg },
    };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  const outcome = await runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          isArchived: projects.isArchived,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .for("update");

      const project = lockedProjects[0];
      if (!project) {
        return { ok: false as const, error: "Project not found." };
      }

      if (project.isArchived) {
        return {
          ok: false as const,
          error:
            "Archived projects are read-only. Restore the project before recording payments.",
        };
      }

      const paymentCode = await allocateNextPaymentCode(tx);

      await tx.insert(projectPayments).values({
        publicId,
        paymentCode,
        projectId: project.id,
        paymentType: data.paymentType,
        amountPaise,
        paymentDate: data.paymentDate,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        description: data.description,
        notes: data.notes,
        receiptUrl: data.receiptUrl,
        receiptPublicId: data.receiptPublicId,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PAYMENT_CREATED,
          entityType: "PROJECT_PAYMENT",
          entityId: publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            paymentCode,
            paymentType: data.paymentType,
            paymentMethod: data.paymentMethod,
            amountPaise,
            paymentDate: data.paymentDate,
            hasReference: Boolean(data.referenceNumber),
            hasDescription: Boolean(data.description),
            hasReceipt: Boolean(data.receiptUrl),
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Payment ${paymentCode} recorded.`,
        data: {
          publicId,
          paymentCode,
          projectPublicId: project.publicId,
          amountPaise,
        },
      };
    });
  });

  return outcome;
}

/**
 * Transactionally voids an active project payment while preserving the original
 * record, preventing cross-project IDOR and duplicate/concurrent voiding.
 */
export async function voidProjectPaymentService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    projectPublicId: string;
  }>
> {
  const parsed = voidProjectPaymentSchema.safeParse(input);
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

  const outcome = await runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          isArchived: projects.isArchived,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .for("update");

      const project = lockedProjects[0];
      if (!project) {
        return { ok: false as const, error: "Project not found." };
      }

      if (project.isArchived) {
        return {
          ok: false as const,
          error:
            "Archived projects are read-only. Restore the project before voiding payments.",
        };
      }

      // Cross-project IDOR protection: strictly scope lookup to locked project.id
      const lockedPayments = await tx
        .select({
          id: projectPayments.id,
          publicId: projectPayments.publicId,
          paymentCode: projectPayments.paymentCode,
          paymentType: projectPayments.paymentType,
          amountPaise: projectPayments.amountPaise,
          paymentDate: projectPayments.paymentDate,
          voidedAt: projectPayments.voidedAt,
        })
        .from(projectPayments)
        .where(
          and(
            eq(projectPayments.publicId, data.paymentPublicId),
            eq(projectPayments.projectId, project.id),
          ),
        )
        .for("update");

      const payment = lockedPayments[0];
      if (!payment) {
        return {
          ok: false as const,
          error: "Payment record not found for this project.",
        };
      }

      if (payment.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Payment ${payment.paymentCode} has already been voided.`,
        };
      }

      const updateResult = await tx
        .update(projectPayments)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(projectPayments.id, payment.id),
            eq(projectPayments.projectId, project.id),
            isNull(projectPayments.voidedAt),
          ),
        );

      if (getAffectedRows(updateResult) !== 1) {
        return {
          ok: false as const,
          error: `Payment ${payment.paymentCode} has already been voided.`,
        };
      }

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PAYMENT_VOIDED,
          entityType: "PROJECT_PAYMENT",
          entityId: payment.publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            paymentCode: payment.paymentCode,
            paymentType: payment.paymentType,
            amountPaise: Number(payment.amountPaise),
            paymentDate: payment.paymentDate,
            voidReason: data.voidReason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Payment ${payment.paymentCode} voided. Project totals recalculated.`,
        data: {
          publicId: payment.publicId,
          paymentCode: payment.paymentCode,
          projectPublicId: project.publicId,
        },
      };
    }),
  );

  return outcome;
}

/**
 * Appends a new direct project expense entry to `project_expenses` with sequential
 * code generation (`PEX-0001`), row-locked project validation, and atomic audit logging.
 */
export async function createProjectExpenseService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    expenseCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  const parsed = createProjectExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid expense details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const receiptError = validateOptionalReceiptReference(
    data.receiptUrl,
    data.receiptPublicId,
  );
  if (receiptError) {
    return {
      ok: false,
      error: receiptError,
      fieldErrors: { receiptUrl: receiptError },
    };
  }

  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: false });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid expense amount.";
    return {
      ok: false,
      error: msg,
      fieldErrors: { amountInr: msg },
    };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  const outcome = await runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          isArchived: projects.isArchived,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .for("update");

      const project = lockedProjects[0];
      if (!project) {
        return { ok: false as const, error: "Project not found." };
      }

      if (project.isArchived) {
        return {
          ok: false as const,
          error:
            "Archived projects are read-only. Restore the project before recording expenses.",
        };
      }

      const expenseCode = await allocateNextProjectExpenseCode(tx);

      await tx.insert(projectExpenses).values({
        publicId,
        expenseCode,
        projectId: project.id,
        category: data.category,
        amountPaise,
        expenseDate: data.expenseDate,
        description: data.description,
        vendorName: data.vendorName,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        notes: data.notes,
        receiptUrl: data.receiptUrl,
        receiptPublicId: data.receiptPublicId,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.EXPENSE_CREATED,
          entityType: "PROJECT_EXPENSE",
          entityId: publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            expenseCode,
            category: data.category,
            paymentMethod: data.paymentMethod,
            amountPaise,
            expenseDate: data.expenseDate,
            vendorName: data.vendorName,
            hasReference: Boolean(data.referenceNumber),
            hasReceipt: Boolean(data.receiptUrl),
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Expense ${expenseCode} recorded.`,
        data: {
          publicId,
          expenseCode,
          projectPublicId: project.publicId,
          amountPaise,
        },
      };
    });
  });

  return outcome;
}

/**
 * Transactionally voids an active direct project expense while preserving the
 * original record, preventing cross-project IDOR and duplicate/concurrent voiding.
 */
export async function voidProjectExpenseService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    expenseCode: string;
    projectPublicId: string;
  }>
> {
  const parsed = voidProjectExpenseSchema.safeParse(input);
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

  const outcome = await runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          isArchived: projects.isArchived,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .for("update");

      const project = lockedProjects[0];
      if (!project) {
        return { ok: false as const, error: "Project not found." };
      }

      if (project.isArchived) {
        return {
          ok: false as const,
          error:
            "Archived projects are read-only. Restore the project before voiding expenses.",
        };
      }

      // Cross-project IDOR protection: strictly scope lookup to locked project.id
      const lockedExpenses = await tx
        .select({
          id: projectExpenses.id,
          publicId: projectExpenses.publicId,
          expenseCode: projectExpenses.expenseCode,
          category: projectExpenses.category,
          amountPaise: projectExpenses.amountPaise,
          expenseDate: projectExpenses.expenseDate,
          voidedAt: projectExpenses.voidedAt,
        })
        .from(projectExpenses)
        .where(
          and(
            eq(projectExpenses.publicId, data.expensePublicId),
            eq(projectExpenses.projectId, project.id),
          ),
        )
        .for("update");

      const expense = lockedExpenses[0];
      if (!expense) {
        return {
          ok: false as const,
          error: "Expense record not found for this project.",
        };
      }

      if (expense.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Expense ${expense.expenseCode} has already been voided.`,
        };
      }

      const updateResult = await tx
        .update(projectExpenses)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(projectExpenses.id, expense.id),
            eq(projectExpenses.projectId, project.id),
            isNull(projectExpenses.voidedAt),
          ),
        );

      if (getAffectedRows(updateResult) !== 1) {
        return {
          ok: false as const,
          error: `Expense ${expense.expenseCode} has already been voided.`,
        };
      }

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.EXPENSE_VOIDED,
          entityType: "PROJECT_EXPENSE",
          entityId: expense.publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            expenseCode: expense.expenseCode,
            category: expense.category,
            amountPaise: Number(expense.amountPaise),
            expenseDate: expense.expenseDate,
            voidReason: data.voidReason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Expense ${expense.expenseCode} voided. Project totals recalculated.`,
        data: {
          publicId: expense.publicId,
          expenseCode: expense.expenseCode,
          projectPublicId: project.publicId,
        },
      };
    }),
  );

  return outcome;
}
