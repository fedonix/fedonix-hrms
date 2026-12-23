import { z } from "zod";
import { USER_ROLES } from "@/lib/constants/enums";

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export const usernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(
    z
      .string()
      .min(3, "Username must be at least 3 characters.")
      .max(32, "Username must be at most 32 characters.")
      .regex(
        USERNAME_REGEX,
        "Username must start with a letter or number and use only lowercase letters, numbers, dots, underscores, or hyphens.",
      ),
  );

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, "Display name must be at least 2 characters.")
  .max(120, "Display name must be at most 120 characters.");

export const strongPasswordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters long.")
  .max(128, "Password must be at most 128 characters long.")
  .refine((val) => /[a-z]/.test(val), {
    message: "Password must include at least one lowercase letter.",
  })
  .refine((val) => /[A-Z]/.test(val), {
    message: "Password must include at least one uppercase letter.",
  })
  .refine((val) => /[0-9]/.test(val), {
    message: "Password must include at least one number.",
  });

export const loginSchema = z.object({
  username: z
    .string()
    .transform(normalizeUsername)
    .pipe(z.string().min(1, "Username is required.").max(64)),
  password: z.string().min(1, "Password is required.").max(128),
});

export const createUserSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  password: strongPasswordSchema,
  role: z.enum(USER_ROLES).default("MEMBER"),
});

export const updateUserStatusSchema = z.object({
  userPublicId: z.string().length(26, "Invalid user identifier."),
  isActive: z.boolean(),
});

export const updateUserRoleSchema = z.object({
  userPublicId: z.string().length(26, "Invalid user identifier."),
  role: z.enum(USER_ROLES),
});

export const bootstrapAccountSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  password: strongPasswordSchema,
  role: z.enum(USER_ROLES),
});

export const bootstrapUsersSchema = z
  .array(bootstrapAccountSchema)
  .length(
    6,
    "Initial bootstrap requires exactly 6 user accounts (1 SUPER_ADMIN and 5 MEMBER accounts).",
  )
  .superRefine((accounts, ctx) => {
    const superAdmins = accounts.filter((a) => a.role === "SUPER_ADMIN");
    const members = accounts.filter((a) => a.role === "MEMBER");

    if (superAdmins.length !== 1 || members.length !== 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Initial bootstrap must contain exactly 1 SUPER_ADMIN and 5 MEMBER accounts.",
      });
    }

    const seen = new Set<string>();
    for (const [index, account] of accounts.entries()) {
      if (seen.has(account.username)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, "username"],
          message: `Duplicate username detected: "${account.username}". Every account must have a unique username.`,
        });
      }
      seen.add(account.username);
    }
  });

export const openingBalanceSchema = z.object({
  amountInr: z
    .string()
    .trim()
    .regex(
      /^\d+(\.\d{1,2})?$/,
      "Enter a valid non-negative INR amount (up to 2 decimal places).",
    ),
  effectiveDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Effective date must be in YYYY-MM-DD format."),
  description: z
    .string()
    .trim()
    .min(3, "Description must be at least 3 characters.")
    .max(300, "Description must be at most 300 characters."),
});

export function parseInrToPaise(amountInr: string): number {
  const trimmed = amountInr.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error("Invalid INR amount format.");
  }
  const [wholePart = "0", decimalPart = ""] = trimmed.split(".");
  const paddedDecimal = decimalPart.padEnd(2, "0");
  const paise = Number.parseInt(wholePart, 10) * 100 + Number.parseInt(paddedDecimal, 10);
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new Error("INR amount is out of supported range.");
  }
  return paise;
}

export function formatPaiseToInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
