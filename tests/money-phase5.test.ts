import { describe, expect, it } from "vitest";
import {
  addMonthsToPeriod,
  getEffectivePayrollPeriodForRevision,
  getMonthDateRange,
  isValidSalaryPeriod,
} from "@/lib/dates";
import {
  calculateCompanyCashPosition,
  calculatePeriodCashFlowSummary,
  calculateProjectFinanceSummary,
  calculateSalaryPeriodSummary,
  formatPaiseToInr,
  MAX_MONETARY_AMOUNT_PAISE,
  parseInrToPaise,
  parseSignedInrDeltaToPaise,
} from "@/lib/money";
import { resolveSalaryRevisionForPeriod } from "@/server/services/salaries";

describe("Phase 5 Money Precision, Refunds, Cash Flow & Salary Math", () => {
  it("handles fractional paise, large boundaries, and signed INR deltas without float drift", () => {
    expect(parseInrToPaise("0.01", { allowZero: false })).toBe(1);
    expect(parseInrToPaise("199.99", { allowZero: false })).toBe(19_999);
    expect(parseInrToPaise("0.01") + parseInrToPaise("199.99")).toBe(20_000);
    expect(formatPaiseToInr(20_000)).toBe("₹200.00");
    expect(formatPaiseToInr(-1)).toBe("-₹0.01");
    expect(formatPaiseToInr(0)).toBe("₹0.00");
    expect(parseInrToPaise("99999999999.99")).toBe(MAX_MONETARY_AMOUNT_PAISE);
    expect(() => parseInrToPaise("100000000000.00")).toThrow();

    expect(parseSignedInrDeltaToPaise("+2500.50")).toBe(250_050);
    expect(parseSignedInrDeltaToPaise("500")).toBe(50_000);
    expect(parseSignedInrDeltaToPaise("-199.99")).toBe(-19_999);
    expect(() => parseSignedInrDeltaToPaise("0")).toThrow();
    expect(() => parseSignedInrDeltaToPaise("-0.00")).toThrow();
  });

  it("applies Approved Decision 4 actual client refunds cleanly while preserving Project Profit", () => {
    // Contract ₹15,000, Gross Payments ₹10,000, Actual Client Refund ₹4,000, Direct Expense ₹500
    const summary = calculateProjectFinanceSummary({
      contractAmountPaise: 1_500_000,
      activePaymentAmountsPaise: [1_000_000],
      activeRefundAmountsPaise: [400_000],
      activeExpenseAmountsPaise: [50_000],
    });

    expect(summary.grossReceivedPaise).toBe(1_000_000);
    expect(summary.totalRefundedPaise).toBe(400_000);
    expect(summary.netReceivedPaise).toBe(600_000);
    expect(summary.totalReceivedPaise).toBe(600_000);
    // Outstanding = Contract (15k) - Net Received (6k) = 9k
    expect(summary.outstandingAmountPaise).toBe(900_000);
    // Available Project Cash = Net Received (6k) - Direct Expenses (500) = 5,500
    expect(summary.availableProjectCashPaise).toBe(550_000);
    // Project Profit preserved as Contract (15k) - Direct Expenses (500) = 14,500
    expect(summary.projectProfitPaise).toBe(1_450_000);
  });

  it("enforces Approved Decision 5 salary revision effective months (no automatic pro-rata)", () => {
    expect(isValidSalaryPeriod("2026-12")).toBe(true);
    expect(isValidSalaryPeriod("2026-13")).toBe(false);
    expect(addMonthsToPeriod("2026-12", 1)).toBe("2027-01");
    expect(getMonthDateRange("2024-02")).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });

    // Initial joining salary mid-month applies in joining month
    expect(getEffectivePayrollPeriodForRevision("2026-06-15", true)).toBe(
      "2026-06",
    );
    // Subsequent revision on 1st of month applies in that month
    expect(getEffectivePayrollPeriodForRevision("2026-10-01", false)).toBe(
      "2026-10",
    );
    // Subsequent mid-month revision applies from the following month (no pro-rata)
    expect(getEffectivePayrollPeriodForRevision("2026-12-15", false)).toBe(
      "2027-01",
    );

    const revisions = [
      { id: 1, monthlySalaryPaise: 2_000_000, effectiveFrom: "2026-06-15" },
      { id: 2, monthlySalaryPaise: 2_500_000, effectiveFrom: "2026-12-15" },
      { id: 3, monthlySalaryPaise: 3_000_000, effectiveFrom: "2027-03-01" },
    ];

    expect(resolveSalaryRevisionForPeriod(revisions, "2026-05")).toBeNull();
    expect(
      resolveSalaryRevisionForPeriod(revisions, "2026-06")?.monthlySalaryPaise,
    ).toBe(2_000_000);
    // Still ₹20,000 in Dec 2026 because Dec 15 raise takes effect Jan 2027
    expect(
      resolveSalaryRevisionForPeriod(revisions, "2026-12")?.monthlySalaryPaise,
    ).toBe(2_000_000);
    expect(
      resolveSalaryRevisionForPeriod(revisions, "2027-01")?.monthlySalaryPaise,
    ).toBe(2_500_000);
    expect(
      resolveSalaryRevisionForPeriod(revisions, "2027-03")?.monthlySalaryPaise,
    ).toBe(3_000_000);
  });

  it("calculates salary period accrual, partial payouts, remaining payable, and separate bonuses", () => {
    const unpaid = calculateSalaryPeriodSummary({
      grossSalaryPaise: 2_500_000,
      deductionsPaise: 100_000,
      paidTowardBaseAmountsPaise: [],
    });
    expect(unpaid.netPayablePaise).toBe(2_400_000);
    expect(unpaid.remainingPayablePaise).toBe(2_400_000);
    expect(unpaid.status).toBe("UNPAID");

    // Partial payout + bonus (bonus must NOT reduce remaining base payable)
    const partial = calculateSalaryPeriodSummary({
      grossSalaryPaise: 2_500_000,
      deductionsPaise: 100_000,
      paidTowardBaseAmountsPaise: [1_000_000],
      bonusAmountsPaise: [300_000],
    });
    expect(partial.paidTowardBasePaise).toBe(1_000_000);
    expect(partial.bonusesPaidPaise).toBe(300_000);
    expect(partial.remainingPayablePaise).toBe(1_400_000);
    expect(partial.totalCashDisbursedPaise).toBe(1_300_000);
    expect(partial.status).toBe("PARTIALLY_PAID");

    const paid = calculateSalaryPeriodSummary({
      grossSalaryPaise: 2_500_000,
      deductionsPaise: 100_000,
      paidTowardBaseAmountsPaise: [1_000_000, 1_400_000],
    });
    expect(paid.remainingPayablePaise).toBe(0);
    expect(paid.status).toBe("PAID");
  });

  it("reconciles canonical worked company cash flow and account balances exactly", () => {
    const cashPos = calculateCompanyCashPosition(
      [
        {
          accountType: "BANK",
          openingBalancePaise: 5_000_000,
          balancePaise: 2_970_000,
        },
        {
          accountType: "CASH",
          openingBalancePaise: 500_000,
          balancePaise: 670_000,
        },
      ],
      0,
    );
    expect(cashPos.openingBalancePaise).toBe(5_500_000);
    expect(cashPos.bankBalancePaise).toBe(2_970_000);
    expect(cashPos.cashBalancePaise).toBe(670_000);
    expect(cashPos.consolidatedBalancePaise).toBe(3_640_000);

    const flow = calculatePeriodCashFlowSummary({
      projectReceiptsSignedPaise: 200_000,
      otherIncomeSignedPaise: 20_000,
      projectExpensesSignedPaise: -50_000,
      companyExpensesSignedPaise: -830_000,
      salaryPaidSignedPaise: -1_200_000,
      clientRefundsSignedPaise: 0,
      openingAndAdjustmentsSignedPaise: 5_500_000,
      periodOpeningCashPaise: 0,
    });
    expect(flow.totalIncomePaise).toBe(220_000);
    expect(flow.totalExpenditurePaise).toBe(2_080_000);
    expect(flow.netCashFlowPaise).toBe(-1_860_000);
    expect(flow.periodClosingCashPaise).toBe(3_640_000);
    expect(flow.periodClosingCashPaise).toBe(cashPos.consolidatedBalancePaise);
  });
});
