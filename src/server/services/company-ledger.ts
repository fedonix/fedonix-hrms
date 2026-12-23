import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  companyLedgerEntries,
  financialAccounts,
  projectExpenses,
  projectPayments,
  projects,
  systemSettings,
  type FinancialAccountType,
  type LedgerEntryDirection,
  type LedgerEntryRole,
  type LedgerSourceType,
  type PaymentMethod,
} from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  writeAuditLog,
  type AuditDbExecutor,
  type AuditLogInput,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { SETTING_KEYS } from "@/server/bootstrap";
import {
  allocateNextFinancialAccountCode,
  allocateNextLedgerEntryCode,
  runWithSequenceRetry,
  type SequenceTransaction,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

export const DEFAULT_BANK_ACCOUNT_NAME = "Primary Bank Account";
export const DEFAULT_CASH_ACCOUNT_NAME = "Company Cash Drawer";

export interface ResolvedAccountRow {
  id: number;
  publicId: string;
  accountCode: string;
  name: string;
  accountType: FinancialAccountType;
  status: "ACTIVE" | "ARCHIVED";
  isDefaultBank: boolean;
  isDefaultCash: boolean;
}

export interface CompanyFinanceServiceOptions {
  now?: Date;
  auditWriterOverride?: (
    input: AuditLogInput,
    tx: AuditDbExecutor,
  ) => Promise<string>;
}

/**
 * Extracts `insertId` cleanly from mysql2/Drizzle insert result.
 */
export function getInsertId(result: unknown): number {
  if (Array.isArray(result) && result[0] && typeof result[0] === "object") {
    return Number((result[0] as { insertId?: number }).insertId ?? 0);
  }
  if (result && typeof result === "object") {
    return Number((result as { insertId?: number }).insertId ?? 0);
  }
  return 0;
}

/**
 * Extracts `affectedRows` cleanly from mysql2/Drizzle update result.
 */
export function getAffectedRows(result: unknown): number {
  if (Array.isArray(result) && result[0] && typeof result[0] === "object") {
    return Number((result[0] as { affectedRows?: number }).affectedRows ?? 0);
  }
  if (result && typeof result === "object") {
    return Number((result as { affectedRows?: number }).affectedRows ?? 0);
  }
  return 0;
}

/**
 * Idempotently guarantees the two approved default financial accounts exist:
 * 1. Primary Bank Account (BANK, isDefaultBank = true)
 * 2. Company Cash Drawer (CASH, isDefaultCash = true)
 */
export async function ensureDefaultFinancialAccountsTx(
  tx: SequenceTransaction,
  actorUserId?: number | null,
): Promise<{
  defaultBank: ResolvedAccountRow;
  defaultCash: ResolvedAccountRow;
}> {
  const existing = await tx
    .select({
      id: financialAccounts.id,
      publicId: financialAccounts.publicId,
      accountCode: financialAccounts.accountCode,
      name: financialAccounts.name,
      accountType: financialAccounts.accountType,
      status: financialAccounts.status,
      isDefaultBank: financialAccounts.isDefaultBank,
      isDefaultCash: financialAccounts.isDefaultCash,
    })
    .from(financialAccounts)
    .orderBy(asc(financialAccounts.id));

  let defaultBank =
    existing.find((a) => a.isDefaultBank) ??
    existing.find((a) => a.accountType === "BANK" && a.status === "ACTIVE");

  if (!defaultBank) {
    const publicId = ulid();
    const accountCode = await allocateNextFinancialAccountCode(tx);
    const insertRes = await tx.insert(financialAccounts).values({
      publicId,
      accountCode,
      name: DEFAULT_BANK_ACCOUNT_NAME,
      accountType: "BANK",
      isDefaultBank: true,
      isDefaultCash: false,
      status: "ACTIVE",
      notes: "Default company bank account for non-cash receipts and payouts.",
      createdByUserId: actorUserId ?? null,
      updatedByUserId: actorUserId ?? null,
    });
    defaultBank = {
      id: getInsertId(insertRes),
      publicId,
      accountCode,
      name: DEFAULT_BANK_ACCOUNT_NAME,
      accountType: "BANK",
      status: "ACTIVE",
      isDefaultBank: true,
      isDefaultCash: false,
    };
  }

  let defaultCash =
    existing.find((a) => a.isDefaultCash) ??
    existing.find((a) => a.accountType === "CASH" && a.status === "ACTIVE");

  if (!defaultCash) {
    const publicId = ulid();
    const accountCode = await allocateNextFinancialAccountCode(tx);
    const insertRes = await tx.insert(financialAccounts).values({
      publicId,
      accountCode,
      name: DEFAULT_CASH_ACCOUNT_NAME,
      accountType: "CASH",
      isDefaultBank: false,
      isDefaultCash: true,
      status: "ACTIVE",
      notes: "Default company physical cash drawer.",
      createdByUserId: actorUserId ?? null,
      updatedByUserId: actorUserId ?? null,
    });
    defaultCash = {
      id: getInsertId(insertRes),
      publicId,
      accountCode,
      name: DEFAULT_CASH_ACCOUNT_NAME,
      accountType: "CASH",
      status: "ACTIVE",
      isDefaultBank: false,
      isDefaultCash: true,
    };
  }

  return { defaultBank, defaultCash };
}

/**
 * Resolves the active financial account for any new financial transaction:
 * - If `accountPublicId` is explicitly supplied, locks & asserts it exists and is ACTIVE.
 * - Otherwise applies Approved Decision 6 defaults:
 *     CASH -> Company Cash Drawer
 *     UPI / BANK_TRANSFER / CARD / CHEQUE / OTHER -> Primary Bank Account
 */
export async function resolveActiveAccountForTransactionTx(
  tx: SequenceTransaction,
  params: {
    accountPublicId?: string | null;
    paymentMethod?: PaymentMethod | null;
    actorUserId?: number | null;
  },
): Promise<
  { ok: true; account: ResolvedAccountRow } | { ok: false; error: string }
> {
  const { defaultBank, defaultCash } = await ensureDefaultFinancialAccountsTx(
    tx,
    params.actorUserId,
  );

  if (params.accountPublicId) {
    const rows = await tx
      .select({
        id: financialAccounts.id,
        publicId: financialAccounts.publicId,
        accountCode: financialAccounts.accountCode,
        name: financialAccounts.name,
        accountType: financialAccounts.accountType,
        status: financialAccounts.status,
        isDefaultBank: financialAccounts.isDefaultBank,
        isDefaultCash: financialAccounts.isDefaultCash,
      })
      .from(financialAccounts)
      .where(eq(financialAccounts.publicId, params.accountPublicId))
      .for("update");

    const account = rows[0];
    if (!account) {
      return { ok: false, error: "Selected financial account not found." };
    }
    if (account.status !== "ACTIVE") {
      return {
        ok: false,
        error: `Account "${account.name}" is archived and cannot accept new transactions.`,
      };
    }
    return { ok: true, account };
  }

  const preferred =
    params.paymentMethod === "CASH" ? defaultCash : defaultBank;
  if (preferred.status === "ACTIVE") {
    return { ok: true, account: preferred };
  }

  // Fallback to any active account matching type if default was archived
  const fallbackRows = await tx
    .select({
      id: financialAccounts.id,
      publicId: financialAccounts.publicId,
      accountCode: financialAccounts.accountCode,
      name: financialAccounts.name,
      accountType: financialAccounts.accountType,
      status: financialAccounts.status,
      isDefaultBank: financialAccounts.isDefaultBank,
      isDefaultCash: financialAccounts.isDefaultCash,
    })
    .from(financialAccounts)
    .where(eq(financialAccounts.status, "ACTIVE"))
    .orderBy(asc(financialAccounts.id))
    .limit(1);

  if (!fallbackRows[0]) {
    return {
      ok: false,
      error: "No active financial account is available. Restore or create an account first.",
    };
  }

  return { ok: true, account: fallbackRows[0] };
}

export interface PostLedgerEntryParams {
  accountId: number | null;
  entryDate: string;
  direction: LedgerEntryDirection;
  /** Non-negative paise magnitude (0 allowed ONLY for explicit ₹0.00 OPENING_BALANCE). */
  amountPaise: number;
  sourceType: LedgerSourceType;
  sourceId: number | null;
  sourcePublicId: string | null;
  sourceCode: string | null;
  entryRole?: LedgerEntryRole;
  reversesEntryId?: number | null;
  projectId?: number | null;
  category?: string | null;
  description: string;
  counterpartyName?: string | null;
  paymentMethod?: PaymentMethod | null;
  referenceNumber?: string | null;
  reason?: string | null;
  recordedByUserId: number | null;
}

export interface PostedLedgerEntryResult {
  id: number;
  publicId: string;
  entryCode: string;
  signedAmountPaise: number;
}

/**
 * Appends one immutable row to `company_ledger_entries` inside the caller's transaction.
 * Protected by database-level UNIQUE(source_type, source_id, entry_role).
 */
export async function postLedgerEntryTx(
  tx: SequenceTransaction,
  params: PostLedgerEntryParams,
): Promise<PostedLedgerEntryResult> {
  if (
    !Number.isSafeInteger(params.amountPaise) ||
    params.amountPaise < 0 ||
    (params.amountPaise === 0 && params.sourceType !== "OPENING_BALANCE")
  ) {
    throw new Error("Invalid ledger entry amount in paise.");
  }

  const publicId = ulid();
  const entryCode = await allocateNextLedgerEntryCode(tx);
  const signedAmountPaise =
    params.amountPaise === 0
      ? 0
      : params.direction === "INFLOW"
        ? params.amountPaise
        : -params.amountPaise;

  const res = await tx.insert(companyLedgerEntries).values({
    publicId,
    entryCode,
    accountId: params.accountId,
    entryDate: params.entryDate,
    direction: params.direction,
    amountPaise: params.amountPaise,
    signedAmountPaise,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    sourcePublicId: params.sourcePublicId,
    sourceCode: params.sourceCode,
    entryRole: params.entryRole ?? "PRIMARY",
    reversesEntryId: params.reversesEntryId ?? null,
    projectId: params.projectId ?? null,
    category: params.category ?? null,
    description: params.description.slice(0, 500),
    counterpartyName: params.counterpartyName
      ? params.counterpartyName.slice(0, 160)
      : null,
    paymentMethod: params.paymentMethod ?? null,
    referenceNumber: params.referenceNumber
      ? params.referenceNumber.slice(0, 120)
      : null,
    reason: params.reason ? params.reason.slice(0, 500) : null,
    recordedByUserId: params.recordedByUserId,
  });

  return {
    id: getInsertId(res),
    publicId,
    entryCode,
    signedAmountPaise,
  };
}

/**
 * Appends a compensating immutable reversal row to `company_ledger_entries` on the
 * actual IST void date (Approved Decision 3), preserving the original entry untouched.
 */
export async function postReversalLedgerEntryTx(
  tx: SequenceTransaction,
  params: {
    sourceType: LedgerSourceType;
    sourceId: number;
    reversalDate: string;
    voidReason: string;
    recordedByUserId: number | null;
    targetPrimaryRole?: LedgerEntryRole;
    reversalRole?: LedgerEntryRole;
  },
): Promise<{
  id: number;
  publicId: string;
  entryCode: string;
  reversesEntryCode: string;
  signedAmountPaise: number;
} | null> {
  const targetRole = params.targetPrimaryRole ?? "PRIMARY";
  const reversalRole = params.reversalRole ?? "REVERSAL";

  const primaryRows = await tx
    .select()
    .from(companyLedgerEntries)
    .where(
      and(
        eq(companyLedgerEntries.sourceType, params.sourceType),
        eq(companyLedgerEntries.sourceId, params.sourceId),
        eq(companyLedgerEntries.entryRole, targetRole),
      ),
    )
    .for("update");

  const primary = primaryRows[0];
  if (!primary) {
    return null;
  }

  const oppositeDirection: LedgerEntryDirection =
    primary.direction === "INFLOW" ? "OUTFLOW" : "INFLOW";
  const amountPaise = Math.abs(Number(primary.amountPaise));
  const descPrefix = primary.sourceCode
    ? `Reversal of ${primary.entryCode} (${primary.sourceCode})`
    : `Reversal of ${primary.entryCode}`;

  const posted = await postLedgerEntryTx(tx, {
    accountId: primary.accountId,
    entryDate: params.reversalDate,
    direction: oppositeDirection,
    amountPaise,
    sourceType: primary.sourceType,
    sourceId: primary.sourceId,
    sourcePublicId: primary.sourcePublicId,
    sourceCode: primary.sourceCode,
    entryRole: reversalRole,
    reversesEntryId: primary.id,
    projectId: primary.projectId,
    category: primary.category,
    description: `${descPrefix}: ${primary.description}`.slice(0, 500),
    counterpartyName: primary.counterpartyName,
    paymentMethod: primary.paymentMethod,
    referenceNumber: primary.referenceNumber,
    reason: params.voidReason,
    recordedByUserId: params.recordedByUserId,
  });

  return {
    ...posted,
    reversesEntryCode: primary.entryCode,
  };
}

/**
 * Idempotent bootstrap & historical synchronization helper:
 * 1. Ensures the two default accounts (Primary Bank Account + Company Cash Drawer) exist.
 * 2. Safely migrates any existing non-zero Phase 1 `system_settings.company_opening_balance`
 *    into an immutable `OPENING_BALANCE` ledger entry on Primary Bank Account (once only).
 * 3. Synchronizes any historical Phase 4 active `project_payments` / `project_expenses`
 *    missing from `company_ledger_entries` WITHOUT inventing unknown accounts
 *    (preserves `account_id = NULL` until reconciled by a user).
 */
export async function syncDefaultAccountsAndHistoricalLedgerService(
  actor: ServiceActor | null,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    migratedOpeningBalance: boolean;
    syncedProjectPayments: number;
    syncedProjectExpenses: number;
  }>
> {
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;
  const now = options?.now ?? new Date();

  const data = await runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const { defaultBank } = await ensureDefaultFinancialAccountsTx(
        tx,
        actor?.id ?? null,
      );

      let migratedOpeningBalance = false;

      // 1. Check if any OPENING_BALANCE entry already exists in the ledger
      const existingOpening = await tx
        .select({ id: companyLedgerEntries.id })
        .from(companyLedgerEntries)
        .where(eq(companyLedgerEntries.sourceType, "OPENING_BALANCE"))
        .limit(1);

      if (existingOpening.length === 0) {
        const settingRows = await tx
          .select({ val: systemSettings.settingValueJson })
          .from(systemSettings)
          .where(
            eq(systemSettings.settingKey, SETTING_KEYS.COMPANY_OPENING_BALANCE),
          )
          .limit(1);

        const val = settingRows[0]?.val;
        const legacyPaise =
          typeof val?.amountPaise === "number" &&
          Number.isSafeInteger(val.amountPaise)
            ? val.amountPaise
            : 0;

        if (legacyPaise > 0) {
          const effectiveDate =
            typeof val?.effectiveDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(val.effectiveDate)
              ? val.effectiveDate
              : getCurrentBusinessDate(now);
          const description =
            typeof val?.description === "string" &&
            val.description.trim().length > 0
              ? val.description.trim()
              : "Migrated Phase 1 company opening cash balance.";

          const posted = await postLedgerEntryTx(tx, {
            accountId: defaultBank.id,
            entryDate: effectiveDate,
            direction: "INFLOW",
            amountPaise: legacyPaise,
            sourceType: "OPENING_BALANCE",
            sourceId: defaultBank.id,
            sourcePublicId: defaultBank.publicId,
            sourceCode: defaultBank.accountCode,
            entryRole: "PRIMARY",
            category: "Opening Balance",
            description,
            recordedByUserId: actor?.id ?? null,
          });

          await auditWriter(
            {
              actorUserId: actor?.id ?? null,
              actorUsername: actor?.username ?? "system",
              actorRole: actor?.role ?? null,
              action: AUDIT_ACTIONS.OPENING_BALANCE_RECORDED,
              entityType: "FINANCIAL_ACCOUNT",
              entityId: defaultBank.publicId,
              metadata: buildSafeCompanyFinanceAuditMetadata({
                accountCode: defaultBank.accountCode,
                accountName: defaultBank.name,
                ledgerEntryCode: posted.entryCode,
                amountPaise: legacyPaise,
                effectiveDate,
                reason: "Migrated from Phase 1 system_settings",
              }),
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
            },
            tx,
          );
          migratedOpeningBalance = true;
        }
      }

      // 2. Sync any historical active project_payments not yet in company_ledger_entries
      // Strictly preserve row.accountId ?? null (never invent unknown historical account!)
      const unpostedPayments = await tx
        .select({
          id: projectPayments.id,
          publicId: projectPayments.publicId,
          paymentCode: projectPayments.paymentCode,
          projectId: projectPayments.projectId,
          accountId: projectPayments.accountId,
          paymentType: projectPayments.paymentType,
          amountPaise: projectPayments.amountPaise,
          paymentDate: projectPayments.paymentDate,
          paymentMethod: projectPayments.paymentMethod,
          referenceNumber: projectPayments.referenceNumber,
          description: projectPayments.description,
          recordedByUserId: projectPayments.recordedByUserId,
          projectCode: projects.projectCode,
          projectName: projects.name,
        })
        .from(projectPayments)
        .innerJoin(projects, eq(projectPayments.projectId, projects.id))
        .where(
          and(
            isNull(projectPayments.voidedAt),
            sql`NOT EXISTS (
              SELECT 1 FROM \`company_ledger_entries\` cle
              WHERE cle.\`source_type\` = 'PROJECT_PAYMENT'
                AND cle.\`source_id\` = ${projectPayments.id}
                AND cle.\`entry_role\` = 'PRIMARY'
            )`,
          ),
        )
        .orderBy(asc(projectPayments.paymentDate), asc(projectPayments.id));

      for (const p of unpostedPayments) {
        await postLedgerEntryTx(tx, {
          accountId: p.accountId ?? null,
          entryDate: p.paymentDate,
          direction: "INFLOW",
          amountPaise: Number(p.amountPaise),
          sourceType: "PROJECT_PAYMENT",
          sourceId: p.id,
          sourcePublicId: p.publicId,
          sourceCode: p.paymentCode,
          entryRole: "PRIMARY",
          projectId: p.projectId,
          category: p.paymentType,
          description:
            p.description?.trim() ||
            `Project payment (${p.paymentType}) · ${p.projectCode}`,
          counterpartyName: p.projectName,
          paymentMethod: p.paymentMethod,
          referenceNumber: p.referenceNumber,
          recordedByUserId: p.recordedByUserId ?? actor?.id ?? null,
        });
      }

      // 3. Sync any historical active project_expenses not yet in company_ledger_entries
      const unpostedExpenses = await tx
        .select({
          id: projectExpenses.id,
          publicId: projectExpenses.publicId,
          expenseCode: projectExpenses.expenseCode,
          projectId: projectExpenses.projectId,
          accountId: projectExpenses.accountId,
          category: projectExpenses.category,
          amountPaise: projectExpenses.amountPaise,
          expenseDate: projectExpenses.expenseDate,
          description: projectExpenses.description,
          vendorName: projectExpenses.vendorName,
          paymentMethod: projectExpenses.paymentMethod,
          referenceNumber: projectExpenses.referenceNumber,
          recordedByUserId: projectExpenses.recordedByUserId,
          projectCode: projects.projectCode,
        })
        .from(projectExpenses)
        .innerJoin(projects, eq(projectExpenses.projectId, projects.id))
        .where(
          and(
            isNull(projectExpenses.voidedAt),
            sql`NOT EXISTS (
              SELECT 1 FROM \`company_ledger_entries\` cle
              WHERE cle.\`source_type\` = 'PROJECT_EXPENSE'
                AND cle.\`source_id\` = ${projectExpenses.id}
                AND cle.\`entry_role\` = 'PRIMARY'
            )`,
          ),
        )
        .orderBy(asc(projectExpenses.expenseDate), asc(projectExpenses.id));

      for (const e of unpostedExpenses) {
        await postLedgerEntryTx(tx, {
          accountId: e.accountId ?? null,
          entryDate: e.expenseDate,
          direction: "OUTFLOW",
          amountPaise: Number(e.amountPaise),
          sourceType: "PROJECT_EXPENSE",
          sourceId: e.id,
          sourcePublicId: e.publicId,
          sourceCode: e.expenseCode,
          entryRole: "PRIMARY",
          projectId: e.projectId,
          category: e.category,
          description: `${e.projectCode} · ${e.description}`,
          counterpartyName: e.vendorName,
          paymentMethod: e.paymentMethod,
          referenceNumber: e.referenceNumber,
          recordedByUserId: e.recordedByUserId ?? actor?.id ?? null,
        });
      }

      return {
        migratedOpeningBalance,
        syncedProjectPayments: unpostedPayments.length,
        syncedProjectExpenses: unpostedExpenses.length,
      };
    }),
  );

  return {
    ok: true,
    message: "Default accounts and historical ledger synchronized.",
    data,
  };
}
