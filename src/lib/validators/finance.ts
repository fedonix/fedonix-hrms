import { z } from "zod";
import {
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  PROJECT_STATUSES,
  type PaymentMethod,
  type PaymentType,
} from "@/lib/constants/enums";
import { isValidCalendarDate } from "@/lib/dates";
import { tryParseInrToPaise } from "@/lib/money";
import { emptyToNull } from "@/lib/validators/clients";
import { PROJECT_ARCHIVE_FILTERS } from "@/lib/validators/projects";

export const PAYMENT_TYPE_LABELS: Record<PaymentType, string> = {
  ADVANCE: "Advance",
  MILESTONE: "Milestone",
  PARTIAL: "Partial",
  FINAL: "Final",
  OTHER: "Other",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
  CASH: "Cash",
  CARD: "Card",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

export const SUGGESTED_PROJECT_EXPENSE_CATEGORIES = [
  "Domain",
  "Hosting",
  "Plugin / License",
  "Theme / Assets",
  "API / Cloud",
  "Subcontractor",
  "Tools",
  "Other",
] as const;

export const PROJECT_FINANCE_BALANCE_FILTERS = [
  "ALL",
  "OUTSTANDING",
  "FULLY_PAID",
  "NEGATIVE_CASH",
  "NO_CONTRACT",
] as const;
export type ProjectFinanceBalanceFilter =
  (typeof PROJECT_FINANCE_BALANCE_FILTERS)[number];

const optionalText = (maxLength: number, label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLength, `${label} must be at most ${maxLength} characters.`)
      .nullable(),
  );

const requiredCalendarDate = (label: string) =>
  z
    .string()
    .trim()
    .refine(isValidCalendarDate, {
      message: `${label} must be a valid calendar date in YYYY-MM-DD format.`,
    });

export const inrNonNegativeAmountSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    const parsed = tryParseInrToPaise(val, { allowZero: true });
    if (!parsed.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.error,
      });
    }
  });

export const inrPositiveAmountSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    const parsed = tryParseInrToPaise(val, { allowZero: false });
    if (!parsed.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.error,
      });
    }
  });

const optionalReceiptUrlSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(512, "Receipt URL must be at most 512 characters.")
    .refine(
      (val) => {
        try {
          const parsed = new URL(val);
          return (
            parsed.protocol === "https:" &&
            parsed.hostname === "res.cloudinary.com"
          );
        } catch {
          return false;
        }
      },
      {
        message: "Receipt URL must be a valid HTTPS Cloudinary asset URL.",
      },
    )
    .nullable(),
);

const optionalReceiptPublicIdSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(255, "Receipt public ID must be at most 255 characters.")
    .refine((val) => !val.includes(".."), {
      message: "Invalid receipt public ID.",
    })
    .nullable(),
);

function validateReceiptPair(
  data: { receiptUrl?: string | null; receiptPublicId?: string | null },
  ctx: z.RefinementCtx,
) {
  const hasUrl = Boolean(data.receiptUrl);
  const hasPublicId = Boolean(data.receiptPublicId);
  if (hasUrl !== hasPublicId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hasUrl ? "receiptPublicId" : "receiptUrl"],
      message:
        "Both receipt URL and receipt public ID must be provided together.",
    });
  }
}

const optionalAccountPublicIdSchema = z.preprocess(
  emptyToNull,
  z.string().length(26, "Invalid account identifier.").nullable(),
);

export const updateProjectContractSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  contractAmountInr: inrNonNegativeAmountSchema,
});

export const createProjectPaymentSchema = z
  .object({
    projectPublicId: z.string().length(26, "Invalid project identifier."),
    paymentType: z.enum(PAYMENT_TYPES, {
      message: "Select a valid payment type.",
    }),
    amountInr: inrPositiveAmountSchema,
    paymentDate: requiredCalendarDate("Payment date"),
    paymentMethod: z.enum(PAYMENT_METHODS, {
      message: "Select a valid payment method.",
    }),
    accountPublicId: optionalAccountPublicIdSchema.optional().default(null),
    referenceNumber: optionalText(120, "Reference number").optional().default(null),
    description: optionalText(500, "Description").optional().default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
    receiptUrl: optionalReceiptUrlSchema.optional().default(null),
    receiptPublicId: optionalReceiptPublicIdSchema.optional().default(null),
  })
  .superRefine(validateReceiptPair);

export const voidReasonSchema = z
  .string()
  .trim()
  .min(5, "Void reason must be at least 5 characters.")
  .max(500, "Void reason must be at most 500 characters.");

export const voidProjectPaymentSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  paymentPublicId: z.string().length(26, "Invalid payment identifier."),
  voidReason: voidReasonSchema,
});

export const createProjectPaymentRefundSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  paymentPublicId: z.string().length(26, "Invalid payment identifier."),
  amountInr: inrPositiveAmountSchema,
  refundDate: requiredCalendarDate("Refund date"),
  paymentMethod: z.enum(PAYMENT_METHODS, {
    message: "Select a valid refund payment method.",
  }),
  accountPublicId: optionalAccountPublicIdSchema.optional().default(null),
  referenceNumber: optionalText(120, "Reference number").optional().default(null),
  reason: z
    .string()
    .trim()
    .min(5, "Refund reason must be at least 5 characters.")
    .max(500, "Refund reason must be at most 500 characters."),
  notes: optionalText(5000, "Notes").optional().default(null),
});

export const voidProjectPaymentRefundSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  refundPublicId: z.string().length(26, "Invalid refund identifier."),
  voidReason: voidReasonSchema,
});

export const createProjectExpenseSchema = z
  .object({
    projectPublicId: z.string().length(26, "Invalid project identifier."),
    category: z
      .string()
      .trim()
      .min(2, "Expense category must be at least 2 characters.")
      .max(80, "Expense category must be at most 80 characters."),
    amountInr: inrPositiveAmountSchema,
    expenseDate: requiredCalendarDate("Expense date"),
    description: z
      .string()
      .trim()
      .min(2, "Expense description must be at least 2 characters.")
      .max(500, "Expense description must be at most 500 characters."),
    vendorName: optionalText(160, "Paid to / Vendor").optional().default(null),
    paymentMethod: z.enum(PAYMENT_METHODS).optional().default("UPI"),
    accountPublicId: optionalAccountPublicIdSchema.optional().default(null),
    referenceNumber: optionalText(120, "Reference number").optional().default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
    receiptUrl: optionalReceiptUrlSchema.optional().default(null),
    receiptPublicId: optionalReceiptPublicIdSchema.optional().default(null),
  })
  .superRefine(validateReceiptPair);

export const voidProjectExpenseSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  expensePublicId: z.string().length(26, "Invalid expense identifier."),
  voidReason: voidReasonSchema,
});

export const projectFinanceListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z
    .union([z.literal("ALL"), z.enum(PROJECT_STATUSES)])
    .optional()
    .default("ALL"),
  archive: z.enum(PROJECT_ARCHIVE_FILTERS).optional().default("ACTIVE"),
  clientPublicId: z.string().trim().max(26).optional().default(""),
  balance: z.enum(PROJECT_FINANCE_BALANCE_FILTERS).optional().default("ALL"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(20),
});

export type UpdateProjectContractInput = z.infer<
  typeof updateProjectContractSchema
>;
export type CreateProjectPaymentInput = z.infer<
  typeof createProjectPaymentSchema
>;
export type VoidProjectPaymentInput = z.infer<typeof voidProjectPaymentSchema>;
export type CreateProjectPaymentRefundInput = z.infer<
  typeof createProjectPaymentRefundSchema
>;
export type VoidProjectPaymentRefundInput = z.infer<
  typeof voidProjectPaymentRefundSchema
>;
export type CreateProjectExpenseInput = z.infer<
  typeof createProjectExpenseSchema
>;
export type VoidProjectExpenseInput = z.infer<typeof voidProjectExpenseSchema>;
export type ProjectFinanceListFilterInput = z.infer<
  typeof projectFinanceListFilterSchema
>;
