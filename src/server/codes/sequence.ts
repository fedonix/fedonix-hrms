import { eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { codeSequences } from "@/db/schema";
import { getCurrentBusinessYear } from "@/lib/dates";

export type SequenceTransaction = Parameters<
  Parameters<AppDatabase["transaction"]>[0]
>[0];

export const CLIENT_SEQUENCE_KEY = "CLIENT";
export const CREDENTIAL_SEQUENCE_KEY = "CREDENTIAL";
export const PAYMENT_SEQUENCE_KEY = "PAYMENT";
export const PROJECT_EXPENSE_SEQUENCE_KEY = "PROJECT_EXPENSE";

// Phase 5 — Company Finance, Cash Register, Refunds, Employees & Salaries
export const FIN_ACCOUNT_SEQUENCE_KEY = "FIN_ACCOUNT";
export const PROJECT_REFUND_SEQUENCE_KEY = "PROJECT_REFUND";
export const LEDGER_ENTRY_SEQUENCE_KEY = "LEDGER_ENTRY";
export const COMPANY_EXPENSE_SEQUENCE_KEY = "COMPANY_EXPENSE";
export const COMPANY_INCOME_SEQUENCE_KEY = "COMPANY_INCOME";
export const ACCOUNT_TRANSFER_SEQUENCE_KEY = "ACCOUNT_TRANSFER";
export const EMPLOYEE_SEQUENCE_KEY = "EMPLOYEE";
export const SALARY_PERIOD_SEQUENCE_KEY = "SALARY_PERIOD";
export const SALARY_PAYMENT_SEQUENCE_KEY = "SALARY_PAYMENT";

export function getProjectSequenceKey(year: number): string {
  return `PROJECT:${year}`;
}

export function formatClientCode(sequenceNumber: number): string {
  return `CL-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatProjectCode(year: number, sequenceNumber: number): string {
  return `FDX-${year}-${String(sequenceNumber).padStart(3, "0")}`;
}

export function formatCredentialCode(sequenceNumber: number): string {
  return `CRD-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatPaymentCode(sequenceNumber: number): string {
  return `PAY-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatProjectExpenseCode(sequenceNumber: number): string {
  return `PEX-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatFinancialAccountCode(sequenceNumber: number): string {
  return `ACC-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatProjectRefundCode(sequenceNumber: number): string {
  return `RFD-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatLedgerEntryCode(sequenceNumber: number): string {
  return `LDG-${String(sequenceNumber).padStart(6, "0")}`;
}

export function formatCompanyExpenseCode(sequenceNumber: number): string {
  return `CEX-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatCompanyIncomeCode(sequenceNumber: number): string {
  return `INC-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatAccountTransferCode(sequenceNumber: number): string {
  return `TRF-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatEmployeeCode(sequenceNumber: number): string {
  return `EMP-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatSalaryPeriodCode(sequenceNumber: number): string {
  return `SPR-${String(sequenceNumber).padStart(4, "0")}`;
}

export function formatSalaryPaymentCode(sequenceNumber: number): string {
  return `SAL-${String(sequenceNumber).padStart(4, "0")}`;
}

interface MySqlLikeError {
  code?: string;
  errno?: number;
  sqlState?: string;
  message?: string;
  cause?: unknown;
}

function unwrapDbError(error: unknown): MySqlLikeError {
  if (!error || typeof error !== "object") return {};
  const err = error as MySqlLikeError;
  if (err.cause && typeof err.cause === "object") {
    const cause = err.cause as MySqlLikeError;
    return {
      code: err.code ?? cause.code,
      errno: err.errno ?? cause.errno,
      sqlState: err.sqlState ?? cause.sqlState,
      message: `${err.message ?? ""} ${cause.message ?? ""}`.trim(),
    };
  }
  return err;
}

/**
 * Detects recognized transient TiDB/MySQL concurrency conflicts eligible for
 * bounded retry (deadlock, lock wait timeout, TiDB write conflict, or
 * duplicate-key race on sequence/code allocation).
 */
export function isRetryableTransactionError(error: unknown): boolean {
  const err = unwrapDbError(error);
  const code = err.code ?? "";
  const errno = err.errno;
  const sqlState = err.sqlState ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (
    code === "ER_LOCK_DEADLOCK" ||
    code === "ER_LOCK_WAIT_TIMEOUT" ||
    code === "ER_DUP_ENTRY"
  ) {
    // Only retry ER_DUP_ENTRY if it involves our sequence/code allocation constraints
    if (code === "ER_DUP_ENTRY") {
      return (
        msg.includes("code_sequences") ||
        msg.includes("uq_clients_client_code") ||
        msg.includes("uq_projects_project_code") ||
        msg.includes("uq_credentials_code") ||
        msg.includes("uq_project_payments_code") ||
        msg.includes("uq_project_expenses_code") ||
        msg.includes("uq_financial_accounts_code") ||
        msg.includes("uq_proj_pay_refunds_code") ||
        msg.includes("uq_company_ledger_code") ||
        msg.includes("uq_company_expenses_code") ||
        msg.includes("uq_company_other_incomes_code") ||
        msg.includes("uq_account_transfers_code") ||
        msg.includes("uq_employees_code") ||
        msg.includes("uq_salary_periods_code") ||
        msg.includes("uq_salary_payments_code") ||
        msg.includes("primary")
      );
    }
    return true;
  }

  // TiDB-specific transient conflict error codes:
  // 1205 lock wait timeout, 1213 deadlock, 8002/8028/9007 TiDB retryable write conflicts
  if (
    errno === 1205 ||
    errno === 1213 ||
    errno === 8002 ||
    errno === 8028 ||
    errno === 9007
  ) {
    return true;
  }

  if (sqlState === "40001") {
    return true;
  }

  if (
    msg.includes("write conflict") ||
    msg.includes("deadlock") ||
    msg.includes("lock wait timeout") ||
    msg.includes("try again later")
  ) {
    return true;
  }

  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a full DB transaction with bounded retries strictly for recognized
 * transient transaction-conflict errors. Never silently falls back.
 */
export async function runWithSequenceRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(options.maxAttempts ?? 5, 10));
  const baseDelayMs = options.baseDelayMs ?? 30;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableTransactionError(error)) {
        throw error;
      }
      const jitter = Math.floor(Math.random() * baseDelayMs);
      await sleep(baseDelayMs * attempt + jitter);
    }
  }

  throw lastError;
}

/**
 * Atomically initializes, locks, increments, and returns the next sequence integer
 * inside the caller's active database transaction.
 *
 * Step 1: Ensure sequence row exists using INSERT ... ON DUPLICATE KEY UPDATE
 *         (safe under simultaneous first-time requests on TiDB).
 * Step 2: Acquire exclusive row lock via SELECT ... FOR UPDATE on the existing row.
 * Step 3: Increment last_value inside the same transaction so rollbacks undo the increment.
 */
export async function allocateNextSequenceValue(
  tx: SequenceTransaction,
  sequenceKey: string,
): Promise<number> {
  // 1. Safely establish the row before attempting SELECT ... FOR UPDATE.
  await tx.execute(
    sql`INSERT INTO \`code_sequences\` (\`sequence_key\`, \`last_value\`) VALUES (${sequenceKey}, 0) ON DUPLICATE KEY UPDATE \`sequence_key\` = \`sequence_key\``,
  );

  // 2. Lock the now-guaranteed existing row exclusively inside this transaction.
  const lockedRows = await tx
    .select({ lastValue: codeSequences.lastValue })
    .from(codeSequences)
    .where(eq(codeSequences.sequenceKey, sequenceKey))
    .for("update");

  const locked = lockedRows[0];
  if (!locked) {
    throw new Error(
      `Failed to lock sequence row for key "${sequenceKey}".`,
    );
  }

  const nextValue = Number(locked.lastValue) + 1;

  // 3. Persist the incremented counter atomically inside the caller's transaction.
  await tx
    .update(codeSequences)
    .set({ lastValue: nextValue })
    .where(eq(codeSequences.sequenceKey, sequenceKey));

  return nextValue;
}

export async function allocateNextClientCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(tx, CLIENT_SEQUENCE_KEY);
  return formatClientCode(nextVal);
}

export async function allocateNextProjectCode(
  tx: SequenceTransaction,
  now: Date = new Date(),
): Promise<string> {
  const businessYear = getCurrentBusinessYear(now);
  const key = getProjectSequenceKey(businessYear);
  const nextVal = await allocateNextSequenceValue(tx, key);
  return formatProjectCode(businessYear, nextVal);
}

export async function allocateNextCredentialCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(tx, CREDENTIAL_SEQUENCE_KEY);
  return formatCredentialCode(nextVal);
}

export async function allocateNextPaymentCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(tx, PAYMENT_SEQUENCE_KEY);
  return formatPaymentCode(nextVal);
}

export async function allocateNextProjectExpenseCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    PROJECT_EXPENSE_SEQUENCE_KEY,
  );
  return formatProjectExpenseCode(nextVal);
}

export async function allocateNextFinancialAccountCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(tx, FIN_ACCOUNT_SEQUENCE_KEY);
  return formatFinancialAccountCode(nextVal);
}

export async function allocateNextProjectRefundCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    PROJECT_REFUND_SEQUENCE_KEY,
  );
  return formatProjectRefundCode(nextVal);
}

export async function allocateNextLedgerEntryCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    LEDGER_ENTRY_SEQUENCE_KEY,
  );
  return formatLedgerEntryCode(nextVal);
}

export async function allocateNextCompanyExpenseCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    COMPANY_EXPENSE_SEQUENCE_KEY,
  );
  return formatCompanyExpenseCode(nextVal);
}

export async function allocateNextCompanyIncomeCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    COMPANY_INCOME_SEQUENCE_KEY,
  );
  return formatCompanyIncomeCode(nextVal);
}

export async function allocateNextAccountTransferCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    ACCOUNT_TRANSFER_SEQUENCE_KEY,
  );
  return formatAccountTransferCode(nextVal);
}

export async function allocateNextEmployeeCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(tx, EMPLOYEE_SEQUENCE_KEY);
  return formatEmployeeCode(nextVal);
}

export async function allocateNextSalaryPeriodCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    SALARY_PERIOD_SEQUENCE_KEY,
  );
  return formatSalaryPeriodCode(nextVal);
}

export async function allocateNextSalaryPaymentCode(
  tx: SequenceTransaction,
): Promise<string> {
  const nextVal = await allocateNextSequenceValue(
    tx,
    SALARY_PAYMENT_SEQUENCE_KEY,
  );
  return formatSalaryPaymentCode(nextVal);
}
