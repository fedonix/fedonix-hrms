import { describe, expect, it } from "vitest";
import {
  createProjectExpenseSchema,
  createProjectPaymentSchema,
  projectFinanceListFilterSchema,
  updateProjectContractSchema,
  voidProjectExpenseSchema,
  voidProjectPaymentSchema,
} from "@/lib/validators/finance";

const VALID_PROJECT_ID = "01JPROJECT0000000000000001";
const VALID_ENTRY_ID = "01JLEDGER00000000000000001";

describe("Phase 4 Finance Zod Validators", () => {
  it("validates contract amount updates including zero and rejects negative or >2 decimals", () => {
    expect(
      updateProjectContractSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        contractAmountInr: "0",
      }).success,
    ).toBe(true);

    expect(
      updateProjectContractSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        contractAmountInr: "15000.50",
      }).success,
    ).toBe(true);

    expect(
      updateProjectContractSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        contractAmountInr: "-100",
      }).success,
    ).toBe(false);

    expect(
      updateProjectContractSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        contractAmountInr: "199.999",
      }).success,
    ).toBe(false);
  });

  it("validates payment creation payloads strictly", () => {
    const valid = createProjectPaymentSchema.safeParse({
      projectPublicId: VALID_PROJECT_ID,
      paymentType: "ADVANCE",
      amountInr: "2000",
      paymentDate: "2026-12-23",
      paymentMethod: "UPI",
      referenceNumber: "UTR123456789",
      description: "Initial advance payment",
      notes: "Received via GPay",
    });
    expect(valid.success).toBe(true);

    // Zero payment rejected
    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        paymentType: "PARTIAL",
        amountInr: "0",
        paymentDate: "2026-12-23",
        paymentMethod: "CASH",
      }).success,
    ).toBe(false);

    // Invalid calendar date rejected (Feb 31)
    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        paymentType: "FINAL",
        amountInr: "199.99",
        paymentDate: "2026-02-31",
        paymentMethod: "BANK_TRANSFER",
      }).success,
    ).toBe(false);

    // Partial receipt pair rejected
    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        paymentType: "MILESTONE",
        amountInr: "5000",
        paymentDate: "2026-12-23",
        paymentMethod: "UPI",
        receiptUrl:
          "https://res.cloudinary.com/demo/image/upload/v1/fedonix/receipts/r1.jpg",
      }).success,
    ).toBe(false);

    // Non-Cloudinary receipt URL rejected
    expect(
      createProjectPaymentSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        paymentType: "MILESTONE",
        amountInr: "5000",
        paymentDate: "2026-12-23",
        paymentMethod: "UPI",
        receiptUrl: "https://evil.example.com/receipt.jpg",
        receiptPublicId: "fedonix/receipts/r1",
      }).success,
    ).toBe(false);
  });

  it("validates project expense creation with flexible custom categories", () => {
    const customCategory = createProjectExpenseSchema.safeParse({
      projectPublicId: VALID_PROJECT_ID,
      category: "Custom SSL & CDN",
      amountInr: "500",
      expenseDate: "2026-12-23",
      description: "Domain purchase for client launch",
      vendorName: "Namecheap",
      paymentMethod: "CARD",
    });
    expect(customCategory.success).toBe(true);

    // Description is mandatory
    expect(
      createProjectExpenseSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        category: "Domain",
        amountInr: "500",
        expenseDate: "2026-12-23",
        description: " ",
      }).success,
    ).toBe(false);

    // Negative / zero amount rejected
    expect(
      createProjectExpenseSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        category: "Hosting",
        amountInr: "0.00",
        expenseDate: "2026-12-23",
        description: "Monthly hosting",
      }).success,
    ).toBe(false);
  });

  it("enforces mandatory meaningful void reasons (min 5 chars) for payments and expenses", () => {
    for (const badReason of ["", "   ", "dup", "1234"]) {
      expect(
        voidProjectPaymentSchema.safeParse({
          projectPublicId: VALID_PROJECT_ID,
          paymentPublicId: VALID_ENTRY_ID,
          voidReason: badReason,
        }).success,
      ).toBe(false);

      expect(
        voidProjectExpenseSchema.safeParse({
          projectPublicId: VALID_PROJECT_ID,
          expensePublicId: VALID_ENTRY_ID,
          voidReason: badReason,
        }).success,
      ).toBe(false);
    }

    expect(
      voidProjectPaymentSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        paymentPublicId: VALID_ENTRY_ID,
        voidReason: "Duplicate UPI entry recorded twice",
      }).success,
    ).toBe(true);

    expect(
      voidProjectExpenseSchema.safeParse({
        projectPublicId: VALID_PROJECT_ID,
        expensePublicId: VALID_ENTRY_ID,
        voidReason: "Entered wrong invoice amount",
      }).success,
    ).toBe(true);
  });

  it("normalizes global project finance list filters with safe defaults", () => {
    const defaults = projectFinanceListFilterSchema.parse({});
    expect(defaults.status).toBe("ALL");
    expect(defaults.archive).toBe("ACTIVE");
    expect(defaults.balance).toBe("ALL");
    expect(defaults.page).toBe(1);
    expect(defaults.pageSize).toBe(20);
  });
});
