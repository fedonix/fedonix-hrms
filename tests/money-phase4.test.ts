import { describe, expect, it } from "vitest";
import {
  calculateProjectFinanceFromTotals,
  calculateProjectFinanceSummary,
  formatPaiseToInr,
  MAX_MONETARY_AMOUNT_PAISE,
  paiseToInputString,
  parseInrToPaise,
  tryParseInrToPaise,
} from "@/lib/money";

describe("Phase 4 Money Precision, Formatting & Canonical Financial Formulas", () => {
  it("parses valid INR strings into exact integer paise without floating-point drift", () => {
    expect(parseInrToPaise("15000")).toBe(1_500_000);
    expect(parseInrToPaise("2000")).toBe(200_000);
    expect(parseInrToPaise("500")).toBe(50_000);
    expect(parseInrToPaise("0")).toBe(0);
    expect(parseInrToPaise("0.00")).toBe(0);
    expect(parseInrToPaise("0.01")).toBe(1);
    expect(parseInrToPaise("0.5")).toBe(50);
    expect(parseInrToPaise("0.50")).toBe(50);
    expect(parseInrToPaise("0.29")).toBe(29);
    expect(parseInrToPaise("19.99")).toBe(1_999);
    expect(parseInrToPaise("199.99")).toBe(19_999);
    expect(parseInrToPaise("  125000.75  ")).toBe(12_500_075);
    expect(parseInrToPaise("99999999999.99")).toBe(MAX_MONETARY_AMOUNT_PAISE);
  });

  it("rejects invalid, negative, zero (when disallowed), excessive-precision, and out-of-range INR inputs", () => {
    const alwaysInvalid = [
      "",
      "   ",
      "-1",
      "-0.01",
      "-15000",
      "199.999",
      "0.001",
      "1.005",
      "12.3.4",
      "1e5",
      "NaN",
      "Infinity",
      "₹15000",
      "15,000",
      "abc",
      "100000000000.00", // exceeds MAX_MONETARY_AMOUNT_PAISE
      "99999999999999999", // exceeds Number.MAX_SAFE_INTEGER
    ];

    for (const candidate of alwaysInvalid) {
      expect(() => parseInrToPaise(candidate), `should reject "${candidate}"`).toThrow();
      expect(tryParseInrToPaise(candidate).ok).toBe(false);
    }

    // Zero rejected when allowZero is false
    expect(() => parseInrToPaise("0", { allowZero: false })).toThrow();
    expect(() => parseInrToPaise("0.00", { allowZero: false })).toThrow();
    expect(parseInrToPaise("0.01", { allowZero: false })).toBe(1);
  });

  it("formats integer paise with exact Indian number grouping and zero float division", () => {
    expect(formatPaiseToInr(0)).toBe("₹0.00");
    expect(formatPaiseToInr(-0)).toBe("₹0.00");
    expect(formatPaiseToInr(1)).toBe("₹0.01");
    expect(formatPaiseToInr(50)).toBe("₹0.50");
    expect(formatPaiseToInr(19_999)).toBe("₹199.99");
    expect(formatPaiseToInr(50_000)).toBe("₹500.00");
    expect(formatPaiseToInr(150_000)).toBe("₹1,500.00");
    expect(formatPaiseToInr(200_000)).toBe("₹2,000.00");
    expect(formatPaiseToInr(1_300_000)).toBe("₹13,000.00");
    expect(formatPaiseToInr(1_450_000)).toBe("₹14,500.00");
    expect(formatPaiseToInr(1_500_000)).toBe("₹15,000.00");
    expect(formatPaiseToInr(10_000_000)).toBe("₹1,00,000.00");
    expect(formatPaiseToInr(1_000_000_000)).toBe("₹1,00,00,000.00");
    expect(formatPaiseToInr(-50_000)).toBe("-₹500.00");
    expect(formatPaiseToInr(-1)).toBe("-₹0.01");
    expect(formatPaiseToInr(-10_000_050)).toBe("-₹1,00,000.50");

    // Rejects non-integer / unsafe values
    expect(() => formatPaiseToInr(12.5)).toThrow();
    expect(() => formatPaiseToInr(Number.NaN)).toThrow();
    expect(() => formatPaiseToInr(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("converts paise to editable INR decimal input strings without floating-point math", () => {
    expect(paiseToInputString(0)).toBe("0.00");
    expect(paiseToInputString(1)).toBe("0.01");
    expect(paiseToInputString(19_999)).toBe("199.99");
    expect(paiseToInputString(1_500_000)).toBe("15000.00");
    expect(() => paiseToInputString(-1)).toThrow();
    expect(() => paiseToInputString(1.5)).toThrow();
  });

  it("verifies the canonical ₹15,000 project finance acceptance scenario", () => {
    const summary = calculateProjectFinanceSummary({
      contractAmountPaise: parseInrToPaise("15000"),
      activePaymentAmountsPaise: [parseInrToPaise("2000", { allowZero: false })],
      activeExpenseAmountsPaise: [parseInrToPaise("500", { allowZero: false })],
    });

    expect(summary.contractAmountPaise).toBe(1_500_000);
    expect(summary.totalReceivedPaise).toBe(200_000);
    expect(summary.outstandingAmountPaise).toBe(1_300_000);
    expect(summary.overpaidAmountPaise).toBe(0);
    expect(summary.projectExpensesPaise).toBe(50_000);
    expect(summary.availableProjectCashPaise).toBe(150_000);
    expect(summary.projectProfitPaise).toBe(1_450_000);

    expect(formatPaiseToInr(summary.contractAmountPaise)).toBe("₹15,000.00");
    expect(formatPaiseToInr(summary.totalReceivedPaise)).toBe("₹2,000.00");
    expect(formatPaiseToInr(summary.outstandingAmountPaise)).toBe("₹13,000.00");
    expect(formatPaiseToInr(summary.projectExpensesPaise)).toBe("₹500.00");
    expect(formatPaiseToInr(summary.availableProjectCashPaise)).toBe("₹1,500.00");
    expect(formatPaiseToInr(summary.projectProfitPaise)).toBe("₹14,500.00");
  });

  it("handles multiple payments, multiple expenses, and fractional paise accurately", () => {
    const summary = calculateProjectFinanceSummary({
      contractAmountPaise: parseInrToPaise("15000.00"),
      activePaymentAmountsPaise: [
        parseInrToPaise("2000.01", { allowZero: false }),
        parseInrToPaise("3000.99", { allowZero: false }),
        parseInrToPaise("199.99", { allowZero: false }),
        parseInrToPaise("0.01", { allowZero: false }),
      ],
      activeExpenseAmountsPaise: [
        parseInrToPaise("500.01", { allowZero: false }),
        parseInrToPaise("199.99", { allowZero: false }),
      ],
    });

    expect(summary.totalReceivedPaise).toBe(520_100);
    expect(summary.outstandingAmountPaise).toBe(979_900);
    expect(summary.projectExpensesPaise).toBe(70_000);
    expect(summary.availableProjectCashPaise).toBe(450_100);
    expect(summary.projectProfitPaise).toBe(1_430_000);
    expect(summary.activePaymentCount).toBe(4);
    expect(summary.activeExpenseCount).toBe(2);
  });

  it("clamps outstanding amount to 0 on overpayment while preserving signed available cash and profit", () => {
    const overpaid = calculateProjectFinanceSummary({
      contractAmountPaise: 1_000_000,
      activePaymentAmountsPaise: [600_000, 600_000],
      activeExpenseAmountsPaise: [100_000],
    });
    expect(overpaid.outstandingAmountPaise).toBe(0);
    expect(overpaid.overpaidAmountPaise).toBe(200_000);
    expect(overpaid.availableProjectCashPaise).toBe(1_100_000);
    expect(overpaid.projectProfitPaise).toBe(900_000);

    // Negative available project cash when expenses precede client payments
    const negativeCash = calculateProjectFinanceSummary({
      contractAmountPaise: 1_500_000,
      activePaymentAmountsPaise: [],
      activeExpenseAmountsPaise: [250_000],
    });
    expect(negativeCash.availableProjectCashPaise).toBe(-250_000);
    expect(negativeCash.projectProfitPaise).toBe(1_250_000);

    // Negative project profit when expenses exceed contract value
    const negativeProfit = calculateProjectFinanceFromTotals({
      contractAmountPaise: 500_000,
      totalReceivedPaise: 500_000,
      projectExpensesPaise: 650_000,
    });
    expect(negativeProfit.outstandingAmountPaise).toBe(0);
    expect(negativeProfit.availableProjectCashPaise).toBe(-150_000);
    expect(negativeProfit.projectProfitPaise).toBe(-150_000);
  });
});
