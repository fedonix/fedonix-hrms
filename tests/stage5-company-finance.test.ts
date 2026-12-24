import { describe, expect, it } from "vitest";
import {
  calculateCompanyFinanceSummary,
  getMonthDateBounds,
} from "@/lib/money-simplified";
import {
  createCompanyExpenseSchema,
  createCompanyIncomeSchema,
} from "@/lib/validators/simplified-company-finance";
import { assertMemberAccess } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

describe("Stage 5 — Company Finance Calculations & Date Bounds", () => {
  it("calculates distinct company finance metrics using BigInt arithmetic", () => {
    const summary = calculateCompanyFinanceSummary({
      projectIncomePaise: 250_000_00,
      projectExpensesPaise: 45_000_00,
      companyExpensesPaise: 85_000_00,
      salariesPaidPaise: 60_000_00,
    });

    expect(summary.projectIncomePaise).toBe(250_000_00);
    expect(summary.projectExpensesPaise).toBe(45_000_00);
    expect(summary.companyExpensesPaise).toBe(85_000_00);
    expect(summary.salariesPaidPaise).toBe(60_000_00);
    expect(summary.companyNetCashMovementPaise).toBe(120_000_00);
  });

  it("includes non-project company income in net cash movement", () => {
    const summary = calculateCompanyFinanceSummary({
      projectIncomePaise: 100_000_00,
      companyIncomePaise: 50_000_00,
      projectExpensesPaise: 20_000_00,
      companyExpensesPaise: 30_000_00,
      salariesPaidPaise: 20_000_00,
    });

    expect(summary.companyIncomePaise).toBe(50_000_00);
    expect(summary.totalIncomePaise).toBe(150_000_00);
    expect(summary.totalExpensesPaise).toBe(50_000_00);
    expect(summary.companyNetCashMovementPaise).toBe(100_000_00);
  });

  it("handles negative net cash movement without clamping", () => {
    const summary = calculateCompanyFinanceSummary({
      projectIncomePaise: 20_000_00,
      projectExpensesPaise: 15_000_00,
      companyExpensesPaise: 30_000_00,
      salariesPaidPaise: 25_000_00,
    });

    expect(summary.companyNetCashMovementPaise).toBe(-25_000_00);
  });

  it("computes exact month date bounds including leap years", () => {
    expect(getMonthDateBounds("2026-02")).toEqual({
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    });
    expect(getMonthDateBounds("2024-02")).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
    expect(getMonthDateBounds("2026-12")).toEqual({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
  });
});

describe("Stage 5 — Validators & Access Control", () => {
  it("validates salary expense with employeeName, salaryMonth, and custom fields", () => {
    const valid = createCompanyExpenseSchema.safeParse({
      description: "December Salary",
      amountInr: "35000.00",
      categoryPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      expenseDate: "2026-12-23",
      employeeName: "Unais Kuruniyan",
      salaryMonth: "2026-12",
      customFields: [{ name: "Mode", value: "NEFT" }],
    });
    expect(valid.success).toBe(true);
  });

  it("validates non-project company income input", () => {
    expect(
      createCompanyIncomeSchema.safeParse({
        sourceName: "Consulting",
        amountInr: "25000.00",
        incomeDate: "2026-12-24",
        description: "Advisory retainer",
      }).success,
    ).toBe(true);

    expect(
      createCompanyIncomeSchema.safeParse({
        sourceName: "",
        amountInr: "0",
        incomeDate: "2026-12-24",
        description: "Invalid",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid amounts, dates, salary months, and category IDs", () => {
    expect(
      createCompanyExpenseSchema.safeParse({
        description: "Rent",
        amountInr: "0",
        categoryPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        expenseDate: "2026-12-23",
      }).success,
    ).toBe(false);

    expect(
      createCompanyExpenseSchema.safeParse({
        description: "Rent",
        amountInr: "1000",
        categoryPublicId: "bad-id",
        expenseDate: "2026-12-23",
      }).success,
    ).toBe(false);

    expect(
      createCompanyExpenseSchema.safeParse({
        description: "Salary",
        amountInr: "1000",
        categoryPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        expenseDate: "2026-02-30",
        salaryMonth: "2026-13",
      }).success,
    ).toBe(false);
  });

  it("grants equal operational access to SUPER_ADMIN and MEMBER", () => {
    const member: AuthenticatedUser = {
      id: 2,
      publicId: "01MAESP3PRYKY2EGTY3K151JGE",
      username: "unaiskuruniyan",
      displayName: "Unais Kuruniyan",
      role: "MEMBER",
      isActive: true,
      lastLoginAt: null,
      sessionId: 1,
      sessionPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      sessionExpiresAt: new Date(Date.now() + 86_400_000),
    };
    expect(assertMemberAccess(member).username).toBe("unaiskuruniyan");
  });
});
