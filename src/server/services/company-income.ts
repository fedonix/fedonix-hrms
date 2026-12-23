import { and, eq, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { companyOtherIncomes } from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  createCompanyOtherIncomeSchema,
  voidCompanyOtherIncomeSchema,
} from "@/lib/validators/company-finance";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { isValidCloudinaryAssetReference } from "@/server/cloudinary";
import {
  allocateNextCompanyIncomeCode,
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
 * Appends a non-project company receipt (non-project services, vendor refunds,
 * commissions, bank interest) and atomically synchronizes 1:1 with `company_ledger_entries`.
 * Project payments must continue to originate strictly from `project_payments`.
 */
export async function createCompanyOtherIncomeService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    incomeCode: string;
    ledgerEntryCode: string;
    amountPaise: number;
  }>
> {
  const parsed = createCompanyOtherIncomeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid income details.",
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
      error instanceof Error ? error.message : "Invalid income amount.";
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

      const incomeCode = await allocateNextCompanyIncomeCode(tx);
      const insertRes = await tx.insert(companyOtherIncomes).values({
        publicId,
        incomeCode,
        incomeType: data.incomeType,
        category: data.category,
        amountPaise,
        receiptDate: data.receiptDate,
        description: data.description,
        payerName: data.payerName,
        paymentMethod: data.paymentMethod,
        accountId: account.id,
        referenceNumber: data.referenceNumber,
        notes: data.notes,
        receiptUrl: data.receiptUrl,
        receiptPublicId: data.receiptPublicId,
        recordedByUserId: actor.id,
      });
      const incomeId = getInsertId(insertRes);

      const ledgerEntry = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.receiptDate,
        direction: "INFLOW",
        amountPaise,
        sourceType: "OTHER_INCOME",
        sourceId: incomeId,
        sourcePublicId: publicId,
        sourceCode: incomeCode,
        entryRole: "PRIMARY",
        category: data.category,
        description: `${data.category} · ${data.description}`,
        counterpartyName: data.payerName,
        paymentMethod: data.paymentMethod,
        referenceNumber: data.referenceNumber,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_INCOME_CREATED,
          entityType: "OTHER_INCOME",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            incomeCode,
            ledgerEntryCode: ledgerEntry.entryCode,
            accountCode: account.accountCode,
            accountName: account.name,
            incomeType: data.incomeType,
            category: data.category,
            amountPaise,
            receiptDate: data.receiptDate,
            paymentMethod: data.paymentMethod,
            payerName: data.payerName,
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
        message: `Company receipt ${incomeCode} recorded.`,
        data: {
          publicId,
          incomeCode,
          ledgerEntryCode: ledgerEntry.entryCode,
          amountPaise,
        },
      };
    });
  });
}

/**
 * Transactionally voids an erroneous other-income record and appends a
 * compensating OUTFLOW reversal entry on the actual IST void date (Decision 3).
 */
export async function voidCompanyOtherIncomeService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; incomeCode: string }>> {
  const parsed = voidCompanyOtherIncomeSchema.safeParse(input);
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
        .from(companyOtherIncomes)
        .where(eq(companyOtherIncomes.publicId, data.incomePublicId))
        .for("update");

      const income = rows[0];
      if (!income) {
        return { ok: false as const, error: "Income record not found." };
      }
      if (income.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Income ${income.incomeCode} has already been voided.`,
        };
      }

      const updateRes = await tx
        .update(companyOtherIncomes)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(companyOtherIncomes.id, income.id),
            isNull(companyOtherIncomes.voidedAt),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Income ${income.incomeCode} has already been voided.`,
        };
      }

      const reversal = await postReversalLedgerEntryTx(tx, {
        sourceType: "OTHER_INCOME",
        sourceId: income.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.COMPANY_INCOME_VOIDED,
          entityType: "OTHER_INCOME",
          entityId: income.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            incomeCode: income.incomeCode,
            ledgerEntryCode: reversal?.entryCode,
            reversesEntryCode: reversal?.reversesEntryCode,
            incomeType: income.incomeType,
            category: income.category,
            amountPaise: Number(income.amountPaise),
            receiptDate: income.receiptDate,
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
        message: `Company receipt ${income.incomeCode} voided and reversed.`,
        data: {
          publicId: income.publicId,
          incomeCode: income.incomeCode,
        },
      };
    }),
  );
}
