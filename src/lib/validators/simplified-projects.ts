import { z } from "zod";
import { SIMPLIFIED_PROJECT_STATUSES } from "@/db/schema/simplified";
import { tryParseInrToPaise } from "@/lib/money-simplified";

const CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

const optionalDateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || isValidCalendarDate(v), {
    message: "Date must be a valid YYYY-MM-DD calendar date.",
  });

const requiredDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, {
    message: "Transaction date must be a valid YYYY-MM-DD calendar date.",
  });

const optionalWebsiteUrlSchema = z
  .string()
  .trim()
  .max(500, "Website URL must be at most 500 characters.")
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => {
      if (v === null) return true;
      try {
        const parsed = new URL(v);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Website URL must start with http:// or https://." },
  );

const optionalText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const nonNegativeInrSchema = z
  .string()
  .trim()
  .optional()
  .default("0")
  .transform((v) => (v.length === 0 ? "0" : v))
  .refine((v) => tryParseInrToPaise(v, { allowZero: true }).ok, {
    message: "Enter a valid non-negative INR amount (up to 2 decimal places).",
  });

export const positiveInrSchema = z
  .string()
  .trim()
  .refine((v) => tryParseInrToPaise(v, { allowZero: false }).ok, {
    message: "Enter a valid INR amount greater than ₹0.00 (up to 2 decimal places).",
  });

export const createSimplifiedProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Project name is required.")
    .max(160, "Project name must be at most 160 characters."),
  description: optionalText(2000),
  status: z.enum(SIMPLIFIED_PROJECT_STATUSES).optional().default("ACTIVE"),
  startDate: optionalDateSchema,
  completionDate: optionalDateSchema,
  websiteUrl: optionalWebsiteUrlSchema,
  bdaExecutiveName: optionalText(120),
  contractAmountInr: nonNegativeInrSchema,
});

export const updateSimplifiedProjectSchema = createSimplifiedProjectSchema.extend({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
});

export const addCustomFieldSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  fieldName: z
    .string()
    .trim()
    .min(1, "Field name is required.")
    .max(120, "Field name must be at most 120 characters."),
  fieldValue: z
    .string()
    .trim()
    .min(1, "Field value is required.")
    .max(4000, "Field value must be at most 4000 characters."),
});

export const updateCustomFieldSchema = z.object({
  fieldPublicId: z.string().length(26, "Invalid field identifier."),
  fieldName: z
    .string()
    .trim()
    .min(1, "Field name is required.")
    .max(120, "Field name must be at most 120 characters."),
  fieldValue: z
    .string()
    .trim()
    .min(1, "Field value is required.")
    .max(4000, "Field value must be at most 4000 characters."),
});

export const createProjectPaymentSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  amountInr: positiveInrSchema,
  paymentDate: requiredDateSchema,
  description: optionalText(500),
  paymentMethod: optionalText(40),
  referenceNumber: optionalText(120),
  idempotencyKey: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateProjectPaymentSchema = z.object({
  paymentPublicId: z.string().length(26, "Invalid payment identifier."),
  amountInr: positiveInrSchema,
  paymentDate: requiredDateSchema,
  description: optionalText(500),
  paymentMethod: optionalText(40),
  referenceNumber: optionalText(120),
});

export const createProjectExpenseSchema = z.object({
  projectPublicId: z.string().length(26, "Invalid project identifier."),
  description: z
    .string()
    .trim()
    .min(1, "Description is required.")
    .max(500, "Description must be at most 500 characters."),
  amountInr: positiveInrSchema,
  category: z
    .string()
    .trim()
    .min(1, "Category is required.")
    .max(80, "Category must be at most 80 characters."),
  recipient: optionalText(160),
  expenseDate: requiredDateSchema,
  notes: optionalText(2000),
  idempotencyKey: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateProjectExpenseSchema = z.object({
  expensePublicId: z.string().length(26, "Invalid expense identifier."),
  description: z
    .string()
    .trim()
    .min(1, "Description is required.")
    .max(500, "Description must be at most 500 characters."),
  amountInr: positiveInrSchema,
  category: z
    .string()
    .trim()
    .min(1, "Category is required.")
    .max(80, "Category must be at most 80 characters."),
  recipient: optionalText(160),
  expenseDate: requiredDateSchema,
  notes: optionalText(2000),
});
