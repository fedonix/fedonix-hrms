import { and, eq, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { companyExpenses } from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  createCompanyExpenseSchema,
  isForbiddenSalaryExpenseCategory,
  voidCompanyExpenseSchema,
} from "@/lib/validators/company-finance";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { isValidCloudinaryAssetReference } from "@/server/cloudinary";
import {
  allocateNextCompanyExpenseCode,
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
 * Appends a company-wide operating expense (strictly separate from project expenses
 * and employee salaries) and atomically synchronizes 1:1 with `company_ledger_entries`.
 */
export async function createCompanyExpenseService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    expenseCode: string;
    ledgerEntryCode: string;
    amountPaise: number;
  }>
> {
  const parsed = createCompanyExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid company expense details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  if (isForbiddenSalaryExpenseCategory(data.category)) {
    return {
      ok: false,
      error:
        "Employee salaries must be recorded in Salary Management (/finance/salaries) to prevent double-counting.",
      fieldErrors: {
        category:
          "Record employee salaries in Salary Management instead of Company Expenses.",
      },
    };
  }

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
    return { ok: false, error: msg, fieldErrors: { amountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const accountRes = await resolveActiveAccountForTransactionTx(tx, {
        accountPublicId: data.accountPublicId,
        paymentMethod: data.paymentMethod,
        actorUserId: actor.id,
      });
      if (!accountRes.ok) {
        return { ok: false as const, error: accountRes.error };
      }
      const account = accountRes.account;

      const expenseCode = await allocateNextCompanyExpenseCode(tx);
      const insertRes = await tx.insert(companyExpenses).values({
        publicId,
        expenseCode,
        category: data.category,
        amountPaise,
        expenseDate: data.expenseDate,
        description: data.description,
        vendorName: data.vendorName,
        paymentMethod: data.paymentMethod,
        accountId: account.id,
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
        sourceType: "COMPANY_EXPENSE",
        sourceId: expenseId,
        sourcePublicId: publicId,
        sourceCode: expenseCode,
        entryRole: "PRIMARY",
        category: data.category,
        description: `${data.category} · ${data.description}`,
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
          action: AUDIT_ACTIONS.COMPANY_EXPENSE_CREATED,
          entityType: "COMPANY_EXPENSE",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            expenseCode,
            ledgerEntryCode: ledgerEntry.entryCode,
            accountCode: account.accountCode,
            accountName: account.name,
            category: data.category,
            amountPaise,
            expenseDate: data.expenseDate,
            paymentMethod: data.paymentMethod,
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
        message: `Company expense ${expenseCode} recorded.`,
        data: {
          publicId,
          expenseCode,
          ledgerEntryCode: ledgerEntry.entryCode,
          amountPaise,
        },
      };
    });
  });
}

/**
 * Transactionally voids an erroneous company operating expense and appends a
 * compensating INFLOW reversal entry on the actual IST void date (Decision 3).
 */
export async function voidCompanyExpenseService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; expenseCode: string }>> {
  const parsed = voidCompanyExpenseSchema.safeParse(input);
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
      const rows = await tx
        .select()
        .from(companyExpenses)
        .where(eq(companyExpenses.publicId, data.expensePublicId))
        .for("update");

      const expense = rows[0];
      if (!expense) {
        return { ok: false as const, error: "Company expense record not found." };
      }
      if (expense.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Company expense ${expense.expenseCode} has already been voided.`,
        };
      }

      const updateRes = await tx
        .update(companyExpenses)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(companyExpenses.id, expense.id),
            isNull(companyExpenses.voidedAt),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Company expense ${expense.expenseCode} has already been voided.`,
        };
      }

      const reversal = await postReversalLedgerEntryTx(tx, {
        sourceType: "COMPANY_EXPENSE",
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
          action: AUDIT_ACTIONS.COMPANY_EXPENSE_VOIDED,
          entityType: "COMPANY_EXPENSE",
          entityId: expense.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            expenseCode: expense.expenseCode,
            ledgerEntryCode: reversal?.entryCode,
            reversesEntryCode: reversal?.reversesEntryCode,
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
        message: `Company expense ${expense.expenseCode} voided and reversed.`,
        data: {
          publicId: expense.publicId,
          expenseCode: expense.expenseCode,
        },
      };
    }),
  );
}
