import { describe, expect, it } from "vitest";
import { calculateSimplifiedProjectFinance } from "@/lib/money-simplified";
import {
  addCustomFieldSchema,
  createProjectExpenseSchema,
  createProjectPaymentSchema,
  createSimplifiedProjectSchema,
} from "@/lib/validators/simplified-projects";
import { assertMemberAccess, AuthError } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

describe("Stage 3 — Project & Finance Calculations", () => {
  it("computes received, pending, expenses, commission, profit, and available cash in integer paise", () => {
    const summary = calculateSimplifiedProjectFinance({
      contractAmountPaise: 100_000_00, // ₹1,00,000.00
      paymentAmountsPaise: [40_000_00, 25_000_50], // ₹65,000.50
      expenses: [
        { amountPaise: 10_000_00, category: "Commission" },
        { amountPaise: 5_000_25, category: "Domain / Hosting" },
      ],
    });

    expect(summary.contractAmountPaise).toBe(100_000_00);
    expect(summary.receivedPaise).toBe(65_000_50);
    expect(summary.pendingPaise).toBe(34_999_50);
    expect(summary.overpaymentPaise).toBe(0);
    expect(summary.totalExpensesPaise).toBe(15_000_25);
    expect(summary.commissionExpensesPaise).toBe(10_000_00);
    expect(summary.profitPaise).toBe(84_999_75);
    expect(summary.availableCashPaise).toBe(50_000_25);
  });

  it("handles overpayments explicitly without negative pending", () => {
    const summary = calculateSimplifiedProjectFinance({
      contractAmountPaise: 50_000_00,
      paymentAmountsPaise: [30_000_00, 25_000_00],
      expenses: [{ amountPaise: 60_000_00, category: "Commission" }],
    });

    expect(summary.receivedPaise).toBe(55_000_00);
    expect(summary.pendingPaise).toBe(0);
    expect(summary.overpaymentPaise).toBe(5_000_00);
    expect(summary.profitPaise).toBe(-10_000_00);
    expect(summary.availableCashPaise).toBe(-5_000_00);
  });
});

describe("Stage 3 — Validators & Access Control", () => {
  it("validates project creation with only project name required", () => {
    const minimal = createSimplifiedProjectSchema.safeParse({
      name: "Simple Website",
    });
    expect(minimal.success).toBe(true);
    if (minimal.success) {
      expect(minimal.data.status).toBe("ACTIVE");
      expect(minimal.data.contractAmountInr).toBe("0");
    }
  });

  it("rejects invalid amounts and invalid calendar dates", () => {
    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        amountInr: "0",
        paymentDate: "2026-12-23",
      }).success,
    ).toBe(false);

    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        amountInr: "100.123",
        paymentDate: "2026-12-23",
      }).success,
    ).toBe(false);

    expect(
      createProjectExpenseSchema.safeParse({
        projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        description: "Invalid date",
        amountInr: "500",
        category: "Commission",
        expenseDate: "2026-02-30",
      }).success,
    ).toBe(false);

    expect(
      addCustomFieldSchema.safeParse({
        projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        fieldName: "",
        fieldValue: "Next.js",
      }).success,
    ).toBe(false);
  });

  it("grants equal operational access to both SUPER_ADMIN and MEMBER accounts", () => {
    const base: Omit<AuthenticatedUser, "role" | "username"> = {
      id: 1,
      publicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      displayName: "User",
      isActive: true,
      lastLoginAt: null,
      sessionId: 1,
      sessionPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      sessionExpiresAt: new Date(Date.now() + 86_400_000),
    };

    expect(
      assertMemberAccess({ ...base, username: "admin", role: "SUPER_ADMIN" })
        .username,
    ).toBe("admin");
    expect(
      assertMemberAccess({ ...base, username: "vyshnavmt", role: "MEMBER" })
        .username,
    ).toBe("vyshnavmt");
    expect(() =>
      assertMemberAccess({
        ...base,
        username: "disabled",
        role: "MEMBER",
        isActive: false,
      }),
    ).toThrowError(AuthError);
  });
});
