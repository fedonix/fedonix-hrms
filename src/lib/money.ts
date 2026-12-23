/**
 * Canonical integer-paise monetary utilities for FEDONIX HRMS.
 *
 * All monetary amounts are stored and calculated exclusively as integer paise
 * (₹1.00 = 100 paise) using BigInt intermediate arithmetic. Zero JavaScript
 * floating-point arithmetic is used in parsing, formatting, or calculations.
 */

/**
 * Maximum single monetary amount supported: ₹99,99,99,99,999.99 (approx. ₹1 Lakh Crore).
 * Well below Number.MAX_SAFE_INTEGER (9,007,199,254,740,991 paise) so summing
 * thousands of ledger records never risks integer overflow.
 */
export const MAX_MONETARY_AMOUNT_PAISE = 9_999_999_999_999; // ₹99,99,99,99,999.99
const MAX_MONETARY_AMOUNT_PAISE_BIGINT = BigInt(MAX_MONETARY_AMOUNT_PAISE);
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

const STRICT_INR_INPUT_REGEX = /^\d+(?:\.\d{1,2})?$/;

export interface ParseInrOptions {
  /** Whether ₹0.00 is permitted. Defaults to true (e.g., contract value or opening balance). */
  allowZero?: boolean;
  /** Optional upper bound in integer paise. Defaults to MAX_MONETARY_AMOUNT_PAISE. */
  maxPaise?: number;
}

/**
 * Safely parses a decimal INR string (up to 2 decimal places) into exact integer paise
 * using BigInt arithmetic without floating-point drift.
 */
export function parseInrToPaise(
  amountInr: string,
  options: ParseInrOptions = {},
): number {
  const { allowZero = true, maxPaise = MAX_MONETARY_AMOUNT_PAISE } = options;

  if (typeof amountInr !== "string") {
    throw new Error("INR amount must be a string.");
  }

  const trimmed = amountInr.trim();
  if (!STRICT_INR_INPUT_REGEX.test(trimmed)) {
    throw new Error(
      "Enter a valid non-negative INR amount with at most 2 decimal places.",
    );
  }

  if (
    !Number.isSafeInteger(maxPaise) ||
    maxPaise < 0 ||
    maxPaise > MAX_MONETARY_AMOUNT_PAISE
  ) {
    throw new Error("Configured maximum paise boundary is invalid.");
  }

  const [wholePart = "0", decimalPart = ""] = trimmed.split(".");
  const paddedDecimal = decimalPart.padEnd(2, "0");

  const paiseBigInt =
    BigInt(wholePart) * 100n + BigInt(paddedDecimal);

  if (!allowZero && paiseBigInt === 0n) {
    throw new Error("Amount must be greater than ₹0.00.");
  }

  const capBigInt = BigInt(maxPaise);
  if (paiseBigInt > capBigInt || paiseBigInt > MAX_SAFE_INTEGER_BIGINT) {
    throw new Error("INR amount exceeds the maximum supported limit.");
  }

  return Number(paiseBigInt);
}

/**
 * Non-throwing wrapper around parseInrToPaise for Zod refinements and live previews.
 */
export function tryParseInrToPaise(
  amountInr: string,
  options: ParseInrOptions = {},
): { ok: true; paise: number } | { ok: false; error: string } {
  try {
    return { ok: true, paise: parseInrToPaise(amountInr, options) };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Invalid INR amount format.",
    };
  }
}

/**
 * Formats a non-negative integer rupee value using the Indian numbering system
 * (e.g., 15000 -> "15,000", 100000 -> "1,00,000", 10000000 -> "1,00,00,000").
 */
function formatIndianWholeRupees(absWholeRupees: bigint): string {
  const digits = absWholeRupees.toString();
  if (digits.length <= 3) {
    return digits;
  }

  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}

/**
 * Formats integer paise into a canonical INR display string using Indian grouping
 * (e.g., 1500000 -> "₹15,000.00", -50000 -> "-₹500.00", 1 -> "₹0.01").
 * Never uses floating-point division.
 */
export function formatPaiseToInr(paise: number): string {
  if (typeof paise !== "number" || !Number.isSafeInteger(paise)) {
    throw new Error("Amount in paise must be a safe integer.");
  }

  if (paise === 0) {
    return "₹0.00";
  }

  const big = BigInt(paise);
  const isNegative = big < 0n;
  const absPaise = isNegative ? -big : big;
  const wholeRupees = absPaise / 100n;
  const remPaise = (absPaise % 100n).toString().padStart(2, "0");

  return `${isNegative ? "-" : ""}₹${formatIndianWholeRupees(wholeRupees)}.${remPaise}`;
}

/**
 * Formats non-negative integer paise into a plain decimal string suitable for
 * controlled form inputs (e.g., 1500000 -> "15000.00", 1 -> "0.01").
 * Never uses floating-point division.
 */
export function paiseToInputString(paise: number): string {
  if (typeof paise !== "number" || !Number.isSafeInteger(paise) || paise < 0) {
    throw new Error("Input amount in paise must be a non-negative safe integer.");
  }

  const big = BigInt(paise);
  const wholeRupees = big / 100n;
  const remPaise = (big % 100n).toString().padStart(2, "0");
  return `${wholeRupees.toString()}.${remPaise}`;
}

export interface ProjectFinanceCalculationInput {
  contractAmountPaise: number;
  activePaymentAmountsPaise: readonly number[];
  activeExpenseAmountsPaise: readonly number[];
}

export interface ProjectFinanceSummary {
  contractAmountPaise: number;
  totalReceivedPaise: number;
  outstandingAmountPaise: number;
  overpaidAmountPaise: number;
  projectExpensesPaise: number;
  availableProjectCashPaise: number;
  projectProfitPaise: number;
  activePaymentCount: number;
  activeExpenseCount: number;
}

function assertNonNegativeSafePaise(value: number, label: string): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative safe integer in paise.`);
  }
  return BigInt(value);
}

function assertPositiveSafePaise(value: number, label: string): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive safe integer in paise.`);
  }
  return BigInt(value);
}

function toSafeNumber(value: bigint, label: string): number {
  const abs = value < 0n ? -value : value;
  if (abs > MAX_SAFE_INTEGER_BIGINT) {
    throw new Error(`${label} exceeded safe integer boundaries.`);
  }
  return Number(value);
}

/**
 * Canonical Phase 4 Project Finance calculations operating strictly on integer paise.
 *
 * Formulas:
 * - Contract Amount = agreed project contract value
 * - Total Received = sum of active (non-voided) project payments
 * - Outstanding Amount = max(0, Contract Amount - Total Received)
 * - Project Expenses = sum of active (non-voided) project expenses
 * - Available Project Cash = Total Received - Project Expenses (may be negative)
 * - Project Profit = Contract Amount - Project Expenses (may be negative)
 */
export function calculateProjectFinanceSummary(
  input: ProjectFinanceCalculationInput,
): ProjectFinanceSummary {
  const contract = assertNonNegativeSafePaise(
    input.contractAmountPaise,
    "Contract amount",
  );
  if (contract > MAX_MONETARY_AMOUNT_PAISE_BIGINT) {
    throw new Error("Contract amount exceeds maximum supported limit.");
  }

  let totalReceived = 0n;
  for (const paymentPaise of input.activePaymentAmountsPaise) {
    totalReceived += assertPositiveSafePaise(paymentPaise, "Payment amount");
  }

  let projectExpenses = 0n;
  for (const expensePaise of input.activeExpenseAmountsPaise) {
    projectExpenses += assertPositiveSafePaise(expensePaise, "Expense amount");
  }

  const outstanding = contract > totalReceived ? contract - totalReceived : 0n;
  const overpaid = totalReceived > contract ? totalReceived - contract : 0n;
  const availableProjectCash = totalReceived - projectExpenses;
  const projectProfit = contract - projectExpenses;

  return {
    contractAmountPaise: toSafeNumber(contract, "Contract amount"),
    totalReceivedPaise: toSafeNumber(totalReceived, "Total received"),
    outstandingAmountPaise: toSafeNumber(outstanding, "Outstanding amount"),
    overpaidAmountPaise: toSafeNumber(overpaid, "Overpaid amount"),
    projectExpensesPaise: toSafeNumber(projectExpenses, "Project expenses"),
    availableProjectCashPaise: toSafeNumber(
      availableProjectCash,
      "Available project cash",
    ),
    projectProfitPaise: toSafeNumber(projectProfit, "Project profit"),
    activePaymentCount: input.activePaymentAmountsPaise.length,
    activeExpenseCount: input.activeExpenseAmountsPaise.length,
  };
}

/**
 * Computes canonical project finance summary directly from pre-aggregated integer
 * paise totals (e.g., SQL SUM outputs for global project finance directories).
 */
export function calculateProjectFinanceFromTotals(input: {
  contractAmountPaise: number;
  totalReceivedPaise: number;
  projectExpensesPaise: number;
  activePaymentCount?: number;
  activeExpenseCount?: number;
}): ProjectFinanceSummary {
  const contract = assertNonNegativeSafePaise(
    input.contractAmountPaise,
    "Contract amount",
  );
  const totalReceived = assertNonNegativeSafePaise(
    input.totalReceivedPaise,
    "Total received",
  );
  const projectExpenses = assertNonNegativeSafePaise(
    input.projectExpensesPaise,
    "Project expenses",
  );

  const outstanding = contract > totalReceived ? contract - totalReceived : 0n;
  const overpaid = totalReceived > contract ? totalReceived - contract : 0n;
  const availableProjectCash = totalReceived - projectExpenses;
  const projectProfit = contract - projectExpenses;

  return {
    contractAmountPaise: toSafeNumber(contract, "Contract amount"),
    totalReceivedPaise: toSafeNumber(totalReceived, "Total received"),
    outstandingAmountPaise: toSafeNumber(outstanding, "Outstanding amount"),
    overpaidAmountPaise: toSafeNumber(overpaid, "Overpaid amount"),
    projectExpensesPaise: toSafeNumber(projectExpenses, "Project expenses"),
    availableProjectCashPaise: toSafeNumber(
      availableProjectCash,
      "Available project cash",
    ),
    projectProfitPaise: toSafeNumber(projectProfit, "Project profit"),
    activePaymentCount: input.activePaymentCount ?? 0,
    activeExpenseCount: input.activeExpenseCount ?? 0,
  };
}
