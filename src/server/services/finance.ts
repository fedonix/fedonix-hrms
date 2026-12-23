import { and, eq, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  projectExpenses,
  projectPaymentRefunds,
  projectPayments,
  projects,
} from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  createProjectExpenseSchema,
  createProjectPaymentRefundSchema,
  createProjectPaymentSchema,
  updateProjectContractSchema,
  voidProjectExpenseSchema,
  voidProjectPaymentRefundSchema,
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
  allocateNextProjectRefundCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";
import {
  getInsertId,
  postLedgerEntryTx,
  postReversalLedgerEntryTx,
  resolveActiveAccountForTransactionTx,
} from "@/server/services/company-ledger";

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
          name: projects.name,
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

      const accountResolution = await resolveActiveAccountForTransactionTx(tx, {
        accountPublicId: data.accountPublicId,
        paymentMethod: data.paymentMethod,
        actorUserId: actor.id,
      });
      if (!accountResolution.ok) {
        return { ok: false as const, error: accountResolution.error };
      }
      const account = accountResolution.account;

      const paymentCode = await allocateNextPaymentCode(tx);

      const insertRes = await tx.insert(projectPayments).values({
        publicId,
        paymentCode,
        projectId: project.id,
        accountId: account.id,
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
      const paymentId = getInsertId(insertRes);

      const ledgerEntry = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.paymentDate,
        direction: "INFLOW",
        amountPaise,
        sourceType: "PROJECT_PAYMENT",
        sourceId: paymentId,
        sourcePublicId: publicId,
        sourceCode: paymentCode,
        entryRole: "PRIMARY",
        projectId: project.id,
        category: data.paymentType,
        description:
          data.description ||
          `Project payment (${data.paymentType}) · ${project.projectCode}`,
        counterpartyName: project.name,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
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
            ledgerEntryCode: ledgerEntry.entryCode,
            accountCode: account.accountCode,
            accountName: account.name,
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

      // Guard Decision 4: cannot void a genuine payment that already has active refunds linked
      const activeRefundRows = await tx
        .select({ id: projectPaymentRefunds.id })
        .from(projectPaymentRefunds)
        .where(
          and(
            eq(projectPaymentRefunds.projectPaymentId, payment.id),
            isNull(projectPaymentRefunds.voidedAt),
          ),
        )
        .limit(1);

      if (activeRefundRows[0]) {
        return {
          ok: false as const,
          error: `Payment ${payment.paymentCode} has active client refund(s) linked to it. Void the refund(s) first or leave this genuine receipt intact.`,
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

      const reversalDate = getCurrentBusinessDate(now);
      const reversalEntry = await postReversalLedgerEntryTx(tx, {
        sourceType: "PROJECT_PAYMENT",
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
          action: AUDIT_ACTIONS.PAYMENT_VOIDED,
          entityType: "PROJECT_PAYMENT",
          entityId: payment.publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            paymentCode: payment.paymentCode,
            ledgerEntryCode: reversalEntry?.entryCode,
            paymentType: payment.paymentType,
            amountPaise: Number(payment.amountPaise),
            paymentDate: payment.paymentDate,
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

      const accountResolution = await resolveActiveAccountForTransactionTx(tx, {
        accountPublicId: data.accountPublicId,
        paymentMethod: data.paymentMethod,
        actorUserId: actor.id,
      });
      if (!accountResolution.ok) {
        return { ok: false as const, error: accountResolution.error };
      }
      const account = accountResolution.account;

      const expenseCode = await allocateNextProjectExpenseCode(tx);

      const insertRes = await tx.insert(projectExpenses).values({
        publicId,
        expenseCode,
        projectId: project.id,
        accountId: account.id,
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
      const expenseId = getInsertId(insertRes);

      const ledgerEntry = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.expenseDate,
        direction: "OUTFLOW",
        amountPaise,
        sourceType: "PROJECT_EXPENSE",
        sourceId: expenseId,
        sourcePublicId: publicId,
        sourceCode: expenseCode,
        entryRole: "PRIMARY",
        projectId: project.id,
        category: data.category,
        description: `${project.projectCode} · ${data.description}`,
        counterpartyName: data.vendorName,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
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
            ledgerEntryCode: ledgerEntry.entryCode,
            accountCode: account.accountCode,
            accountName: account.name,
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

      const reversalDate = getCurrentBusinessDate(now);
      const reversalEntry = await postReversalLedgerEntryTx(tx, {
        sourceType: "PROJECT_EXPENSE",
        sourceId: expense.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
      });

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
            ledgerEntryCode: reversalEntry?.entryCode,
            category: expense.category,
            amountPaise: Number(expense.amountPaise),
            expenseDate: expense.expenseDate,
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

/**
 * Approved Decision 4 — Records a genuine client refund linked to an active
 * `project_payments` receipt, preserving the original receipt untouched and
 * posting a `CLIENT_REFUND` cash outflow to `company_ledger_entries` on the
 * actual refund date.
 */
export async function createProjectPaymentRefundService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    refundCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  const parsed = createProjectPaymentRefundSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid refund details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: false });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid refund amount.";
    return { ok: false, error: msg, fieldErrors: { amountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const lockedProjects = await tx
        .select({
          id: projects.id,
          publicId: projects.publicId,
          projectCode: projects.projectCode,
          name: projects.name,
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
            "Archived projects are read-only. Restore the project before recording refunds.",
        };
      }

      const lockedPayments = await tx
        .select({
          id: projectPayments.id,
          publicId: projectPayments.publicId,
          paymentCode: projectPayments.paymentCode,
          amountPaise: projectPayments.amountPaise,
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
          error: "Original payment record not found for this project.",
        };
      }
      if (payment.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Payment ${payment.paymentCode} is voided and cannot be refunded.`,
        };
      }

      const refundedRows = await tx
        .select({
          amountPaise: projectPaymentRefunds.amountPaise,
        })
        .from(projectPaymentRefunds)
        .where(
          and(
            eq(projectPaymentRefunds.projectPaymentId, payment.id),
            isNull(projectPaymentRefunds.voidedAt),
          ),
        )
        .for("update");

      let alreadyRefunded = 0n;
      for (const r of refundedRows) {
        alreadyRefunded += BigInt(r.amountPaise);
      }
      const refundableRemaining = BigInt(payment.amountPaise) - alreadyRefunded;
      if (BigInt(amountPaise) > refundableRemaining) {
        return {
          ok: false as const,
          error: `Refund exceeds remaining refundable amount on ${payment.paymentCode}.`,
          fieldErrors: {
            amountInr: `Refund cannot exceed the remaining refundable balance on ${payment.paymentCode}.`,
          },
        };
      }

      const accountResolution = await resolveActiveAccountForTransactionTx(tx, {
        accountPublicId: data.accountPublicId,
        paymentMethod: data.paymentMethod,
        actorUserId: actor.id,
      });
      if (!accountResolution.ok) {
        return { ok: false as const, error: accountResolution.error };
      }
      const account = accountResolution.account;

      const refundCode = await allocateNextProjectRefundCode(tx);
      const insertRes = await tx.insert(projectPaymentRefunds).values({
        publicId,
        refundCode,
        projectId: project.id,
        projectPaymentId: payment.id,
        accountId: account.id,
        amountPaise,
        refundDate: data.refundDate,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        reason: data.reason,
        notes: data.notes,
        recordedByUserId: actor.id,
      });
      const refundId = getInsertId(insertRes);

      const ledgerEntry = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.refundDate,
        direction: "OUTFLOW",
        amountPaise,
        sourceType: "CLIENT_REFUND",
        sourceId: refundId,
        sourcePublicId: publicId,
        sourceCode: refundCode,
        entryRole: "PRIMARY",
        projectId: project.id,
        category: "Client Refund",
        description: `Client refund (${payment.paymentCode}) · ${project.projectCode}: ${data.reason}`,
        counterpartyName: project.name,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        reason: data.reason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_REFUND_CREATED,
          entityType: "PROJECT_REFUND",
          entityId: publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            paymentCode: payment.paymentCode,
            refundCode,
            ledgerEntryCode: ledgerEntry.entryCode,
            accountCode: account.accountCode,
            accountName: account.name,
            paymentMethod: data.paymentMethod,
            amountPaise,
            refundDate: data.refundDate,
            reason: data.reason,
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
        message: `Client refund ${refundCode} recorded against ${payment.paymentCode}.`,
        data: {
          publicId,
          refundCode,
          projectPublicId: project.publicId,
          amountPaise,
        },
      };
    });
  });
}

/**
 * Transactionally voids an erroneous client refund record and posts a compensating
 * INFLOW reversal to `company_ledger_entries` on the IST void date.
 */
export async function voidProjectPaymentRefundService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: FinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    refundCode: string;
    projectPublicId: string;
  }>
> {
  const parsed = voidProjectPaymentRefundSchema.safeParse(input);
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

  return runWithSequenceRetry(() =>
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
            "Archived projects are read-only. Restore the project before voiding refunds.",
        };
      }

      const lockedRefunds = await tx
        .select()
        .from(projectPaymentRefunds)
        .where(
          and(
            eq(projectPaymentRefunds.publicId, data.refundPublicId),
            eq(projectPaymentRefunds.projectId, project.id),
          ),
        )
        .for("update");

      const refund = lockedRefunds[0];
      if (!refund) {
        return {
          ok: false as const,
          error: "Refund record not found for this project.",
        };
      }
      if (refund.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Refund ${refund.refundCode} has already been voided.`,
        };
      }

      const updateRes = await tx
        .update(projectPaymentRefunds)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(projectPaymentRefunds.id, refund.id),
            eq(projectPaymentRefunds.projectId, project.id),
            isNull(projectPaymentRefunds.voidedAt),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Refund ${refund.refundCode} has already been voided.`,
        };
      }

      const reversalDate = getCurrentBusinessDate(now);
      const reversalEntry = await postReversalLedgerEntryTx(tx, {
        sourceType: "CLIENT_REFUND",
        sourceId: refund.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_REFUND_VOIDED,
          entityType: "PROJECT_REFUND",
          entityId: refund.publicId,
          projectPublicId: project.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: project.projectCode,
            refundCode: refund.refundCode,
            ledgerEntryCode: reversalEntry?.entryCode,
            amountPaise: Number(refund.amountPaise),
            refundDate: refund.refundDate,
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
        message: `Refund ${refund.refundCode} voided. Project and cash register totals recalculated.`,
        data: {
          publicId: refund.publicId,
          refundCode: refund.refundCode,
          projectPublicId: project.publicId,
        },
      };
    }),
  );
}
