import {
  formatPaiseToInr,
  paiseToInputString,
  parseInrToPaise,
  tryParseInrToPaise,
} from "@/lib/money";

export {
  formatPaiseToInr,
  paiseToInputString,
  parseInrToPaise,
  tryParseInrToPaise,
};

export interface SimplifiedProjectFinanceSummary {
  contractAmountPaise: number;
  receivedPaise: number;
  pendingPaise: number;
  overpaymentPaise: number;
  totalExpensesPaise: number;
  commissionExpensesPaise: number;
  profitPaise: number;
  availableCashPaise: number;
}

/**
 * Pure BigInt integer-paise calculation for Stage 3 Project Finance.
 * Zero floating-point arithmetic.
 *
 * Rules:
 * - Received = sum of project payments
 * - Pending = max(0, contractAmount - received)
 * - Overpayment = max(0, received - contractAmount)
 * - Project expenses = sum of project expenses
 * - Commission expenses = sum of project expenses with category 'Commission'
 * - Project profit = contractAmount - project expenses
 * - Project available cash = received - project expenses
 */
export function calculateSimplifiedProjectFinance(input: {
  contractAmountPaise: number;
  paymentAmountsPaise: readonly number[];
  expenses: ReadonlyArray<{ amountPaise: number; category: string }>;
}): SimplifiedProjectFinanceSummary {
  const contractBig = BigInt(input.contractAmountPaise);

  let receivedBig = 0n;
  for (const amt of input.paymentAmountsPaise) {
    receivedBig += BigInt(amt);
  }

  let totalExpensesBig = 0n;
  let commissionBig = 0n;
  for (const exp of input.expenses) {
    const amtBig = BigInt(exp.amountPaise);
    totalExpensesBig += amtBig;
    if (exp.category.trim().toLowerCase() === "commission") {
      commissionBig += amtBig;
    }
  }

  const pendingBig = contractBig > receivedBig ? contractBig - receivedBig : 0n;
  const overpaymentBig =
    receivedBig > contractBig ? receivedBig - contractBig : 0n;
  const profitBig = contractBig - totalExpensesBig;
  const availableCashBig = receivedBig - totalExpensesBig;

  return {
    contractAmountPaise: Number(contractBig),
    receivedPaise: Number(receivedBig),
    pendingPaise: Number(pendingBig),
    overpaymentPaise: Number(overpaymentBig),
    totalExpensesPaise: Number(totalExpensesBig),
    commissionExpensesPaise: Number(commissionBig),
    profitPaise: Number(profitBig),
    availableCashPaise: Number(availableCashBig),
  };
}

export interface CompanyFinanceSummary {
  projectIncomePaise: number;
  companyIncomePaise: number;
  totalIncomePaise: number;
  projectExpensesPaise: number;
  companyExpensesPaise: number;
  totalExpensesPaise: number;
  salariesPaidPaise: number;
  companyNetCashMovementPaise: number;
}

/**
 * Pure BigInt integer-paise calculation for Stage 5 Company Finance.
 * - totalIncome = projectIncome + companyIncome
 * - totalExpenses = projectExpenses + companyExpenses
 * - companyNetCashMovement = totalIncome - totalExpenses
 * Keeps project income, company income, project expenses, company expenses, salaries,
 * and net cash movement strictly distinct.
 */
export function calculateCompanyFinanceSummary(input: {
  projectIncomePaise: number | bigint;
  companyIncomePaise?: number | bigint;
  projectExpensesPaise: number | bigint;
  companyExpensesPaise: number | bigint;
  salariesPaidPaise: number | bigint;
}): CompanyFinanceSummary {
  const projIncome = BigInt(input.projectIncomePaise);
  const compIncome = BigInt(input.companyIncomePaise ?? 0);
  const totalIncome = projIncome + compIncome;
  const projExp = BigInt(input.projectExpensesPaise);
  const compExp = BigInt(input.companyExpensesPaise);
  const totalExpenses = projExp + compExp;
  const salaries = BigInt(input.salariesPaidPaise);
  const netCashMovement = totalIncome - totalExpenses;

  return {
    projectIncomePaise: Number(projIncome),
    companyIncomePaise: Number(compIncome),
    totalIncomePaise: Number(totalIncome),
    projectExpensesPaise: Number(projExp),
    companyExpensesPaise: Number(compExp),
    totalExpensesPaise: Number(totalExpenses),
    salariesPaidPaise: Number(salaries),
    companyNetCashMovementPaise: Number(netCashMovement),
  };
}

/**
 * Returns exact [startDate, endDate] YYYY-MM-DD bounds for a YYYY-MM month string.
 */
export function getMonthDateBounds(month: string): {
  startDate: string;
  endDate: string;
} {
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("Month must be in YYYY-MM format.");
  }
  const [yStr, mStr] = month.split("-");
  const year = Number(yStr);
  const m = Number(mStr);
  if (m < 1 || m > 12) {
    throw new Error("Month must be between 01 and 12.");
  }
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return {
    startDate: `${yStr}-${mStr}-01`,
    endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
  };
}
