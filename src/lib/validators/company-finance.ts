import { z } from "zod";
import {
  FINANCIAL_ACCOUNT_STATUSES,
  FINANCIAL_ACCOUNT_TYPES,
  LEDGER_SOURCE_TYPES,
  OTHER_INCOME_TYPES,
  PAYMENT_METHODS,
  type FinancialAccountType,
  type LedgerSourceType,
  type OtherIncomeType,
} from "@/lib/constants/enums";
import { isValidCalendarDate, isValidSalaryPeriod } from "@/lib/dates";
import { tryParseSignedInrDeltaToPaise } from "@/lib/money";
import { emptyToNull } from "@/lib/validators/clients";
import {
  inrNonNegativeAmountSchema,
  inrPositiveAmountSchema,
  voidReasonSchema,
} from "@/lib/validators/finance";

export const FINANCIAL_ACCOUNT_TYPE_LABELS: Record<
  FinancialAccountType,
  string
> = {
  BANK: "Bank Account",
  CASH: "Cash",
  UPI: "UPI Account",
};

export const OTHER_INCOME_TYPE_LABELS: Record<OtherIncomeType, string> = {
  SERVICE_INCOME: "Non-Project Service",
  VENDOR_REFUND: "Vendor Refund",
  COMMISSION: "Commission / Referral",
  INTEREST: "Bank Interest",
  OTHER_RECEIPT: "Other Receipt",
};

export const LEDGER_SOURCE_TYPE_LABELS: Record<LedgerSourceType, string> = {
  OPENING_BALANCE: "Opening Balance",
  OPENING_BALANCE_ADJUSTMENT: "Opening Balance Adj.",
  PROJECT_PAYMENT: "Project Payment",
  PROJECT_EXPENSE: "Project Expense",
  COMPANY_EXPENSE: "Company Expense",
  OTHER_INCOME: "Other Income",
  SALARY_PAYMENT: "Salary Payment",
  ACCOUNT_TRANSFER: "Internal Transfer",
  CLIENT_REFUND: "Client Refund",
  LEDGER_ADJUSTMENT: "Ledger Adjustment",
};

export const SUGGESTED_COMPANY_EXPENSE_CATEGORIES = [
  "Office Rent",
  "Electricity",
  "Internet",
  "Software Subscriptions",
  "Tools & Equipment",
  "Marketing",
  "Travel",
  "Stationery",
  "Maintenance",
  "Other",
] as const;

export const SUGGESTED_OTHER_INCOME_CATEGORIES = [
  "Non-Project Service",
  "Vendor Refund",
  "Commission / Referral",
  "Bank Interest",
  "Asset Sale",
  "Other Receipt",
] as const;

const FORBIDDEN_SALARY_CATEGORY_PATTERN =
  /^\s*(?:employee\s+|staff\s+|monthly\s+)?salar(?:y|ies)(?:\s+payment|\s+payout|\s+advance)?\s*$/i;

export function isForbiddenSalaryExpenseCategory(category: string): boolean {
  return FORBIDDEN_SALARY_CATEGORY_PATTERN.test(category.trim());
}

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

export const signedInrDeltaSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    const parsed = tryParseSignedInrDeltaToPaise(val);
    if (!parsed.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.error,
      });
    }
  });

export const createFinancialAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Account name must be at least 2 characters.")
    .max(120, "Account name must be at most 120 characters."),
  accountType: z.enum(FINANCIAL_ACCOUNT_TYPES, {
    message: "Select a valid account type.",
  }),
  institutionName: optionalText(120, "Bank / provider name")
    .optional()
    .default(null),
  accountMask: optionalText(32, "Account mask / label")
    .optional()
    .default(null),
  notes: optionalText(2000, "Notes").optional().default(null),
});

export const updateFinancialAccountSchema = z.object({
  accountPublicId: z.string().length(26, "Invalid account identifier."),
  name: z
    .string()
    .trim()
    .min(2, "Account name must be at least 2 characters.")
    .max(120, "Account name must be at most 120 characters."),
  institutionName: optionalText(120, "Bank / provider name")
    .optional()
    .default(null),
  accountMask: optionalText(32, "Account mask / label")
    .optional()
    .default(null),
  notes: optionalText(2000, "Notes").optional().default(null),
});

export const toggleFinancialAccountStatusSchema = z.object({
  accountPublicId: z.string().length(26, "Invalid account identifier."),
  status: z.enum(FINANCIAL_ACCOUNT_STATUSES),
});

export const recordOpeningBalanceSchema = z.object({
  accountPublicId: z.string().length(26, "Invalid account identifier."),
  amountInr: inrNonNegativeAmountSchema,
  effectiveDate: requiredCalendarDate("Effective date"),
  description: z
    .string()
    .trim()
    .min(3, "Description must be at least 3 characters.")
    .max(500, "Description must be at most 500 characters."),
});

export const adjustOpeningBalanceSchema = z.object({
  accountPublicId: z.string().length(26, "Invalid account identifier."),
  deltaAmountInr: signedInrDeltaSchema,
  effectiveDate: requiredCalendarDate("Adjustment date"),
  reason: z
    .string()
    .trim()
    .min(5, "Adjustment reason must be at least 5 characters.")
    .max(500, "Adjustment reason must be at most 500 characters."),
  description: optionalText(500, "Description").optional().default(null),
});

export const reconcileHistoricalLedgerAccountSchema = z.object({
  ledgerEntryPublicId: z.string().length(26, "Invalid ledger entry identifier."),
  accountPublicId: z.string().length(26, "Invalid account identifier."),
  reason: z
    .string()
    .trim()
    .min(5, "Reconciliation reason must be at least 5 characters.")
    .max(500, "Reconciliation reason must be at most 500 characters."),
});

export const createCompanyExpenseSchema = z
  .object({
    category: z
      .string()
      .trim()
      .min(2, "Expense category must be at least 2 characters.")
      .max(80, "Expense category must be at most 80 characters.")
      .refine((val) => !isForbiddenSalaryExpenseCategory(val), {
        message:
          "Employee salaries must be recorded in Salary Management (/finance/salaries) to prevent double-counting.",
      }),
    amountInr: inrPositiveAmountSchema,
    expenseDate: requiredCalendarDate("Expense date"),
    description: z
      .string()
      .trim()
      .min(2, "Description must be at least 2 characters.")
      .max(500, "Description must be at most 500 characters."),
    vendorName: optionalText(160, "Vendor / payee").optional().default(null),
    paymentMethod: z.enum(PAYMENT_METHODS, {
      message: "Select a valid payment method.",
    }),
    accountPublicId: z.string().length(26, "Select a valid account."),
    referenceNumber: optionalText(120, "Reference number")
      .optional()
      .default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
    receiptUrl: optionalReceiptUrlSchema.optional().default(null),
    receiptPublicId: optionalReceiptPublicIdSchema.optional().default(null),
  })
  .superRefine(validateReceiptPair);

export const voidCompanyExpenseSchema = z.object({
  expensePublicId: z.string().length(26, "Invalid company expense identifier."),
  voidReason: voidReasonSchema,
});

export const createCompanyOtherIncomeSchema = z
  .object({
    incomeType: z.enum(OTHER_INCOME_TYPES, {
      message: "Select a valid income type.",
    }),
    category: z
      .string()
      .trim()
      .min(2, "Category must be at least 2 characters.")
      .max(80, "Category must be at most 80 characters."),
    amountInr: inrPositiveAmountSchema,
    receiptDate: requiredCalendarDate("Receipt date"),
    description: z
      .string()
      .trim()
      .min(2, "Description must be at least 2 characters.")
      .max(500, "Description must be at most 500 characters."),
    payerName: optionalText(160, "Payer / source").optional().default(null),
    paymentMethod: z.enum(PAYMENT_METHODS, {
      message: "Select a valid payment method.",
    }),
    accountPublicId: z.string().length(26, "Select a valid account."),
    referenceNumber: optionalText(120, "Reference number")
      .optional()
      .default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
    receiptUrl: optionalReceiptUrlSchema.optional().default(null),
    receiptPublicId: optionalReceiptPublicIdSchema.optional().default(null),
  })
  .superRefine(validateReceiptPair);

export const voidCompanyOtherIncomeSchema = z.object({
  incomePublicId: z.string().length(26, "Invalid income identifier."),
  voidReason: voidReasonSchema,
});

export const createAccountTransferSchema = z
  .object({
    fromAccountPublicId: z.string().length(26, "Select a source account."),
    toAccountPublicId: z.string().length(26, "Select a destination account."),
    amountInr: inrPositiveAmountSchema,
    transferDate: requiredCalendarDate("Transfer date"),
    description: z
      .string()
      .trim()
      .min(3, "Description must be at least 3 characters.")
      .max(500, "Description must be at most 500 characters."),
    referenceNumber: optionalText(120, "Reference number")
      .optional()
      .default(null),
    notes: optionalText(5000, "Notes").optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.fromAccountPublicId === data.toAccountPublicId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["toAccountPublicId"],
        message: "Source and destination accounts must be different.",
      });
    }
  });

export const voidAccountTransferSchema = z.object({
  transferPublicId: z.string().length(26, "Invalid transfer identifier."),
  voidReason: voidReasonSchema,
});

const optionalCalendarDateFilter = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((val) => val === "" || isValidCalendarDate(val), {
    message: "Invalid date filter.",
  });

export const cashRegisterFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  accountPublicId: z.string().trim().max(26).optional().default(""),
  sourceType: z
    .union([z.literal("ALL"), z.enum(LEDGER_SOURCE_TYPES)])
    .optional()
    .default("ALL"),
  fromDate: optionalCalendarDateFilter,
  toDate: optionalCalendarDateFilter,
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(25),
});

export const companyExpenseFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  category: z.string().trim().max(80).optional().default(""),
  accountPublicId: z.string().trim().max(26).optional().default(""),
  fromDate: optionalCalendarDateFilter,
  toDate: optionalCalendarDateFilter,
  includeVoided: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "true"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(25),
});

export const companyIncomeFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  incomeType: z
    .union([z.literal("ALL"), z.enum(OTHER_INCOME_TYPES)])
    .optional()
    .default("ALL"),
  accountPublicId: z.string().trim().max(26).optional().default(""),
  fromDate: optionalCalendarDateFilter,
  toDate: optionalCalendarDateFilter,
  includeVoided: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "true"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(25),
});

export const REPORT_MODES = ["MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"] as const;
export type ReportMode = (typeof REPORT_MODES)[number];

export const financialReportFilterSchema = z.object({
  mode: z.enum(REPORT_MODES).optional().default("MONTHLY"),
  month: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((val) => val === "" || isValidSalaryPeriod(val), {
      message: "Month must be in YYYY-MM format.",
    }),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  fromDate: optionalCalendarDateFilter,
  toDate: optionalCalendarDateFilter,
});

export type CreateFinancialAccountInput = z.infer<
  typeof createFinancialAccountSchema
>;
export type UpdateFinancialAccountInput = z.infer<
  typeof updateFinancialAccountSchema
>;
export type RecordOpeningBalanceInput = z.infer<
  typeof recordOpeningBalanceSchema
>;
export type AdjustOpeningBalanceInput = z.infer<
  typeof adjustOpeningBalanceSchema
>;
export type CreateCompanyExpenseInput = z.infer<
  typeof createCompanyExpenseSchema
>;
export type VoidCompanyExpenseInput = z.infer<typeof voidCompanyExpenseSchema>;
export type CreateCompanyOtherIncomeInput = z.infer<
  typeof createCompanyOtherIncomeSchema
>;
export type VoidCompanyOtherIncomeInput = z.infer<
  typeof voidCompanyOtherIncomeSchema
>;
export type CreateAccountTransferInput = z.infer<
  typeof createAccountTransferSchema
>;
export type VoidAccountTransferInput = z.infer<
  typeof voidAccountTransferSchema
>;
export type CashRegisterFilterInput = z.infer<typeof cashRegisterFilterSchema>;
export type CompanyExpenseFilterInput = z.infer<
  typeof companyExpenseFilterSchema
>;
export type CompanyIncomeFilterInput = z.infer<
  typeof companyIncomeFilterSchema
>;
export type FinancialReportFilterInput = z.infer<
  typeof financialReportFilterSchema
>;
