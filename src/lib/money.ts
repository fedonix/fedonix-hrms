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
  /** Optional Phase 5 actual client refunds linked to this project's payments. */
  activeRefundAmountsPaise?: readonly number[];
}

export interface ProjectFinanceSummary {
  contractAmountPaise: number;
  /** Gross sum of active (non-voided) project payments before client refunds. */
  grossReceivedPaise: number;
  /** Sum of active (non-voided) genuine client refunds linked to this project. */
  totalRefundedPaise: number;
  /** Net received = grossReceivedPaise - totalRefundedPaise (may be 0 if fully refunded). */
  netReceivedPaise: number;
  /** Canonical net received alias (equals grossReceivedPaise when totalRefundedPaise === 0). */
  totalReceivedPaise: number;
  outstandingAmountPaise: number;
  overpaidAmountPaise: number;
  projectExpensesPaise: number;
  availableProjectCashPaise: number;
  projectProfitPaise: number;
  activePaymentCount: number;
  activeExpenseCount: number;
  activeRefundCount: number;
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

function assertSignedSafePaise(value: number, label: string): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer in paise.`);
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

const STRICT_SIGNED_INR_DELTA_REGEX = /^([+-])?(\d+(?:\.\d{1,2})?)$/;

/**
 * Safely parses a signed INR delta string (e.g., "+5000.00", "-1250.50", "500")
 * into non-zero signed integer paise using BigInt arithmetic.
 */
export function parseSignedInrDeltaToPaise(
  amountInr: string,
  options: { maxPaise?: number } = {},
): number {
  const { maxPaise = MAX_MONETARY_AMOUNT_PAISE } = options;
  if (typeof amountInr !== "string") {
    throw new Error("INR adjustment amount must be a string.");
  }

  const trimmed = amountInr.trim();
  const match = STRICT_SIGNED_INR_DELTA_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(
      "Enter a valid non-zero signed INR adjustment (e.g. 5000 or -1500.50) with at most 2 decimal places.",
    );
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const magnitudePaise = BigInt(
    parseInrToPaise(match[2]!, { allowZero: false, maxPaise }),
  );
  return toSafeNumber(sign * magnitudePaise, "Signed INR adjustment");
}

export function tryParseSignedInrDeltaToPaise(
  amountInr: string,
  options: { maxPaise?: number } = {},
): { ok: true; paise: number } | { ok: false; error: string } {
  try {
    return { ok: true, paise: parseSignedInrDeltaToPaise(amountInr, options) };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Invalid signed INR adjustment format.",
    };
  }
}

/**
 * Canonical Phase 4 + Phase 5 Decision 4 Project Finance calculations operating
 * strictly on integer paise.
 *
 * Formulas:
 * - Contract Amount = agreed project contract value
 * - Gross Payments Received = sum of active (non-voided) project payments
 * - Client Refunds = sum of active (non-voided) actual client refunds
 * - Net Received = Gross Payments Received - Client Refunds
 * - Outstanding Amount = max(0, Contract Amount - Net Received)
 * - Project Expenses = sum of active (non-voided) project expenses
 * - Available Project Cash = Net Received - Project Expenses (may be negative)
 * - Project Profit = Contract Amount - Project Expenses (preserved per Decision 4)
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

  let grossReceived = 0n;
  for (const paymentPaise of input.activePaymentAmountsPaise) {
    grossReceived += assertPositiveSafePaise(paymentPaise, "Payment amount");
  }

  let totalRefunded = 0n;
  const refundList = input.activeRefundAmountsPaise ?? [];
  for (const refundPaise of refundList) {
    totalRefunded += assertPositiveSafePaise(refundPaise, "Refund amount");
  }

  let projectExpenses = 0n;
  for (const expensePaise of input.activeExpenseAmountsPaise) {
    projectExpenses += assertPositiveSafePaise(expensePaise, "Expense amount");
  }

  const netReceived = grossReceived - totalRefunded;
  const outstanding = contract > netReceived ? contract - netReceived : 0n;
  const overpaid = netReceived > contract ? netReceived - contract : 0n;
  const availableProjectCash = netReceived - projectExpenses;
  const projectProfit = contract - projectExpenses;

  const netReceivedNum = toSafeNumber(netReceived, "Net received");

  return {
    contractAmountPaise: toSafeNumber(contract, "Contract amount"),
    grossReceivedPaise: toSafeNumber(grossReceived, "Gross received"),
    totalRefundedPaise: toSafeNumber(totalRefunded, "Total refunded"),
    netReceivedPaise: netReceivedNum,
    totalReceivedPaise: netReceivedNum,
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
    activeRefundCount: refundList.length,
  };
}

/**
 * Computes canonical project finance summary directly from pre-aggregated integer
 * paise totals (e.g., SQL SUM outputs for global project finance directories).
 */
export function calculateProjectFinanceFromTotals(input: {
  contractAmountPaise: number;
  /** Gross active project payments total in paise. */
  totalReceivedPaise: number;
  projectExpensesPaise: number;
  /** Optional active client refunds total in paise. */
  totalRefundedPaise?: number;
  activePaymentCount?: number;
  activeExpenseCount?: number;
  activeRefundCount?: number;
}): ProjectFinanceSummary {
  const contract = assertNonNegativeSafePaise(
    input.contractAmountPaise,
    "Contract amount",
  );
  const grossReceived = assertNonNegativeSafePaise(
    input.totalReceivedPaise,
    "Total received",
  );
  const totalRefunded = assertNonNegativeSafePaise(
    input.totalRefundedPaise ?? 0,
    "Total refunded",
  );
  const projectExpenses = assertNonNegativeSafePaise(
    input.projectExpensesPaise,
    "Project expenses",
  );

  const netReceived = grossReceived - totalRefunded;
  const outstanding = contract > netReceived ? contract - netReceived : 0n;
  const overpaid = netReceived > contract ? netReceived - contract : 0n;
  const availableProjectCash = netReceived - projectExpenses;
  const projectProfit = contract - projectExpenses;

  const netReceivedNum = toSafeNumber(netReceived, "Net received");

  return {
    contractAmountPaise: toSafeNumber(contract, "Contract amount"),
    grossReceivedPaise: toSafeNumber(grossReceived, "Gross received"),
    totalRefundedPaise: toSafeNumber(totalRefunded, "Total refunded"),
    netReceivedPaise: netReceivedNum,
    totalReceivedPaise: netReceivedNum,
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
    activeRefundCount: input.activeRefundCount ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Phase 5 — Company Finance & Salary Pure Integer-Paise Calculations
// ---------------------------------------------------------------------------

export interface SalaryPeriodCalculationInput {
  grossSalaryPaise: number;
  deductionsPaise: number;
  /** Active REGULAR, PARTIAL, and ADJUSTMENT payouts linked to this salary period. */
  paidTowardBaseAmountsPaise: readonly number[];
  /** Active BONUS payouts linked to this salary period (tracked separately from base payable). */
  bonusAmountsPaise?: readonly number[];
}

export interface SalaryPeriodSummary {
  grossSalaryPaise: number;
  deductionsPaise: number;
  netPayablePaise: number;
  paidTowardBasePaise: number;
  remainingPayablePaise: number;
  bonusesPaidPaise: number;
  totalCashDisbursedPaise: number;
  status: "UNPAID" | "PARTIALLY_PAID" | "PAID";
}

/**
 * Pure integer-paise salary period summary separating accrual (netPayable)
 * from actual cash disbursement (paidTowardBase) and remaining liability.
 */
export function calculateSalaryPeriodSummary(
  input: SalaryPeriodCalculationInput,
): SalaryPeriodSummary {
  const gross = assertNonNegativeSafePaise(
    input.grossSalaryPaise,
    "Gross salary",
  );
  const deductions = assertNonNegativeSafePaise(
    input.deductionsPaise,
    "Deductions",
  );
  if (deductions > gross) {
    throw new Error("Deductions cannot exceed gross salary.");
  }

  const netPayable = gross - deductions;

  let paidTowardBase = 0n;
  for (const amt of input.paidTowardBaseAmountsPaise) {
    paidTowardBase += assertPositiveSafePaise(amt, "Salary payout");
  }

  let bonusesPaid = 0n;
  for (const amt of input.bonusAmountsPaise ?? []) {
    bonusesPaid += assertPositiveSafePaise(amt, "Bonus payout");
  }

  const remainingPayable =
    netPayable > paidTowardBase ? netPayable - paidTowardBase : 0n;
  const totalCashDisbursed = paidTowardBase + bonusesPaid;

  let status: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  if (netPayable === 0n || remainingPayable === 0n) {
    status = "PAID";
  } else if (paidTowardBase === 0n) {
    status = "UNPAID";
  } else {
    status = "PARTIALLY_PAID";
  }

  return {
    grossSalaryPaise: toSafeNumber(gross, "Gross salary"),
    deductionsPaise: toSafeNumber(deductions, "Deductions"),
    netPayablePaise: toSafeNumber(netPayable, "Net payable"),
    paidTowardBasePaise: toSafeNumber(paidTowardBase, "Paid toward base"),
    remainingPayablePaise: toSafeNumber(remainingPayable, "Remaining payable"),
    bonusesPaidPaise: toSafeNumber(bonusesPaid, "Bonuses paid"),
    totalCashDisbursedPaise: toSafeNumber(
      totalCashDisbursed,
      "Total cash disbursed",
    ),
    status,
  };
}

export interface AccountBalanceBreakdownInput {
  accountType: "BANK" | "CASH" | "UPI";
  balancePaise: number;
  openingBalancePaise: number;
}

export interface CompanyCashPositionSummary {
  openingBalancePaise: number;
  cashBalancePaise: number;
  bankBalancePaise: number;
  upiBalancePaise: number;
  unassignedHistoricalBalancePaise: number;
  consolidatedBalancePaise: number;
}

/**
 * Pure integer-paise rollup of Cash, Bank, UPI, Unassigned Historical, and
 * Consolidated company cash balances.
 */
export function calculateCompanyCashPosition(
  accounts: readonly AccountBalanceBreakdownInput[],
  unassignedHistoricalBalancePaise = 0,
): CompanyCashPositionSummary {
  let openingTotal = 0n;
  let cashTotal = 0n;
  let bankTotal = 0n;
  let upiTotal = 0n;

  for (const acc of accounts) {
    const bal = assertSignedSafePaise(acc.balancePaise, "Account balance");
    const open = assertSignedSafePaise(
      acc.openingBalancePaise,
      "Opening balance",
    );
    openingTotal += open;
    if (acc.accountType === "CASH") {
      cashTotal += bal;
    } else if (acc.accountType === "BANK") {
      bankTotal += bal;
    } else {
      upiTotal += bal;
    }
  }

  const unassigned = assertSignedSafePaise(
    unassignedHistoricalBalancePaise,
    "Unassigned historical balance",
  );
  const consolidated = cashTotal + bankTotal + upiTotal + unassigned;

  return {
    openingBalancePaise: toSafeNumber(openingTotal, "Opening balance"),
    cashBalancePaise: toSafeNumber(cashTotal, "Cash balance"),
    bankBalancePaise: toSafeNumber(bankTotal, "Bank balance"),
    upiBalancePaise: toSafeNumber(upiTotal, "UPI balance"),
    unassignedHistoricalBalancePaise: toSafeNumber(
      unassigned,
      "Unassigned historical balance",
    ),
    consolidatedBalancePaise: toSafeNumber(
      consolidated,
      "Consolidated balance",
    ),
  };
}

export interface PeriodCashFlowInput {
  /** Signed sum of PROJECT_PAYMENT entries (PRIMARY + REVERSAL) in period. */
  projectReceiptsSignedPaise: number;
  /** Signed sum of OTHER_INCOME entries (PRIMARY + REVERSAL) in period. */
  otherIncomeSignedPaise: number;
  /** Signed sum of PROJECT_EXPENSE entries (PRIMARY + REVERSAL) in period (typically <= 0). */
  projectExpensesSignedPaise: number;
  /** Signed sum of COMPANY_EXPENSE entries (PRIMARY + REVERSAL) in period (typically <= 0). */
  companyExpensesSignedPaise: number;
  /** Signed sum of SALARY_PAYMENT entries (PRIMARY + REVERSAL) in period (typically <= 0). */
  salaryPaidSignedPaise: number;
  /** Signed sum of CLIENT_REFUND entries (PRIMARY + REVERSAL) in period (typically <= 0). */
  clientRefundsSignedPaise: number;
  /** Signed sum of OPENING_BALANCE / OPENING_BALANCE_ADJUSTMENT / LEDGER_ADJUSTMENT in period. */
  openingAndAdjustmentsSignedPaise?: number;
  /** Cash balance strictly prior to period start date. */
  periodOpeningCashPaise?: number;
}

export interface PeriodCashFlowSummary {
  projectReceiptsPaise: number;
  otherIncomePaise: number;
  totalIncomePaise: number;
  projectExpensesPaise: number;
  companyOperatingExpensesPaise: number;
  salaryPaidPaise: number;
  clientRefundsPaise: number;
  totalExpenditurePaise: number;
  netCashFlowPaise: number;
  openingAndAdjustmentsInPeriodPaise: number;
  periodOpeningCashPaise: number;
  periodClosingCashPaise: number;
}

/**
 * Pure integer-paise cash-basis period report calculation.
 * Strictly excludes opening balances and internal transfers from income/expenditure,
 * while reconciling periodOpeningCash -> periodClosingCash identically.
 */
export function calculatePeriodCashFlowSummary(
  input: PeriodCashFlowInput,
): PeriodCashFlowSummary {
  const projectReceipts = assertSignedSafePaise(
    input.projectReceiptsSignedPaise,
    "Project receipts",
  );
  const otherIncome = assertSignedSafePaise(
    input.otherIncomeSignedPaise,
    "Other company income",
  );
  const totalIncome = projectReceipts + otherIncome;

  // Outflow categories are negative in signed_amount_paise; negate to express expenditure magnitude
  const projectExpenses = -assertSignedSafePaise(
    input.projectExpensesSignedPaise,
    "Project expenses",
  );
  const companyExpenses = -assertSignedSafePaise(
    input.companyExpensesSignedPaise,
    "Company operating expenses",
  );
  const salaryPaid = -assertSignedSafePaise(
    input.salaryPaidSignedPaise,
    "Salary paid",
  );
  const clientRefunds = -assertSignedSafePaise(
    input.clientRefundsSignedPaise,
    "Client refunds",
  );

  const totalExpenditure =
    projectExpenses + companyExpenses + salaryPaid + clientRefunds;
  const netCashFlow = totalIncome - totalExpenditure;

  const openingAndAdj = assertSignedSafePaise(
    input.openingAndAdjustmentsSignedPaise ?? 0,
    "Opening and adjustments",
  );
  const periodOpeningCash = assertSignedSafePaise(
    input.periodOpeningCashPaise ?? 0,
    "Period opening cash",
  );
  const periodClosingCash = periodOpeningCash + netCashFlow + openingAndAdj;

  return {
    projectReceiptsPaise: toSafeNumber(projectReceipts, "Project receipts"),
    otherIncomePaise: toSafeNumber(otherIncome, "Other income"),
    totalIncomePaise: toSafeNumber(totalIncome, "Total income"),
    projectExpensesPaise: toSafeNumber(projectExpenses, "Project expenses"),
    companyOperatingExpensesPaise: toSafeNumber(
      companyExpenses,
      "Company operating expenses",
    ),
    salaryPaidPaise: toSafeNumber(salaryPaid, "Salary paid"),
    clientRefundsPaise: toSafeNumber(clientRefunds, "Client refunds"),
    totalExpenditurePaise: toSafeNumber(totalExpenditure, "Total expenditure"),
    netCashFlowPaise: toSafeNumber(netCashFlow, "Net cash flow"),
    openingAndAdjustmentsInPeriodPaise: toSafeNumber(
      openingAndAdj,
      "Opening and adjustments",
    ),
    periodOpeningCashPaise: toSafeNumber(
      periodOpeningCash,
      "Period opening cash",
    ),
    periodClosingCashPaise: toSafeNumber(
      periodClosingCash,
      "Period closing cash",
    ),
  };
}
