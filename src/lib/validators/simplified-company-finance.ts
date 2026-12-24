import { z } from "zod";
import { tryParseInrToPaise } from "@/lib/money-simplified";

const CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_REGEX = /^\d{4}-\d{2}$/;

function isValidCalendarDate(val: string): boolean {
  if (!CALENDAR_DATE_REGEX.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  );
}

function isValidMonth(val: string): boolean {
  if (!MONTH_REGEX.test(val)) return false;
  const m = Number(val.split("-")[1]);
  return m >= 1 && m <= 12;
}

const positiveInrSchema = z
  .string()
  .trim()
  .refine((v) => tryParseInrToPaise(v, { allowZero: false }).ok, {
    message: "Enter a valid INR amount greater than ₹0.00 (up to 2 decimal places).",
  });

const optionalText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const customExpenseFieldSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Custom field name is required.")
    .max(80, "Custom field name must be at most 80 characters."),
  value: z
    .string()
    .trim()
    .min(1, "Custom field value is required.")
    .max(500, "Custom field value must be at most 500 characters."),
});

export const createCompanyExpenseSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Description is required.")
    .max(500, "Description must be at most 500 characters."),
  amountInr: positiveInrSchema,
  categoryPublicId: z.string().length(26, "Invalid expense category."),
  expenseDate: z.string().trim().refine(isValidCalendarDate, {
    message: "Transaction date must be a valid YYYY-MM-DD date.",
  }),
  employeeName: optionalText(120),
  salaryMonth: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || isValidMonth(v), {
      message: "Salary month must be in YYYY-MM format.",
    }),
  notes: optionalText(2000),
  customFields: z.array(customExpenseFieldSchema).optional().default([]),
  idempotencyKey: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateCompanyExpenseSchema = createCompanyExpenseSchema.extend({
  expensePublicId: z.string().length(26, "Invalid expense identifier."),
});

export const createExpenseCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Category name is required.")
    .max(80, "Category name must be at most 80 characters."),
});

export const renameExpenseCategorySchema = z.object({
  categoryPublicId: z.string().length(26, "Invalid category identifier."),
  name: z
    .string()
    .trim()
    .min(1, "Category name is required.")
    .max(80, "Category name must be at most 80 characters."),
});

export const toggleExpenseCategorySchema = z.object({
  categoryPublicId: z.string().length(26, "Invalid category identifier."),
  isActive: z.boolean(),
});

export const createCompanyIncomeSchema = z.object({
  sourceName: z
    .string()
    .trim()
    .min(1, "Income source is required.")
    .max(120, "Income source must be at most 120 characters."),
  amountInr: positiveInrSchema,
  incomeDate: z.string().trim().refine(isValidCalendarDate, {
    message: "Transaction date must be a valid YYYY-MM-DD date.",
  }),
  description: z
    .string()
    .trim()
    .min(1, "Description is required.")
    .max(500, "Description must be at most 500 characters."),
  notes: optionalText(2000),
  idempotencyKey: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateCompanyIncomeSchema = createCompanyIncomeSchema.extend({
  incomePublicId: z.string().length(26, "Invalid income identifier."),
});
