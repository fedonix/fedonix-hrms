import { z } from "zod";

const optionalLoginUrlSchema = z
  .string()
  .trim()
  .max(500, "Login URL must be at most 500 characters.")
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
    { message: "Login URL must start with http:// or https://." },
  );

export const credentialFieldInputSchema = z.object({
  publicId: z
    .string()
    .length(26)
    .optional()
    .nullable()
    .transform((v) => v || null),
  fieldName: z
    .string()
    .trim()
    .min(1, "Field name is required.")
    .max(120, "Field name must be at most 120 characters."),
  fieldValue: z
    .string()
    .max(4000, "Field value must be at most 4000 characters."),
  isSensitive: z.boolean().default(false),
  keepExistingSecret: z.boolean().optional().default(false),
});

export const createSimplifiedCredentialSchema = z
  .object({
    projectPublicId: z.string().length(26, "Invalid project identifier."),
    name: z
      .string()
      .trim()
      .min(1, "Credential name is required.")
      .max(160, "Credential name must be at most 160 characters."),
    loginUrl: optionalLoginUrlSchema,
    fields: z
      .array(credentialFieldInputSchema)
      .min(1, "Add at least one credential field."),
  })
  .superRefine((data, ctx) => {
    for (const [idx, f] of data.fields.entries()) {
      if (f.fieldValue.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fields", idx, "fieldValue"],
          message: `Value for "${f.fieldName || "field"}" is required.`,
        });
      }
    }
  });

export const updateSimplifiedCredentialSchema = z
  .object({
    credentialPublicId: z.string().length(26, "Invalid credential identifier."),
    name: z
      .string()
      .trim()
      .min(1, "Credential name is required.")
      .max(160, "Credential name must be at most 160 characters."),
    loginUrl: optionalLoginUrlSchema,
    fields: z
      .array(credentialFieldInputSchema)
      .min(1, "Add at least one credential field."),
  })
  .superRefine((data, ctx) => {
    for (const [idx, f] of data.fields.entries()) {
      if (!f.keepExistingSecret && f.fieldValue.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["fields", idx, "fieldValue"],
          message: `Value for "${f.fieldName || "field"}" is required.`,
        });
      }
    }
  });
