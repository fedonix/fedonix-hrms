import { z } from "zod";
import { CLIENT_STATUSES, CLIENT_TYPES } from "@/lib/constants/enums";

export const SUGGESTED_BUSINESS_TYPES = [
  "E-commerce / Retail",
  "Apparel & Fashion",
  "Healthcare & Clinics",
  "Real Estate & Construction",
  "Education & Training",
  "Hospitality & Food",
  "SaaS & Technology",
  "Manufacturing & Logistics",
  "Professional Services",
  "Individual / Personal",
] as const;

export const CLIENT_TYPE_LABELS: Record<(typeof CLIENT_TYPES)[number], string> = {
  BUSINESS: "Business",
  INDIVIDUAL: "Individual",
};

export const CLIENT_STATUS_LABELS: Record<(typeof CLIENT_STATUSES)[number], string> = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

/**
 * Normalizes blank / whitespace-only strings to null for optional fields.
 */
export function emptyToNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return String(value).trim() || null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function optionalText(maxLength: number, fieldLabel: string) {
  return z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLength, `${fieldLabel} must be at most ${maxLength} characters.`)
      .nullable(),
  );
}

const PHONE_REGEX = /^\+?[0-9\s\-().]{6,32}$/;

function optionalPhone(fieldLabel: string) {
  return z.preprocess(
    emptyToNull,
    z
      .string()
      .max(32, `${fieldLabel} must be at most 32 characters.`)
      .regex(
        PHONE_REGEX,
        `${fieldLabel} must contain valid digits (6–32 characters, optional + prefix).`,
      )
      .nullable(),
  );
}

const optionalEmail = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(191, "Email must be at most 191 characters.")
    .email("Please enter a valid email address.")
    .nullable(),
);

export const clientPayloadSchema = z.object({
  clientType: z.enum(CLIENT_TYPES).default("BUSINESS"),
  displayName: z
    .string()
    .trim()
    .min(2, "Client / company name must be at least 2 characters.")
    .max(160, "Client / company name must be at most 160 characters."),
  contactPerson: optionalText(120, "Contact person"),
  businessName: optionalText(160, "Business name"),
  businessType: optionalText(100, "Business type"),
  email: optionalEmail,
  phone: optionalPhone("Phone number"),
  whatsappNumber: optionalPhone("WhatsApp number"),
  address: optionalText(2000, "Address"),
  notes: optionalText(5000, "Notes"),
});

export const createClientSchema = clientPayloadSchema;

export const updateClientSchema = clientPayloadSchema.extend({
  clientPublicId: z.string().length(26, "Invalid client identifier."),
});

export const clientIdActionSchema = z.object({
  clientPublicId: z.string().length(26, "Invalid client identifier."),
});

export const CLIENT_FILTER_STATUSES = ["ACTIVE", "ARCHIVED", "ALL"] as const;
export type ClientFilterStatus = (typeof CLIENT_FILTER_STATUSES)[number];

export const CLIENT_FILTER_TYPES = ["ALL", "BUSINESS", "INDIVIDUAL"] as const;
export type ClientFilterType = (typeof CLIENT_FILTER_TYPES)[number];

export const clientListFilterSchema = z.object({
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default(""),
  status: z.enum(CLIENT_FILTER_STATUSES).optional().default("ACTIVE"),
  clientType: z.enum(CLIENT_FILTER_TYPES).optional().default("ALL"),
  businessType: z
    .string()
    .trim()
    .max(100)
    .optional()
    .default(""),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(20),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;
export type UpdateClientInput = z.infer<typeof updateClientSchema>;
export type ClientListFilterInput = z.infer<typeof clientListFilterSchema>;

/**
 * Builds a safe https://wa.me/<digits> URL from a stored WhatsApp number, or null.
 */
export function buildWhatsAppHref(whatsappNumber: string | null): string | null {
  if (!whatsappNumber) return null;
  const digits = whatsappNumber.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}
