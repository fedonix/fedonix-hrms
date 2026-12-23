import { and, eq, isNull } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  accountTransfers,
  companyLedgerEntries,
  financialAccounts,
  projectExpenses,
  projectPayments,
} from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import { parseInrToPaise, parseSignedInrDeltaToPaise } from "@/lib/money";
import {
  adjustOpeningBalanceSchema,
  createAccountTransferSchema,
  createFinancialAccountSchema,
  reconcileHistoricalLedgerAccountSchema,
  recordOpeningBalanceSchema,
  toggleFinancialAccountStatusSchema,
  updateFinancialAccountSchema,
  voidAccountTransferSchema,
} from "@/lib/validators/company-finance";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextAccountTransferCode,
  allocateNextFinancialAccountCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";
import {
  ensureDefaultFinancialAccountsTx,
  getAffectedRows,
  getInsertId,
  postLedgerEntryTx,
  postReversalLedgerEntryTx,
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
 * Creates a new company financial account (BANK, CASH, or UPI).
 */
export async function createFinancialAccountService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    accountCode: string;
    name: string;
  }>
> {
  const parsed = createFinancialAccountSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid account details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      await ensureDefaultFinancialAccountsTx(tx, actor.id);
      const accountCode = await allocateNextFinancialAccountCode(tx);

      await tx.insert(financialAccounts).values({
        publicId,
        accountCode,
        name: data.name,
        accountType: data.accountType,
        institutionName: data.institutionName,
        accountMask: data.accountMask,
        isDefaultBank: false,
        isDefaultCash: false,
        status: "ACTIVE",
        notes: data.notes,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.FINANCIAL_ACCOUNT_CREATED,
          entityType: "FINANCIAL_ACCOUNT",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            accountCode,
            accountName: data.name,
            accountType: data.accountType,
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Account ${accountCode} (${data.name}) created.`,
        data: { publicId, accountCode, name: data.name },
      };
    });
  });
}

/**
 * Updates metadata of a financial account (never alters ledger history).
 */
export async function updateFinancialAccountService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; accountCode: string }>> {
  const parsed = updateFinancialAccountSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid account update.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, data.accountPublicId))
        .for("update");

      const account = rows[0];
      if (!account) {
        return { ok: false as const, error: "Financial account not found." };
      }

      await tx
        .update(financialAccounts)
        .set({
          name: data.name,
          institutionName: data.institutionName,
          accountMask: data.accountMask,
          notes: data.notes,
          updatedByUserId: actor.id,
        })
        .where(eq(financialAccounts.id, account.id));

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.FINANCIAL_ACCOUNT_UPDATED,
          entityType: "FINANCIAL_ACCOUNT",
          entityId: account.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            accountCode: account.accountCode,
            accountName: data.name,
            accountType: account.accountType,
            hasNotes: Boolean(data.notes),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Account ${account.accountCode} updated.`,
        data: { publicId: account.publicId, accountCode: account.accountCode },
      };
    }),
  );
}

/**
 * Archives or restores a financial account. Default Primary Bank and Cash Drawer
 * accounts cannot be archived so defaults always remain resolvable.
 */
export async function toggleFinancialAccountStatusService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; status: "ACTIVE" | "ARCHIVED" }>> {
  const parsed = toggleFinancialAccountStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid account status update.",
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;
  const now = options?.now ?? new Date();

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, data.accountPublicId))
        .for("update");

      const account = rows[0];
      if (!account) {
        return { ok: false as const, error: "Financial account not found." };
      }

      if (
        data.status === "ARCHIVED" &&
        (account.isDefaultBank || account.isDefaultCash)
      ) {
        return {
          ok: false as const,
          error:
            "Default company accounts (Primary Bank Account and Company Cash Drawer) cannot be archived.",
        };
      }

      await tx
        .update(financialAccounts)
        .set({
          status: data.status,
          archivedAt: data.status === "ARCHIVED" ? now : null,
          updatedByUserId: actor.id,
        })
        .where(eq(financialAccounts.id, account.id));

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action:
            data.status === "ARCHIVED"
              ? AUDIT_ACTIONS.FINANCIAL_ACCOUNT_ARCHIVED
              : AUDIT_ACTIONS.FINANCIAL_ACCOUNT_RESTORED,
          entityType: "FINANCIAL_ACCOUNT",
          entityId: account.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            accountCode: account.accountCode,
            accountName: account.name,
            accountStatus: data.status,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message:
          data.status === "ARCHIVED"
            ? `Account ${account.accountCode} archived.`
            : `Account ${account.accountCode} restored.`,
        data: { publicId: account.publicId, status: data.status },
      };
    }),
  );
}

/**
 * Records the immutable initial opening balance for a financial account.
 * Explicitly allows ₹0.00 (distinguishing configured ₹0.00 from unconfigured).
 * Enforces at most one PRIMARY OPENING_BALANCE per account; corrections must use
 * `adjustAccountOpeningBalanceService`.
 */
export async function recordAccountOpeningBalanceService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    ledgerEntryPublicId: string;
    ledgerEntryCode: string;
    amountPaise: number;
  }>
> {
  const parsed = recordOpeningBalanceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid opening balance details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: true });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid opening balance amount.";
    return { ok: false, error: msg, fieldErrors: { amountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const accountRows = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, data.accountPublicId))
        .for("update");

      const account = accountRows[0];
      if (!account) {
        return { ok: false as const, error: "Financial account not found." };
      }

      if (account.status !== "ACTIVE") {
        return {
          ok: false as const,
          error:
            "Archived accounts cannot receive a new opening balance. Restore the account first.",
        };
      }

      const existing = await tx
        .select({
          id: companyLedgerEntries.id,
          entryCode: companyLedgerEntries.entryCode,
        })
        .from(companyLedgerEntries)
        .where(
          and(
            eq(companyLedgerEntries.sourceType, "OPENING_BALANCE"),
            eq(companyLedgerEntries.sourceId, account.id),
            eq(companyLedgerEntries.entryRole, "PRIMARY"),
          ),
        )
        .for("update");

      if (existing[0]) {
        return {
          ok: false as const,
          error: `Opening balance (${existing[0].entryCode}) is already recorded for "${account.name}". Use an Opening Balance Adjustment to make a non-destructive correction.`,
        };
      }

      const posted = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.effectiveDate,
        direction: "INFLOW",
        amountPaise,
        sourceType: "OPENING_BALANCE",
        sourceId: account.id,
        sourcePublicId: account.publicId,
        sourceCode: account.accountCode,
        entryRole: "PRIMARY",
        category: "Opening Balance",
        description: data.description,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.OPENING_BALANCE_RECORDED,
          entityType: "FINANCIAL_ACCOUNT",
          entityId: account.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            accountCode: account.accountCode,
            accountName: account.name,
            ledgerEntryCode: posted.entryCode,
            amountPaise,
            effectiveDate: data.effectiveDate,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Opening balance ${posted.entryCode} recorded for ${account.name}.`,
        data: {
          ledgerEntryPublicId: posted.publicId,
          ledgerEntryCode: posted.entryCode,
          amountPaise,
        },
      };
    }),
  );
}

/**
 * Posts an immutable positive or negative opening balance adjustment entry with a
 * mandatory reason. Never edits or deletes the original opening balance entry.
 */
export async function adjustAccountOpeningBalanceService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    ledgerEntryPublicId: string;
    ledgerEntryCode: string;
    deltaPaise: number;
  }>
> {
  const parsed = adjustOpeningBalanceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Invalid opening balance adjustment.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let deltaPaise: number;
  try {
    deltaPaise = parseSignedInrDeltaToPaise(data.deltaAmountInr);
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid adjustment delta.";
    return { ok: false, error: msg, fieldErrors: { deltaAmountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const accountRows = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, data.accountPublicId))
        .for("update");

      const account = accountRows[0];
      if (!account) {
        return { ok: false as const, error: "Financial account not found." };
      }

      if (account.status !== "ACTIVE") {
        return {
          ok: false as const,
          error: "Archived accounts cannot accept opening balance adjustments.",
        };
      }

      const initialOpening = await tx
        .select({ id: companyLedgerEntries.id })
        .from(companyLedgerEntries)
        .where(
          and(
            eq(companyLedgerEntries.sourceType, "OPENING_BALANCE"),
            eq(companyLedgerEntries.sourceId, account.id),
            eq(companyLedgerEntries.entryRole, "PRIMARY"),
          ),
        )
        .limit(1);

      if (!initialOpening[0]) {
        return {
          ok: false as const,
          error: `Record an initial opening balance for "${account.name}" before posting adjustments.`,
        };
      }

      const direction = deltaPaise > 0 ? "INFLOW" : "OUTFLOW";
      const amountPaise = Math.abs(deltaPaise);

      const posted = await postLedgerEntryTx(tx, {
        accountId: account.id,
        entryDate: data.effectiveDate,
        direction,
        amountPaise,
        sourceType: "OPENING_BALANCE_ADJUSTMENT",
        sourceId: null, // Multiple immutable adjustments permitted per account
        sourcePublicId: account.publicId,
        sourceCode: account.accountCode,
        entryRole: "PRIMARY",
        category: "Opening Balance Adjustment",
        description:
          data.description ||
          `Opening balance adjustment for ${account.name}: ${data.reason}`,
        reason: data.reason,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.OPENING_BALANCE_ADJUSTED,
          entityType: "FINANCIAL_ACCOUNT",
          entityId: account.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            accountCode: account.accountCode,
            accountName: account.name,
            ledgerEntryCode: posted.entryCode,
            deltaPaise,
            effectiveDate: data.effectiveDate,
            reason: data.reason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Opening balance adjustment ${posted.entryCode} recorded.`,
        data: {
          ledgerEntryPublicId: posted.publicId,
          ledgerEntryCode: posted.entryCode,
          deltaPaise,
        },
      };
    }),
  );
}

/**
 * Reconciles a historical Phase 4 ledger entry whose `account_id` is strictly NULL
 * (unknown pre-Phase-5 account) by assigning an active account cleanly and logging an audit event.
 * Never overwrites an entry that already has an assigned account.
 */
export async function reconcileHistoricalLedgerAccountService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ ledgerEntryCode: string; accountCode: string }>> {
  const parsed = reconcileHistoricalLedgerAccountSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reconciliation request.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() =>
    db.transaction(async (tx) => {
      const accountRows = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, data.accountPublicId))
        .for("update");
      const account = accountRows[0];
      if (!account || account.status !== "ACTIVE") {
        return {
          ok: false as const,
          error: "Select an active financial account for reconciliation.",
        };
      }

      const ledgerRows = await tx
        .select()
        .from(companyLedgerEntries)
        .where(eq(companyLedgerEntries.publicId, data.ledgerEntryPublicId))
        .for("update");
      const entry = ledgerRows[0];
      if (!entry) {
        return { ok: false as const, error: "Ledger entry not found." };
      }
      if (entry.accountId !== null) {
        return {
          ok: false as const,
          error: `Ledger entry ${entry.entryCode} is already assigned to an account and cannot be overwritten.`,
        };
      }

      const updateRes = await tx
        .update(companyLedgerEntries)
        .set({ accountId: account.id })
        .where(
          and(
            eq(companyLedgerEntries.id, entry.id),
            isNull(companyLedgerEntries.accountId),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Ledger entry ${entry.entryCode} was already reconciled.`,
        };
      }

      // Keep the originating Phase 4 sub-ledger row aligned when unassigned
      if (entry.sourceType === "PROJECT_PAYMENT" && entry.sourceId) {
        await tx
          .update(projectPayments)
          .set({ accountId: account.id })
          .where(
            and(
              eq(projectPayments.id, entry.sourceId),
              isNull(projectPayments.accountId),
            ),
          );
      } else if (entry.sourceType === "PROJECT_EXPENSE" && entry.sourceId) {
        await tx
          .update(projectExpenses)
          .set({ accountId: account.id })
          .where(
            and(
              eq(projectExpenses.id, entry.sourceId),
              isNull(projectExpenses.accountId),
            ),
          );
      }

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.LEDGER_ACCOUNT_RECONCILED,
          entityType: "COMPANY_LEDGER",
          entityId: entry.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            ledgerEntryCode: entry.entryCode,
            sourceType: entry.sourceType,
            sourceCode: entry.sourceCode,
            accountCode: account.accountCode,
            accountName: account.name,
            reason: data.reason,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return {
        ok: true as const,
        message: `Assigned ${entry.entryCode} to ${account.name}.`,
        data: {
          ledgerEntryCode: entry.entryCode,
          accountCode: account.accountCode,
        },
      };
    }),
  );
}

/**
 * Records an internal transfer between two active accounts, posting 2 balanced
 * company_ledger_entries legs (TRANSFER_OUT -amt, TRANSFER_IN +amt) with zero
 * net impact on consolidated company cash.
 */
export async function createAccountTransferService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<
  ServiceResult<{
    publicId: string;
    transferCode: string;
    amountPaise: number;
  }>
> {
  const parsed = createAccountTransferSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid transfer details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  let amountPaise: number;
  try {
    amountPaise = parseInrToPaise(data.amountInr, { allowZero: false });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Invalid transfer amount.";
    return { ok: false, error: msg, fieldErrors: { amountInr: msg } };
  }

  const db = getDb();
  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  return runWithSequenceRetry(() => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      // Lock accounts in deterministic publicId order to avoid deadlocks
      const orderedIds = [
        data.fromAccountPublicId,
        data.toAccountPublicId,
      ].sort();
      const locked = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, orderedIds[0]!))
        .for("update");
      const lockedSecond = await tx
        .select()
        .from(financialAccounts)
        .where(eq(financialAccounts.publicId, orderedIds[1]!))
        .for("update");

      const allLocked = [...locked, ...lockedSecond];
      const fromAcc = allLocked.find(
        (a) => a.publicId === data.fromAccountPublicId,
      );
      const toAcc = allLocked.find(
        (a) => a.publicId === data.toAccountPublicId,
      );

      if (!fromAcc || !toAcc) {
        return {
          ok: false as const,
          error: "Source or destination account not found.",
        };
      }
      if (fromAcc.status !== "ACTIVE" || toAcc.status !== "ACTIVE") {
        return {
          ok: false as const,
          error: "Both source and destination accounts must be active.",
        };
      }

      const transferCode = await allocateNextAccountTransferCode(tx);
      const insertRes = await tx.insert(accountTransfers).values({
        publicId,
        transferCode,
        fromAccountId: fromAcc.id,
        toAccountId: toAcc.id,
        amountPaise,
        transferDate: data.transferDate,
        referenceNumber: data.referenceNumber,
        description: data.description,
        notes: data.notes,
        recordedByUserId: actor.id,
      });
      const transferId = getInsertId(insertRes);

      await postLedgerEntryTx(tx, {
        accountId: fromAcc.id,
        entryDate: data.transferDate,
        direction: "OUTFLOW",
        amountPaise,
        sourceType: "ACCOUNT_TRANSFER",
        sourceId: transferId,
        sourcePublicId: publicId,
        sourceCode: transferCode,
        entryRole: "TRANSFER_OUT",
        category: "Internal Transfer",
        description: `Transfer to ${toAcc.name}: ${data.description}`,
        counterpartyName: toAcc.name,
        referenceNumber: data.referenceNumber,
        recordedByUserId: actor.id,
      });

      await postLedgerEntryTx(tx, {
        accountId: toAcc.id,
        entryDate: data.transferDate,
        direction: "INFLOW",
        amountPaise,
        sourceType: "ACCOUNT_TRANSFER",
        sourceId: transferId,
        sourcePublicId: publicId,
        sourceCode: transferCode,
        entryRole: "TRANSFER_IN",
        category: "Internal Transfer",
        description: `Transfer from ${fromAcc.name}: ${data.description}`,
        counterpartyName: fromAcc.name,
        referenceNumber: data.referenceNumber,
        recordedByUserId: actor.id,
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.ACCOUNT_TRANSFER_CREATED,
          entityType: "ACCOUNT_TRANSFER",
          entityId: publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            transferCode,
            fromAccountCode: fromAcc.accountCode,
            toAccountCode: toAcc.accountCode,
            amountPaise,
            transferDate: data.transferDate,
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
        message: `Internal transfer ${transferCode} recorded.`,
        data: { publicId, transferCode, amountPaise },
      };
    });
  });
}

/**
 * Transactionally voids an active internal transfer and posts two balanced
 * reversal legs on the IST void date (Decision 3), keeping consolidated cash invariant.
 */
export async function voidAccountTransferService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: CompanyFinanceServiceOptions,
): Promise<ServiceResult<{ publicId: string; transferCode: string }>> {
  const parsed = voidAccountTransferSchema.safeParse(input);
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
        .from(accountTransfers)
        .where(eq(accountTransfers.publicId, data.transferPublicId))
        .for("update");

      const transfer = rows[0];
      if (!transfer) {
        return { ok: false as const, error: "Transfer record not found." };
      }
      if (transfer.voidedAt !== null) {
        return {
          ok: false as const,
          error: `Transfer ${transfer.transferCode} has already been voided.`,
        };
      }

      const updateRes = await tx
        .update(accountTransfers)
        .set({
          voidedAt: now,
          voidedByUserId: actor.id,
          voidReason: data.voidReason,
        })
        .where(
          and(
            eq(accountTransfers.id, transfer.id),
            isNull(accountTransfers.voidedAt),
          ),
        );

      if (getAffectedRows(updateRes) !== 1) {
        return {
          ok: false as const,
          error: `Transfer ${transfer.transferCode} has already been voided.`,
        };
      }

      await postReversalLedgerEntryTx(tx, {
        sourceType: "ACCOUNT_TRANSFER",
        sourceId: transfer.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
        targetPrimaryRole: "TRANSFER_OUT",
        reversalRole: "TRANSFER_REVERSAL_IN",
      });

      await postReversalLedgerEntryTx(tx, {
        sourceType: "ACCOUNT_TRANSFER",
        sourceId: transfer.id,
        reversalDate,
        voidReason: data.voidReason,
        recordedByUserId: actor.id,
        targetPrimaryRole: "TRANSFER_IN",
        reversalRole: "TRANSFER_REVERSAL_OUT",
      });

      await auditWriter(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.ACCOUNT_TRANSFER_VOIDED,
          entityType: "ACCOUNT_TRANSFER",
          entityId: transfer.publicId,
          metadata: buildSafeCompanyFinanceAuditMetadata({
            transferCode: transfer.transferCode,
            amountPaise: Number(transfer.amountPaise),
            transferDate: transfer.transferDate,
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
        message: `Transfer ${transfer.transferCode} voided and reversed.`,
        data: {
          publicId: transfer.publicId,
          transferCode: transfer.transferCode,
        },
      };
    }),
  );
}
