import { describe, expect, it } from "vitest";
import {
  adjustOpeningBalanceSchema,
  createAccountTransferSchema,
  createCompanyExpenseSchema,
  createCompanyOtherIncomeSchema,
  isForbiddenSalaryExpenseCategory,
  recordOpeningBalanceSchema,
} from "@/lib/validators/company-finance";
import {
  createEmployeeSchema,
  createSalaryPaymentSchema,
  createSalaryRevisionSchema,
  updateSalaryPeriodSchema,
} from "@/lib/validators/employees";

const VALID_ID_A = "01JPHASE5ACCOUNT0000000001";
const VALID_ID_B = "01JPHASE5ACCOUNT0000000002";

describe("Phase 5 Zod Validators & Anti-Double-Counting Input Guards", () => {
  it("blocks salary categories inside company operating expenses", () => {
    for (const blocked of [
      "Salary",
      "salaries",
      "Employee Salary",
      "Staff Salaries",
      "Monthly Salary Payment",
    ]) {
      expect(isForbiddenSalaryExpenseCategory(blocked)).toBe(true);
      const parsed = createCompanyExpenseSchema.safeParse({
        category: blocked,
        amountInr: "25000",
        expenseDate: "2026-12-23",
        description: "Attempting salary in company expenses",
        paymentMethod: "BANK_TRANSFER",
        accountPublicId: VALID_ID_A,
      });
      expect(parsed.success).toBe(false);
    }

    const ok = createCompanyExpenseSchema.safeParse({
      category: "Office Rent",
      amountInr: "8000.50",
      expenseDate: "2026-12-23",
      description: "December office rent",
      paymentMethod: "BANK_TRANSFER",
      accountPublicId: VALID_ID_A,
      // Tampered client totals must be stripped
      consolidatedBalancePaise: 999_999_999,
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(
        (ok.data as Record<string, unknown>).consolidatedBalancePaise,
      ).toBeUndefined();
    }
  });

  it("enforces opening balance zero allowance, mandatory adjustment reasons, and distinct transfer accounts", () => {
    const zeroOb = recordOpeningBalanceSchema.safeParse({
      accountPublicId: VALID_ID_A,
      amountInr: "0.00",
      effectiveDate: "2026-12-01",
      description: "Confirmed zero initial petty cash",
    });
    expect(zeroOb.success).toBe(true);

    const badAdj = adjustOpeningBalanceSchema.safeParse({
      accountPublicId: VALID_ID_A,
      deltaAmountInr: "-500",
      effectiveDate: "2026-12-05",
      reason: "fix", // < 5 chars
    });
    expect(badAdj.success).toBe(false);

    const sameAccountTransfer = createAccountTransferSchema.safeParse({
      fromAccountPublicId: VALID_ID_A,
      toAccountPublicId: VALID_ID_A,
      amountInr: "1000",
      transferDate: "2026-12-23",
      description: "Self transfer must fail",
    });
    expect(sameAccountTransfer.success).toBe(false);

    const validTransfer = createAccountTransferSchema.safeParse({
      fromAccountPublicId: VALID_ID_A,
      toAccountPublicId: VALID_ID_B,
      amountInr: "5000",
      transferDate: "2026-12-23",
      description: "Cash withdrawal for office drawer",
    });
    expect(validTransfer.success).toBe(true);
  });

  it("validates other company income receipt pairs and employee/salary rules", () => {
    const mismatchedReceipt = createCompanyOtherIncomeSchema.safeParse({
      incomeType: "VENDOR_REFUND",
      category: "Vendor Refund",
      amountInr: "500",
      receiptDate: "2026-12-23",
      description: "Hosting refund",
      paymentMethod: "BANK_TRANSFER",
      accountPublicId: VALID_ID_A,
      receiptUrl: "https://res.cloudinary.com/demo/image/upload/v1/fedonix/receipts/a.png",
      receiptPublicId: null,
    });
    expect(mismatchedReceipt.success).toBe(false);

    const badExitEmp = createEmployeeSchema.safeParse({
      fullName: "Ravi Kumar",
      designation: "Developer",
      joiningDate: "2026-06-01",
      exitDate: "2026-05-01",
      employmentStatus: "EXITED",
    });
    expect(badExitEmp.success).toBe(false);

    const goodRev = createSalaryRevisionSchema.safeParse({
      employeePublicId: VALID_ID_A,
      monthlySalaryInr: "25000.00",
      effectiveFrom: "2026-12-01",
      revisionReason: "Annual increment",
    });
    expect(goodRev.success).toBe(true);

    const dedWithoutReason = updateSalaryPeriodSchema.safeParse({
      salaryPeriodPublicId: VALID_ID_A,
      grossSalaryInr: "25000",
      deductionsInr: "1000",
      deductionReason: "",
    });
    expect(dedWithoutReason.success).toBe(false);

    // REGULAR requires salaryPeriodPublicId, ADVANCE does not
    const regNoPeriod = createSalaryPaymentSchema.safeParse({
      employeePublicId: VALID_ID_A,
      periodKey: "2026-12",
      paymentKind: "REGULAR",
      amountInr: "20000",
      paymentDate: "2026-12-31",
      paymentMethod: "BANK_TRANSFER",
      accountPublicId: VALID_ID_B,
    });
    expect(regNoPeriod.success).toBe(false);

    const advNoPeriod = createSalaryPaymentSchema.safeParse({
      employeePublicId: VALID_ID_A,
      periodKey: "2026-12",
      paymentKind: "ADVANCE",
      amountInr: "5000",
      paymentDate: "2026-12-10",
      paymentMethod: "UPI",
      accountPublicId: VALID_ID_B,
    });
    expect(advNoPeriod.success).toBe(true);
  });
});
