"use server";

import { count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  companyExpenseCategories,
  companyExpenses,
  companyIncomes,
} from "@/db/schema/simplified";
import { parseInrToPaise } from "@/lib/money-simplified";
import {
  createCompanyExpenseSchema,
  createCompanyIncomeSchema,
  createExpenseCategorySchema,
  renameExpenseCategorySchema,
  toggleExpenseCategorySchema,
  updateCompanyExpenseSchema,
  updateCompanyIncomeSchema,
} from "@/lib/validators/simplified-company-finance";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  writeSimplifiedAuditLog,
} from "@/server/audit";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type {
  CompanyExpenseItemDto,
  CompanyIncomeItemDto,
  ExpenseCategoryDto,
} from "@/server/queries/simplified-company-finance";

export interface CompanyFinanceActionResult<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  duplicate?: boolean;
  data?: T;
}

function handleError<T = undefined>(
  error: unknown,
): CompanyFinanceActionResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  const err = error as { code?: string };
  if (err.code === "ER_DUP_ENTRY") {
    return {
      ok: false,
      duplicate: true,
      error: "Duplicate entry detected.",
    };
  }
  return {
    ok: false,
    error: "Action could not be completed. Please try again.",
  };
}

export async function createCompanyExpenseAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ expense: CompanyExpenseItemDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createCompanyExpenseSchema.safeParse(input);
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

    if (parsed.data.idempotencyKey) {
      const existing = await db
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
        .where(eq(companyExpenses.idempotencyKey, parsed.data.idempotencyKey))
        .limit(1);

      if (existing[0]) {
        return {
          ok: true,
          duplicate: true,
          message: "Company expense already recorded.",
          data: {
            expense: {
              ...existing[0],
              customFields: existing[0].customFieldsJson ?? [],
              createdAt: existing[0].createdAt.toISOString(),
            },
          },
        };
      }
    }

    const catRows = await db
      .select({
        id: companyExpenseCategories.id,
        publicId: companyExpenseCategories.publicId,
        name: companyExpenseCategories.name,
        isActive: companyExpenseCategories.isActive,
      })
      .from(companyExpenseCategories)
      .where(eq(companyExpenseCategories.publicId, parsed.data.categoryPublicId))
      .limit(1);

    const cat = catRows[0];
    if (!cat) {
      return { ok: false, error: "Selected expense category not found." };
    }
    if (!cat.isActive) {
      return {
        ok: false,
        error: `Category "${cat.name}" is disabled. Enable it or select another category.`,
      };
    }

    const publicId = ulid();
    const now = new Date();
    const customFields =
      parsed.data.customFields.length > 0 ? parsed.data.customFields : null;

    await db.transaction(async (tx) => {
      await tx.insert(companyExpenses).values({
        publicId,
        categoryId: cat.id,
        amountPaise,
        expenseDate: parsed.data.expenseDate,
        description: parsed.data.description,
        employeeName: parsed.data.employeeName,
        salaryMonth: parsed.data.salaryMonth,
        notes: parsed.data.notes,
        customFieldsJson: customFields,
        idempotencyKey: parsed.data.idempotencyKey,
        createdByUserId: actor.id,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_EXPENSE_CREATED,
          entityType: "COMPANY_EXPENSE",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            category: cat.name,
            amountPaise,
            expenseDate: parsed.data.expenseDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/company-finance");
    revalidatePath("/");

    return {
      ok: true,
      message: "Company expense recorded.",
      data: {
        expense: {
          publicId,
          categoryPublicId: cat.publicId,
          categoryName: cat.name,
          amountPaise,
          expenseDate: parsed.data.expenseDate,
          description: parsed.data.description,
          employeeName: parsed.data.employeeName,
          salaryMonth: parsed.data.salaryMonth,
          notes: parsed.data.notes,
          customFields: customFields ?? [],
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ expense: CompanyExpenseItemDto }>(error);
  }
}

export async function updateCompanyExpenseAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ expense: CompanyExpenseItemDto }>> {
  try {
    await requireMemberAccess();
    const parsed = updateCompanyExpenseSchema.safeParse(input);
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

    const [expRows, catRows] = await Promise.all([
      db
        .select({
          id: companyExpenses.id,
          createdAt: companyExpenses.createdAt,
        })
        .from(companyExpenses)
        .where(eq(companyExpenses.publicId, parsed.data.expensePublicId))
        .limit(1),
      db
        .select({
          id: companyExpenseCategories.id,
          publicId: companyExpenseCategories.publicId,
          name: companyExpenseCategories.name,
        })
        .from(companyExpenseCategories)
        .where(
          eq(companyExpenseCategories.publicId, parsed.data.categoryPublicId),
        )
        .limit(1),
    ]);

    const existing = expRows[0];
    const cat = catRows[0];
    if (!existing) return { ok: false, error: "Expense not found." };
    if (!cat) return { ok: false, error: "Expense category not found." };

    const customFields =
      parsed.data.customFields.length > 0 ? parsed.data.customFields : null;

    await db
      .update(companyExpenses)
      .set({
        categoryId: cat.id,
        amountPaise,
        expenseDate: parsed.data.expenseDate,
        description: parsed.data.description,
        employeeName: parsed.data.employeeName,
        salaryMonth: parsed.data.salaryMonth,
        notes: parsed.data.notes,
        customFieldsJson: customFields,
      })
      .where(eq(companyExpenses.id, existing.id));

    revalidatePath("/company-finance");
    revalidatePath("/");

    return {
      ok: true,
      message: "Company expense updated.",
      data: {
        expense: {
          publicId: parsed.data.expensePublicId,
          categoryPublicId: cat.publicId,
          categoryName: cat.name,
          amountPaise,
          expenseDate: parsed.data.expenseDate,
          description: parsed.data.description,
          employeeName: parsed.data.employeeName,
          salaryMonth: parsed.data.salaryMonth,
          notes: parsed.data.notes,
          customFields: customFields ?? [],
          createdAt: existing.createdAt.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ expense: CompanyExpenseItemDto }>(error);
  }
}

export async function deleteCompanyExpenseAction(
  expensePublicId: string,
): Promise<CompanyFinanceActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!expensePublicId || expensePublicId.length !== 26) {
      return { ok: false, error: "Invalid expense identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    await db.transaction(async (tx) => {
      await tx
        .delete(companyExpenses)
        .where(eq(companyExpenses.publicId, expensePublicId));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_EXPENSE_VOIDED,
          entityType: "COMPANY_EXPENSE",
          entityId: expensePublicId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/company-finance");
    revalidatePath("/");

    return { ok: true, message: "Company expense deleted." };
  } catch (error) {
    return handleError(error);
  }
}

export async function createExpenseCategoryAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ category: ExpenseCategoryDto }>> {
  try {
    await requireMemberAccess();
    const parsed = createExpenseCategorySchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid category name.",
      };
    }

    const db = getDb();
    const publicId = ulid();

    await db.insert(companyExpenseCategories).values({
      publicId,
      name: parsed.data.name,
      isSystem: false,
      isActive: true,
    });

    revalidatePath("/company-finance");

    return {
      ok: true,
      message: `Category "${parsed.data.name}" added.`,
      data: {
        category: {
          publicId,
          name: parsed.data.name,
          isSystem: false,
          isActive: true,
        },
      },
    };
  } catch (error) {
    return handleError<{ category: ExpenseCategoryDto }>(error);
  }
}

export async function renameExpenseCategoryAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ name: string }>> {
  try {
    await requireMemberAccess();
    const parsed = renameExpenseCategorySchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid category name.",
      };
    }

    const db = getDb();
    await db
      .update(companyExpenseCategories)
      .set({ name: parsed.data.name })
      .where(eq(companyExpenseCategories.publicId, parsed.data.categoryPublicId));

    revalidatePath("/company-finance");

    return {
      ok: true,
      message: `Category renamed to "${parsed.data.name}".`,
      data: { name: parsed.data.name },
    };
  } catch (error) {
    return handleError<{ name: string }>(error);
  }
}

export async function toggleExpenseCategoryActiveAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ isActive: boolean }>> {
  try {
    await requireMemberAccess();
    const parsed = toggleExpenseCategorySchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Invalid request." };
    }

    const db = getDb();
    await db
      .update(companyExpenseCategories)
      .set({ isActive: parsed.data.isActive })
      .where(eq(companyExpenseCategories.publicId, parsed.data.categoryPublicId));

    revalidatePath("/company-finance");

    return {
      ok: true,
      message: parsed.data.isActive ? "Category enabled." : "Category disabled.",
      data: { isActive: parsed.data.isActive },
    };
  } catch (error) {
    return handleError<{ isActive: boolean }>(error);
  }
}

export async function deleteExpenseCategoryAction(
  categoryPublicId: string,
): Promise<CompanyFinanceActionResult> {
  try {
    await requireMemberAccess();
    if (!categoryPublicId || categoryPublicId.length !== 26) {
      return { ok: false, error: "Invalid category identifier." };
    }

    const db = getDb();
    const rows = await db
      .select({
        id: companyExpenseCategories.id,
        name: companyExpenseCategories.name,
        isSystem: companyExpenseCategories.isSystem,
      })
      .from(companyExpenseCategories)
      .where(eq(companyExpenseCategories.publicId, categoryPublicId))
      .limit(1);

    const cat = rows[0];
    if (!cat) return { ok: false, error: "Category not found." };
    if (cat.isSystem) {
      return {
        ok: false,
        error: "System categories cannot be deleted. You can disable them instead.",
      };
    }

    const refCountRows = await db
      .select({ total: count() })
      .from(companyExpenses)
      .where(eq(companyExpenses.categoryId, cat.id));

    if (Number(refCountRows[0]?.total ?? 0) > 0) {
      return {
        ok: false,
        error: `Cannot delete "${cat.name}" because it is referenced by existing expense records. Disable it instead.`,
      };
    }

    await db
      .delete(companyExpenseCategories)
      .where(eq(companyExpenseCategories.id, cat.id));

    revalidatePath("/company-finance");

    return { ok: true, message: `Category "${cat.name}" deleted.` };
  } catch (error) {
    return handleError(error);
  }
}

export async function createCompanyIncomeAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ income: CompanyIncomeItemDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createCompanyIncomeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid income details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    if (parsed.data.idempotencyKey) {
      const existing = await db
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
        .where(eq(companyIncomes.idempotencyKey, parsed.data.idempotencyKey))
        .limit(1);

      if (existing[0]) {
        return {
          ok: true,
          duplicate: true,
          message: "Company income already recorded.",
          data: {
            income: {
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
      await tx.insert(companyIncomes).values({
        publicId,
        sourceName: parsed.data.sourceName,
        amountPaise,
        incomeDate: parsed.data.incomeDate,
        description: parsed.data.description,
        notes: parsed.data.notes,
        idempotencyKey: parsed.data.idempotencyKey,
        createdByUserId: actor.id,
      });

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_INCOME_CREATED,
          entityType: "COMPANY_INCOME",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            amountPaise,
            category: parsed.data.sourceName,
            transactionDate: parsed.data.incomeDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/company-finance");
    revalidatePath("/");

    return {
      ok: true,
      message: "Company income recorded.",
      data: {
        income: {
          publicId,
          sourceName: parsed.data.sourceName,
          amountPaise,
          incomeDate: parsed.data.incomeDate,
          description: parsed.data.description,
          notes: parsed.data.notes,
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ income: CompanyIncomeItemDto }>(error);
  }
}

export async function updateCompanyIncomeAction(
  input: unknown,
): Promise<CompanyFinanceActionResult<{ income: CompanyIncomeItemDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = updateCompanyIncomeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid income details.",
      };
    }

    const amountPaise = parseInrToPaise(parsed.data.amountInr, {
      allowZero: false,
    });
    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const existing = await db
      .select({
        id: companyIncomes.id,
        createdAt: companyIncomes.createdAt,
      })
      .from(companyIncomes)
      .where(eq(companyIncomes.publicId, parsed.data.incomePublicId))
      .limit(1);

    const target = existing[0];
    if (!target) {
      return { ok: false, error: "Company income not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(companyIncomes)
        .set({
          sourceName: parsed.data.sourceName,
          amountPaise,
          incomeDate: parsed.data.incomeDate,
          description: parsed.data.description,
          notes: parsed.data.notes,
        })
        .where(eq(companyIncomes.id, target.id));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_INCOME_CREATED,
          entityType: "COMPANY_INCOME",
          entityId: parsed.data.incomePublicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            amountPaise,
            category: parsed.data.sourceName,
            transactionDate: parsed.data.incomeDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/company-finance");
    revalidatePath("/");

    return {
      ok: true,
      message: "Company income updated.",
      data: {
        income: {
          publicId: parsed.data.incomePublicId,
          sourceName: parsed.data.sourceName,
          amountPaise,
          incomeDate: parsed.data.incomeDate,
          description: parsed.data.description,
          notes: parsed.data.notes,
          createdAt: target.createdAt.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleError<{ income: CompanyIncomeItemDto }>(error);
  }
}

export async function deleteCompanyIncomeAction(
  incomePublicId: string,
): Promise<CompanyFinanceActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!incomePublicId || incomePublicId.length !== 26) {
      return { ok: false, error: "Invalid income identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const rows = await db
      .select({
        id: companyIncomes.id,
        amountPaise: companyIncomes.amountPaise,
        sourceName: companyIncomes.sourceName,
        incomeDate: companyIncomes.incomeDate,
      })
      .from(companyIncomes)
      .where(eq(companyIncomes.publicId, incomePublicId))
      .limit(1);

    const target = rows[0];
    if (!target) {
      return { ok: false, error: "Company income not found." };
    }

    await db.transaction(async (tx) => {
      await tx.delete(companyIncomes).where(eq(companyIncomes.id, target.id));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_INCOME_VOIDED,
          entityType: "COMPANY_INCOME",
          entityId: incomePublicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            amountPaise: target.amountPaise,
            category: target.sourceName,
            transactionDate: target.incomeDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/company-finance");
    revalidatePath("/");

    return { ok: true, message: "Company income deleted." };
  } catch (error) {
    return handleError(error);
  }
}
