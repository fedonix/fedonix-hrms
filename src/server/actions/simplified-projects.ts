"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  projectCustomFields,
  projectExpenses,
  projectPayments,
  projects,
} from "@/db/schema/simplified";
import { parseInrToPaise } from "@/lib/money-simplified";
import {
  addCustomFieldSchema,
  createProjectExpenseSchema,
  createProjectPaymentSchema,
  createSimplifiedProjectSchema,
  updateCustomFieldSchema,
  updateProjectExpenseSchema,
  updateProjectPaymentSchema,
  updateSimplifiedProjectSchema,
} from "@/lib/validators/simplified-projects";
import {
  AUDIT_ACTIONS,
  buildSafeFinanceAuditMetadata,
  writeSimplifiedAuditLog,
} from "@/server/audit";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type {
  SimplifiedCustomFieldDto,
  SimplifiedExpenseDto,
  SimplifiedPaymentDto,
  SimplifiedProjectListItem,
} from "@/server/queries/simplified-projects";

export interface ActionResult<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  duplicate?: boolean;
  data?: T;
}

function handleError<T = undefined>(error: unknown): ActionResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  const err = error as { code?: string };
  if (err.code === "ER_DUP_ENTRY") {
    return {
      ok: false,
      duplicate: true,
      error: "Duplicate submission detected. This entry was already recorded.",
    };
  }
  return { ok: false, error: "Action could not be completed. Please try again." };
}

export async function createSimplifiedProjectAction(
  input: unknown,
): Promise<ActionResult<{ project: SimplifiedProjectListItem }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createSimplifiedProjectSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid project data.",
      };
    }

    const contractAmountPaise = parseInrToPaise(parsed.data.contractAmountInr, {
      allowZero: true,
    });
    const publicId = ulid();
    const now = new Date();
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    await db.transaction(async (tx) => {
      await tx.insert(projects).values({
        publicId,
        name: parsed.data.name,
        description: parsed.data.description,
        status: parsed.data.status,
        startDate: parsed.data.startDate,
        completionDate: parsed.data.completionDate,
        websiteUrl: parsed.data.websiteUrl,
        bdaExecutiveName: parsed.data.bdaExecutiveName,
        contractAmountPaise,
        createdByUserId: actor.id,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_CREATED,
          entityType: "PROJECT",
          entityId: publicId,
          metadata: {
            name: parsed.data.name,
            status: parsed.data.status,
            contractAmountPaise,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/projects");

    return {
      ok: true,
      message: `Project "${parsed.data.name}" created.`,
      data: {
        project: {
          publicId,
          name: parsed.data.name,
          status: parsed.data.status,
          startDate: parsed.data.startDate,
          completionDate: parsed.data.completionDate,
          bdaExecutiveName: parsed.data.bdaExecutiveName,
          contractAmountPaise,
          receivedPaise: 0,
          pendingPaise: contractAmountPaise,
          overpaymentPaise: 0,
          updatedAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ project: SimplifiedProjectListItem }>(error);
  }
}

export async function updateSimplifiedProjectAction(
  input: unknown,
): Promise<ActionResult<{ contractAmountPaise: number }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = updateSimplifiedProjectSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid project data.",
      };
    }

    const contractAmountPaise = parseInrToPaise(parsed.data.contractAmountInr, {
      allowZero: true,
    });
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const existing = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.publicId, parsed.data.projectPublicId))
      .limit(1);

    const target = existing[0];
    if (!target) {
      return { ok: false, error: "Project not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(projects)
        .set({
          name: parsed.data.name,
          description: parsed.data.description,
          status: parsed.data.status,
          startDate: parsed.data.startDate,
          completionDate: parsed.data.completionDate,
          websiteUrl: parsed.data.websiteUrl,
          bdaExecutiveName: parsed.data.bdaExecutiveName,
          contractAmountPaise,
        })
        .where(eq(projects.id, target.id));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_UPDATED,
          entityType: "PROJECT",
          entityId: parsed.data.projectPublicId,
          metadata: {
            name: parsed.data.name,
            status: parsed.data.status,
            contractAmountPaise,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/");
    revalidatePath("/projects");
    revalidatePath(`/projects/${parsed.data.projectPublicId}`);
    revalidatePath("/company-finance");

    return {
      ok: true,
      message: "Project updated.",
      data: { contractAmountPaise },
    };
  } catch (error) {
    return handleError<{ contractAmountPaise: number }>(error);
  }
}

export async function archiveSimplifiedProjectAction(
  projectPublicId: string,
): Promise<ActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!projectPublicId || projectPublicId.length !== 26) {
      return { ok: false, error: "Invalid project identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const existing = await db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(eq(projects.publicId, projectPublicId))
      .limit(1);

    const target = existing[0];
    if (!target) {
      return { ok: false, error: "Project not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(projects)
        .set({ status: "ARCHIVED" })
        .where(eq(projects.id, target.id));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_ARCHIVED,
          entityType: "PROJECT",
          entityId: projectPublicId,
          metadata: { name: target.name },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/projects");
    revalidatePath(`/projects/${projectPublicId}`);

    return { ok: true, message: `Project "${target.name}" archived.` };
  } catch (error) {
    return handleError(error);
  }
}

export async function addProjectCustomFieldAction(
  input: unknown,
): Promise<ActionResult<{ field: SimplifiedCustomFieldDto }>> {
  try {
    await requireMemberAccess();
    const parsed = addCustomFieldSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid custom field.",
      };
    }

    const db = getDb();
    const existing = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.publicId, parsed.data.projectPublicId))
      .limit(1);

    const proj = existing[0];
    if (!proj) return { ok: false, error: "Project not found." };

    const publicId = ulid();
    await db.insert(projectCustomFields).values({
      publicId,
      projectId: proj.id,
      fieldName: parsed.data.fieldName,
      fieldValue: parsed.data.fieldValue,
      sortOrder: 0,
    });

    revalidatePath(`/projects/${parsed.data.projectPublicId}`);

    return {
      ok: true,
      message: "Field added.",
      data: {
        field: {
          publicId,
          fieldName: parsed.data.fieldName,
          fieldValue: parsed.data.fieldValue,
          sortOrder: 0,
        },
      },
    };
  } catch (error) {
    return handleError<{ field: SimplifiedCustomFieldDto }>(error);
  }
}

export async function updateProjectCustomFieldAction(
  input: unknown,
): Promise<ActionResult<{ field: SimplifiedCustomFieldDto }>> {
  try {
    await requireMemberAccess();
    const parsed = updateCustomFieldSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid custom field.",
      };
    }

    const db = getDb();
    const rows = await db
      .select({
        id: projectCustomFields.id,
        projectId: projectCustomFields.projectId,
        sortOrder: projectCustomFields.sortOrder,
      })
      .from(projectCustomFields)
      .where(eq(projectCustomFields.publicId, parsed.data.fieldPublicId))
      .limit(1);

    const field = rows[0];
    if (!field) return { ok: false, error: "Custom field not found." };

    await db
      .update(projectCustomFields)
      .set({
        fieldName: parsed.data.fieldName,
        fieldValue: parsed.data.fieldValue,
      })
      .where(eq(projectCustomFields.id, field.id));

    return {
      ok: true,
      message: "Field updated.",
      data: {
        field: {
          publicId: parsed.data.fieldPublicId,
          fieldName: parsed.data.fieldName,
          fieldValue: parsed.data.fieldValue,
          sortOrder: field.sortOrder,
        },
      },
    };
  } catch (error) {
    return handleError<{ field: SimplifiedCustomFieldDto }>(error);
  }
}

export async function deleteProjectCustomFieldAction(
  fieldPublicId: string,
): Promise<ActionResult> {
  try {
    await requireMemberAccess();
    if (!fieldPublicId || fieldPublicId.length !== 26) {
      return { ok: false, error: "Invalid field identifier." };
    }

    const db = getDb();
    await db
      .delete(projectCustomFields)
      .where(eq(projectCustomFields.publicId, fieldPublicId));

    return { ok: true, message: "Field deleted." };
  } catch (error) {
    return handleError(error);
  }
}

export async function addProjectPaymentAction(
  input: unknown,
): Promise<ActionResult<{ payment: SimplifiedPaymentDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createProjectPaymentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid payment details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const projRows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.publicId, parsed.data.projectPublicId))
      .limit(1);

    const proj = projRows[0];
    if (!proj) return { ok: false, error: "Project not found." };

    if (parsed.data.idempotencyKey) {
      const existing = await db
        .select({
          publicId: projectPayments.publicId,
          amountPaise: projectPayments.amountPaise,
          paymentDate: projectPayments.paymentDate,
          description: projectPayments.description,
          paymentMethod: projectPayments.paymentMethod,
          referenceNumber: projectPayments.referenceNumber,
          createdAt: projectPayments.createdAt,
        })
        .from(projectPayments)
        .where(
          and(
            eq(projectPayments.projectId, proj.id),
            eq(projectPayments.idempotencyKey, parsed.data.idempotencyKey),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return {
          ok: true,
          duplicate: true,
          message: "Payment already recorded.",
          data: {
            payment: {
              ...existing[0],
              createdAt: existing[0].createdAt.toISOString(),
            },
          },
        };
      }
    }

    const publicId = ulid();
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx.insert(projectPayments).values({
        publicId,
        projectId: proj.id,
        amountPaise,
        paymentDate: parsed.data.paymentDate,
        description: parsed.data.description,
        paymentMethod: parsed.data.paymentMethod,
        referenceNumber: parsed.data.referenceNumber,
        idempotencyKey: parsed.data.idempotencyKey,
        createdByUserId: actor.id,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PAYMENT_CREATED,
          entityType: "PROJECT_PAYMENT",
          entityId: publicId,
          metadata: buildSafeFinanceAuditMetadata({
            amountPaise,
            paymentDate: parsed.data.paymentDate,
            paymentMethod: parsed.data.paymentMethod,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/");
    revalidatePath("/projects");
    revalidatePath(`/projects/${parsed.data.projectPublicId}`);
    revalidatePath("/company-finance");

    return {
      ok: true,
      message: "Payment recorded.",
      data: {
        payment: {
          publicId,
          amountPaise,
          paymentDate: parsed.data.paymentDate,
          description: parsed.data.description,
          paymentMethod: parsed.data.paymentMethod,
          referenceNumber: parsed.data.referenceNumber,
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ payment: SimplifiedPaymentDto }>(error);
  }
}

export async function updateProjectPaymentAction(
  input: unknown,
): Promise<ActionResult<{ payment: SimplifiedPaymentDto }>> {
  try {
    await requireMemberAccess();
    const parsed = updateProjectPaymentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid payment details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();

    const rows = await db
      .select({
        id: projectPayments.id,
        createdAt: projectPayments.createdAt,
      })
      .from(projectPayments)
      .where(eq(projectPayments.publicId, parsed.data.paymentPublicId))
      .limit(1);

    const existing = rows[0];
    if (!existing) return { ok: false, error: "Payment not found." };

    await db
      .update(projectPayments)
      .set({
        amountPaise,
        paymentDate: parsed.data.paymentDate,
        description: parsed.data.description,
        paymentMethod: parsed.data.paymentMethod,
        referenceNumber: parsed.data.referenceNumber,
      })
      .where(eq(projectPayments.id, existing.id));

    revalidatePath("/projects");

    return {
      ok: true,
      message: "Payment updated.",
      data: {
        payment: {
          publicId: parsed.data.paymentPublicId,
          amountPaise,
          paymentDate: parsed.data.paymentDate,
          description: parsed.data.description,
          paymentMethod: parsed.data.paymentMethod,
          referenceNumber: parsed.data.referenceNumber,
          createdAt: existing.createdAt.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ payment: SimplifiedPaymentDto }>(error);
  }
}

export async function deleteProjectPaymentAction(
  paymentPublicId: string,
): Promise<ActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!paymentPublicId || paymentPublicId.length !== 26) {
      return { ok: false, error: "Invalid payment identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    await db.transaction(async (tx) => {
      await tx
        .delete(projectPayments)
        .where(eq(projectPayments.publicId, paymentPublicId));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PAYMENT_VOIDED,
          entityType: "PROJECT_PAYMENT",
          entityId: paymentPublicId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/projects");

    return { ok: true, message: "Payment deleted." };
  } catch (error) {
    return handleError(error);
  }
}

export async function addProjectExpenseAction(
  input: unknown,
): Promise<ActionResult<{ expense: SimplifiedExpenseDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createProjectExpenseSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid expense details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const projRows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.publicId, parsed.data.projectPublicId))
      .limit(1);

    const proj = projRows[0];
    if (!proj) return { ok: false, error: "Project not found." };

    if (parsed.data.idempotencyKey) {
      const existing = await db
        .select({
          publicId: projectExpenses.publicId,
          category: projectExpenses.category,
          amountPaise: projectExpenses.amountPaise,
          expenseDate: projectExpenses.expenseDate,
          description: projectExpenses.description,
          recipient: projectExpenses.recipient,
          notes: projectExpenses.notes,
          createdAt: projectExpenses.createdAt,
        })
        .from(projectExpenses)
        .where(
          and(
            eq(projectExpenses.projectId, proj.id),
            eq(projectExpenses.idempotencyKey, parsed.data.idempotencyKey),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return {
          ok: true,
          duplicate: true,
          message: "Expense already recorded.",
          data: {
            expense: {
              ...existing[0],
              createdAt: existing[0].createdAt.toISOString(),
            },
          },
        };
      }
    }

    const publicId = ulid();
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx.insert(projectExpenses).values({
        publicId,
        projectId: proj.id,
        category: parsed.data.category,
        amountPaise,
        expenseDate: parsed.data.expenseDate,
        description: parsed.data.description,
        recipient: parsed.data.recipient,
        notes: parsed.data.notes,
        idempotencyKey: parsed.data.idempotencyKey,
        createdByUserId: actor.id,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.EXPENSE_CREATED,
          entityType: "PROJECT_EXPENSE",
          entityId: publicId,
          metadata: buildSafeFinanceAuditMetadata({
            category: parsed.data.category,
            amountPaise,
            expenseDate: parsed.data.expenseDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/");
    revalidatePath("/projects");
    revalidatePath(`/projects/${parsed.data.projectPublicId}`);
    revalidatePath("/company-finance");

    return {
      ok: true,
      message: "Expense recorded.",
      data: {
        expense: {
          publicId,
          category: parsed.data.category,
          amountPaise,
          expenseDate: parsed.data.expenseDate,
          description: parsed.data.description,
          recipient: parsed.data.recipient,
          notes: parsed.data.notes,
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ expense: SimplifiedExpenseDto }>(error);
  }
}

export async function updateProjectExpenseAction(
  input: unknown,
): Promise<ActionResult<{ expense: SimplifiedExpenseDto }>> {
  try {
    await requireMemberAccess();
    const parsed = updateProjectExpenseSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid expense details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();

    const rows = await db
      .select({
        id: projectExpenses.id,
        createdAt: projectExpenses.createdAt,
      })
      .from(projectExpenses)
      .where(eq(projectExpenses.publicId, parsed.data.expensePublicId))
      .limit(1);

    const existing = rows[0];
    if (!existing) return { ok: false, error: "Expense not found." };

    await db
      .update(projectExpenses)
      .set({
        description: parsed.data.description,
        amountPaise,
        category: parsed.data.category,
        recipient: parsed.data.recipient,
        expenseDate: parsed.data.expenseDate,
        notes: parsed.data.notes,
      })
      .where(eq(projectExpenses.id, existing.id));

    revalidatePath("/");
    revalidatePath("/projects");
    revalidatePath("/company-finance");

    return {
      ok: true,
      message: "Expense updated.",
      data: {
        expense: {
          publicId: parsed.data.expensePublicId,
          description: parsed.data.description,
          amountPaise,
          category: parsed.data.category,
          recipient: parsed.data.recipient,
          expenseDate: parsed.data.expenseDate,
          notes: parsed.data.notes,
          createdAt: existing.createdAt.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ expense: SimplifiedExpenseDto }>(error);
  }
}

export async function deleteProjectExpenseAction(
  expensePublicId: string,
): Promise<ActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!expensePublicId || expensePublicId.length !== 26) {
      return { ok: false, error: "Invalid expense identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    await db.transaction(async (tx) => {
      await tx
        .delete(projectExpenses)
        .where(eq(projectExpenses.publicId, expensePublicId));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.EXPENSE_VOIDED,
          entityType: "PROJECT_EXPENSE",
          entityId: expensePublicId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/");
    revalidatePath("/projects");
    revalidatePath("/company-finance");

    return { ok: true, message: "Expense deleted." };
  } catch (error) {
    return handleError(error);
  }
}
