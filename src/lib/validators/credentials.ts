import { z } from "zod";
import {
  CREDENTIAL_FIELD_TYPES,
  type CredentialFieldType,
  type CredentialStatus,
} from "@/lib/constants/enums";
import { emptyToNull } from "@/lib/validators/clients";

export const SUGGESTED_CREDENTIAL_PLATFORMS = [
  "Hostinger",
  "GoDaddy",
  "Cloudflare",
  "WordPress Admin",
  "Shopify",
  "WooCommerce",
  "Google Workspace / Gmail",
  "Zoho Mail",
  "cPanel / WHM",
  "Namecheap",
  "AWS",
  "Vercel",
  "Supabase",
  "TiDB Cloud",
  "GitHub",
  "Stripe",
  "Razorpay",
  "Meta Business Suite",
  "Instagram Business",
] as const;

export const SUGGESTED_CREDENTIAL_CATEGORIES = [
  "Website Admin / CMS",
  "Hosting",
  "Domain Registrar",
  "Business Email",
  "E-commerce",
  "Social Media",
  "Database",
  "API Keys & Tokens",
  "Cloud & DevOps",
  "Other",
] as const;

export const CREDENTIAL_FIELD_TYPE_LABELS: Record<CredentialFieldType, string> =
  {
    TEXT: "Text",
    SECRET: "Secret (Encrypted)",
    URL: "URL",
    EMAIL: "Email",
    NUMBER: "Number",
  };

export const CREDENTIAL_STATUS_LABELS: Record<CredentialStatus, string> = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const STANDARD_FIELD_KEYS = {
  PASSWORD: "password",
  RECOVERY_EMAIL: "recovery_email",
  RECOVERY_PHONE: "recovery_phone",
  NOTES: "notes",
} as const;

export type StandardFieldKey =
  (typeof STANDARD_FIELD_KEYS)[keyof typeof STANDARD_FIELD_KEYS];

export function isValidHttpUrl(val: string): boolean {
  try {
    const parsed = new URL(val);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const PHONE_REGEX = /^\+?[0-9\s\-().]{6,32}$/;
const NUMBER_STRING_REGEX = /^-?\d+(\.\d+)?$/;

const optionalText = (maxLen: number, label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLen, `${label} must be at most ${maxLen} characters.`)
      .nullable(),
  );

const optionalHttpUrl = z.preprocess(
  emptyToNull,
  z
    .string()
    .max(512, "Login URL must be at most 512 characters.")
    .refine(isValidHttpUrl, {
      message: "Login URL must be a valid http:// or https:// URL.",
    })
    .nullable(),
);

const optionalEmail = (label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(191, `${label} must be at most 191 characters.`)
      .email(`Please enter a valid ${label.toLowerCase()}.`)
      .nullable(),
  );

const optionalPhone = (label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(32, `${label} must be at most 32 characters.`)
      .regex(
        PHONE_REGEX,
        `${label} must contain valid digits (6–32 characters, optional + prefix).`,
      )
      .nullable(),
  );

const optionalUlid = z.preprocess(
  emptyToNull,
  z.string().length(26, "Invalid project identifier.").nullable(),
);

function validateCustomFieldValue(
  fieldType: CredentialFieldType,
  value: string,
  ctx: z.RefinementCtx,
  path: PropertyKey[],
) {
  if (fieldType === "URL" && !isValidHttpUrl(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "URL custom fields must use http:// or https://.",
    });
  } else if (fieldType === "EMAIL") {
    const emailCheck = z.string().email().safeParse(value);
    if (!emailCheck.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path,
        message: "Email custom fields must be a valid email address.",
      });
    }
  } else if (fieldType === "NUMBER" && !NUMBER_STRING_REGEX.test(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path,
      message: "Number custom fields must contain a valid numeric value.",
    });
  }
}

export const createCustomFieldSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "Custom field label is required.")
      .max(120, "Custom field label must be at most 120 characters."),
    fieldType: z.enum(CREDENTIAL_FIELD_TYPES).default("TEXT"),
    isEncrypted: z.boolean().optional().default(false),
    includeInHandover: z.boolean().optional().default(false),
    value: z
      .string()
      .transform((v) => v.trim())
      .pipe(
        z
          .string()
          .min(1, "Custom field value is required.")
          .max(10000, "Custom field value is too long."),
      ),
  })
  .superRefine((field, ctx) => {
    validateCustomFieldValue(field.fieldType, field.value, ctx, ["value"]);
  })
  .transform((field) => ({
    ...field,
    // Hard server invariant: SECRET custom fields are ALWAYS encrypted
    isEncrypted: field.fieldType === "SECRET" ? true : field.isEncrypted,
  }));

export const SECRET_EDIT_MODES = ["KEEP_EXISTING", "REPLACE", "CLEAR"] as const;
export type SecretEditMode = (typeof SECRET_EDIT_MODES)[number];

const standardSecretEditSchema = (
  label: string,
  maxLen: number,
  extraValidator?: (val: string) => string | null,
) =>
  z
    .object({
      mode: z.enum(SECRET_EDIT_MODES).default("KEEP_EXISTING"),
      value: z.preprocess(emptyToNull, z.string().max(maxLen).nullable()).optional(),
    })
    .superRefine((data, ctx) => {
      if (data.mode === "REPLACE") {
        if (!data.value) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["value"],
            message: `${label} value is required when replacing.`,
          });
          return;
        }
        if (extraValidator) {
          const errMsg = extraValidator(data.value);
          if (errMsg) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["value"],
              message: errMsg,
            });
          }
        }
      }
    });

export const editCustomFieldSchema = z
  .object({
    publicId: z.preprocess(
      emptyToNull,
      z.string().length(26, "Invalid field identifier.").nullable(),
    ),
    label: z
      .string()
      .trim()
      .min(1, "Custom field label is required.")
      .max(120, "Custom field label must be at most 120 characters."),
    fieldType: z.enum(CREDENTIAL_FIELD_TYPES).default("TEXT"),
    isEncrypted: z.boolean().optional().default(false),
    includeInHandover: z.boolean().optional().default(false),
    valueMode: z.enum(["KEEP_EXISTING", "REPLACE"]).default("REPLACE"),
    value: z.preprocess(emptyToNull, z.string().max(10000).nullable()).optional(),
  })
  .superRefine((field, ctx) => {
    if (!field.publicId && field.valueMode === "KEEP_EXISTING") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "New custom fields must include a value.",
      });
      return;
    }
    if (field.valueMode === "REPLACE") {
      if (!field.value) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["value"],
          message: `Value is required for custom field "${field.label}".`,
        });
        return;
      }
      validateCustomFieldValue(field.fieldType, field.value, ctx, ["value"]);
    }
  })
  .transform((field) => ({
    ...field,
    isEncrypted: field.fieldType === "SECRET" ? true : field.isEncrypted,
  }));

const baseMetadataSchema = z.object({
  clientPublicId: z.string().length(26, "Please select a valid client."),
  projectPublicId: optionalUlid,
  name: z
    .string()
    .trim()
    .min(2, "Credential name must be at least 2 characters.")
    .max(160, "Credential name must be at most 160 characters."),
  platform: z
    .string()
    .trim()
    .min(1, "Platform / provider is required.")
    .max(120, "Platform / provider must be at most 120 characters."),
  category: optionalText(80, "Category"),
  loginUrl: optionalHttpUrl,
  username: optionalText(191, "Username"),
  email: optionalEmail("Email"),
  accountId: optionalText(160, "Account ID"),
  handoverEligible: z.boolean().optional().default(false),
});

export const createCredentialSchema = baseMetadataSchema.extend({
  password: optionalText(4096, "Password"),
  passwordIncludeInHandover: z.boolean().optional().default(false),
  recoveryEmail: optionalEmail("Recovery email"),
  recoveryPhone: optionalPhone("Recovery phone"),
  notes: optionalText(10000, "Internal notes"),
  customFields: z
    .array(createCustomFieldSchema)
    .max(50, "Maximum 50 custom fields per credential.")
    .optional()
    .default([]),
});

export const updateCredentialSchema = baseMetadataSchema.extend({
  credentialPublicId: z.string().length(26, "Invalid credential identifier."),
  expectedRecordVersion: z.coerce
    .number()
    .int()
    .min(1, "Invalid record version."),
  password: standardSecretEditSchema("Password", 4096).default({
    mode: "KEEP_EXISTING",
  }),
  passwordIncludeInHandover: z.boolean().optional().default(false),
  recoveryEmail: standardSecretEditSchema(
    "Recovery email",
    191,
    (val) =>
      z.string().email().safeParse(val).success
        ? null
        : "Please enter a valid recovery email address.",
  ).default({ mode: "KEEP_EXISTING" }),
  recoveryPhone: standardSecretEditSchema(
    "Recovery phone",
    32,
    (val) =>
      PHONE_REGEX.test(val)
        ? null
        : "Recovery phone must contain valid digits (6–32 characters).",
  ).default({ mode: "KEEP_EXISTING" }),
  notes: standardSecretEditSchema("Internal notes", 10000).default({
    mode: "KEEP_EXISTING",
  }),
  customFields: z
    .array(editCustomFieldSchema)
    .max(50, "Maximum 50 custom fields per credential.")
    .optional()
    .default([]),
});

export const credentialIdActionSchema = z.object({
  credentialPublicId: z.string().length(26, "Invalid credential identifier."),
});

export const CREDENTIAL_FILTER_STATUSES = ["ACTIVE", "ARCHIVED", "ALL"] as const;
export type CredentialFilterStatus =
  (typeof CREDENTIAL_FILTER_STATUSES)[number];

export const credentialListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z.enum(CREDENTIAL_FILTER_STATUSES).optional().default("ACTIVE"),
  clientPublicId: z.string().trim().max(26).optional().default(""),
  projectPublicId: z.string().trim().max(26).optional().default(""),
  platform: z.string().trim().max(120).optional().default(""),
  category: z.string().trim().max(80).optional().default(""),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(50).optional().default(20),
});

export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;
export type UpdateCredentialInput = z.infer<typeof updateCredentialSchema>;
export type CredentialListFilterInput = z.infer<
  typeof credentialListFilterSchema
>;
