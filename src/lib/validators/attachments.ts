import { z } from "zod";
import {
  ALLOWED_RECEIPT_FORMATS,
  ALLOWED_RECEIPT_MIME_TYPES,
  ATTACHMENT_RESOURCE_TYPES,
  ATTACHMENT_TRANSACTION_TYPES,
  DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
  type AllowedReceiptMimeType,
  type AttachmentTransactionType,
} from "@/lib/constants/enums";

export const ATTACHMENT_TRANSACTION_LABELS: Record<
  AttachmentTransactionType,
  string
> = {
  PROJECT_PAYMENT: "Project Payment",
  PROJECT_EXPENSE: "Project Expense",
  COMPANY_EXPENSE: "Company Expense",
  OTHER_INCOME: "Other Company Income",
  SALARY_PAYMENT: "Salary Payment",
};

export function sanitizeReceiptFilename(raw: string): string {
  const base = raw
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\r\n\0]/g, "")
    .trim();
  if (!base || base.length === 0) return "receipt";
  return base.slice(0, 200);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getExpectedFormatFromMime(mimeType: AllowedReceiptMimeType): {
  resourceType: "image" | "raw";
  defaultFormat: string;
} {
  switch (mimeType) {
    case "application/pdf":
      return { resourceType: "raw", defaultFormat: "pdf" };
    case "image/jpeg":
      return { resourceType: "image", defaultFormat: "jpg" };
    case "image/png":
      return { resourceType: "image", defaultFormat: "png" };
    case "image/webp":
      return { resourceType: "image", defaultFormat: "webp" };
  }
}

export function buildReceiptSignRequestSchema(
  maxBytes: number = DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
) {
  const maxMbLabel = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
  return z.object({
    transactionType: z.enum(ATTACHMENT_TRANSACTION_TYPES, {
      message: "Select a valid financial transaction type.",
    }),
    transactionPublicId: z
      .string()
      .length(26, "Invalid transaction identifier."),
    originalFilename: z
      .string()
      .trim()
      .min(1, "Filename is required.")
      .max(255, "Filename must be at most 255 characters.")
      .transform(sanitizeReceiptFilename),
    mimeType: z.enum(ALLOWED_RECEIPT_MIME_TYPES, {
      message: "Only PDF, JPG, JPEG, PNG, and WEBP receipts are allowed.",
    }),
    fileSizeBytes: z
      .number()
      .int()
      .positive("File must not be empty.")
      .max(maxBytes, `Receipt file size must not exceed ${maxMbLabel} MB.`),
  });
}

export const receiptSignRequestSchema = buildReceiptSignRequestSchema();

export const finalizeReceiptAttachmentSchema = z.object({
  uploadGrantToken: z
    .string()
    .min(20, "Missing or invalid upload authorization token.")
    .max(4096, "Invalid upload authorization token."),
  secureUrl: z
    .string()
    .trim()
    .max(512, "Secure URL must be at most 512 characters.")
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
      { message: "Receipt URL must be a valid HTTPS Cloudinary asset URL." },
    ),
  bytes: z.number().int().positive("Uploaded file size must be positive."),
  format: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .refine(
      (val) =>
        !val ||
        (ALLOWED_RECEIPT_FORMATS as readonly string[]).includes(val),
      { message: "Unsupported uploaded file format." },
    ),
  resourceType: z.enum(ATTACHMENT_RESOURCE_TYPES),
});

export const listAttachmentsQuerySchema = z.object({
  transactionType: z.enum(ATTACHMENT_TRANSACTION_TYPES),
  transactionPublicId: z.string().length(26, "Invalid transaction identifier."),
});

export const deleteReceiptAttachmentSchema = z.object({
  attachmentPublicId: z.string().length(26, "Invalid attachment identifier."),
  transactionType: z.enum(ATTACHMENT_TRANSACTION_TYPES),
  transactionPublicId: z.string().length(26, "Invalid transaction identifier."),
  deleteReason: z
    .string()
    .trim()
    .min(3, "Provide a brief reason (at least 3 characters) to remove this receipt.")
    .max(500, "Delete reason must be at most 500 characters."),
});

export type ReceiptSignRequestInput = z.infer<typeof receiptSignRequestSchema>;
export type FinalizeReceiptAttachmentInput = z.infer<
  typeof finalizeReceiptAttachmentSchema
>;
export type DeleteReceiptAttachmentInput = z.infer<
  typeof deleteReceiptAttachmentSchema
>;
