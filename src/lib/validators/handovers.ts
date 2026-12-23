import { z } from "zod";
import {
  HANDOVER_ITEM_TYPES,
  HANDOVER_STATUSES,
  HANDOVER_TRAINING_STATUSES,
} from "@/lib/constants/enums";

const SECRET_HINT_PATTERNS: RegExp[] = [
  /\b(pass(word|wd|phrase)?|secret|api[_-]?key|access[_-]?key|private[_-]?key|token|otp|pin)\b\s*[:=]\s*\S+/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/,
  /\b[a-z]+:\/\/[^\s/:@]+:[^\s/@]+@/i,
];

/**
 * Best-effort heuristic. Returns true when text looks like it contains a
 * secret. NOT exhaustive: the UI also instructs operators to use the Vault.
 */
export function looksLikeSecret(text: string): boolean {
  if (!text) return false;
  if (SECRET_HINT_PATTERNS.some((re) => re.test(text))) return true;
  // Single-token high-entropy strings (>=24 chars mixing letters+digits).
  return text
    .split(/\s+/)
    .some(
      (w) =>
        w.length >= 24 &&
        !/^https?:\/\//i.test(w) &&
        /[A-Za-z]/.test(w) &&
        /\d/.test(w) &&
        /^[A-Za-z0-9+/=_-]+$/.test(w),
    );
}

export const SECRET_REJECTION_MESSAGE =
  "This looks like a secret. Store passwords, keys and tokens in the Credential Vault and reference them instead.";

const safeText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !looksLikeSecret(v), { message: SECRET_REJECTION_MESSAGE });

const optionalSafeText = (max: number) =>
  safeText(max)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), {
    message: "Use YYYY-MM-DD.",
  });

export const handoverDetailsSchema = z.object({
  hostingProvider: optionalSafeText(120),
  hostingNotes: optionalSafeText(5000),
  domainName: optionalSafeText(190),
  domainRegistrar: optionalSafeText(120),
  domainExpiresOn: optionalDate,
  dnsNotes: optionalSafeText(5000),
  trainingStatus: z.enum(HANDOVER_TRAINING_STATUSES),
  trainingDate: optionalDate,
  trainerName: optionalSafeText(120),
  trainingNotes: optionalSafeText(5000),
  handoverNotes: optionalSafeText(5000),
});
export type HandoverDetailsInput = z.infer<typeof handoverDetailsSchema>;

const optionalLink = z
  .string()
  .trim()
  .max(512)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => {
      if (v === null) return true;
      try {
        const u = new URL(v);
        return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
      } catch {
        return false;
      }
    },
    { message: "Enter a valid http(s) link without embedded credentials." },
  );

export const handoverItemSchema = z
  .object({
    itemType: z.enum(HANDOVER_ITEM_TYPES),
    title: safeText(200).refine((v) => v.length > 0, "Title is required."),
    description: optionalSafeText(1000),
    linkUrl: optionalLink,
    credentialPublicId: z.string().length(26).optional(),
    assignedUserPublicId: z.string().length(26).optional(),
    dueDate: optionalDate,
    isRequired: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.itemType === "CREDENTIAL_REFERENCE" && !val.credentialPublicId) {
      ctx.addIssue({ code: "custom", path: ["credentialPublicId"], message: "Select a credential to reference." });
    }
    if (val.itemType !== "CREDENTIAL_REFERENCE" && val.credentialPublicId) {
      ctx.addIssue({ code: "custom", path: ["credentialPublicId"], message: "Only credential references may link a credential." });
    }
    if (val.linkUrl && val.itemType !== "DELIVERABLE") {
      ctx.addIssue({ code: "custom", path: ["linkUrl"], message: "Links are only allowed on deliverables." });
    }
  });
export type HandoverItemInput = z.infer<typeof handoverItemSchema>;

export const DEFAULT_HANDOVER_CHECKLIST: readonly string[] = [
  "Final QA completed",
  "Client sign-off received",
  "Backups taken",
  "SSL certificate verified",
  "Analytics / tracking configured",
  "Admin access transferred",
];

export const completeHandoverSchema = z.object({
  confirmationText: z.literal("COMPLETE"),
  clientAcceptanceNote: optionalSafeText(500),
  clientAcceptedOn: optionalDate,
  overrideReason: optionalSafeText(500),
});

export const reopenHandoverSchema = z.object({
  reason: safeText(500).refine((v) => v.length >= 5, "Reason must be at least 5 characters."),
});

export function getHandoverCompletionBlockers(
  items: Array<{ isRequired: boolean; isDone: boolean; itemType: string }>,
  overrideReason: string | null,
): { openRequired: number; blocked: boolean } {
  const openRequired = items.filter((i) => i.isRequired && !i.isDone).length;
  return { openRequired, blocked: openRequired > 0 && !overrideReason };
}

export const HANDOVER_STATUS_LABELS: Record<(typeof HANDOVER_STATUSES)[number], string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  READY_FOR_HANDOVER: "Ready for handover",
  COMPLETED: "Completed",
};

export const HANDOVER_TRAINING_LABELS: Record<
  (typeof HANDOVER_TRAINING_STATUSES)[number],
  string
> = {
  NOT_REQUIRED: "Not required",
  PENDING: "Pending",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
};

export const HANDOVER_FILTER_STATUSES = [
  "ALL",
  ...HANDOVER_STATUSES,
] as const;
export type HandoverFilterStatus = (typeof HANDOVER_FILTER_STATUSES)[number];

export const handoverListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z.enum(HANDOVER_FILTER_STATUSES).optional().default("ALL"),
  page: z.coerce.number().int().min(1).max(500).optional().default(1),
  pageSize: z.coerce.number().int().min(5).max(50).optional().default(15),
});
export type HandoverListFilterInput = z.infer<typeof handoverListFilterSchema>;

export const createHandoverSchema = z.object({
  projectPublicId: z.string().trim().length(26),
});

export const updateHandoverDetailsSchema = handoverDetailsSchema.extend({
  handoverPublicId: z.string().trim().length(26),
  status: z
    .enum(["NOT_STARTED", "IN_PROGRESS", "READY_FOR_HANDOVER"])
    .optional(),
});

export const addHandoverItemSchema = z.object({
  handoverPublicId: z.string().trim().length(26),
  item: handoverItemSchema,
});

export const updateHandoverItemSchema = z.object({
  handoverPublicId: z.string().trim().length(26),
  itemPublicId: z.string().trim().length(26),
  title: safeText(200).refine((v) => v.length > 0, "Title is required."),
  description: optionalSafeText(1000),
  linkUrl: optionalLink,
  assignedUserPublicId: z
    .string()
    .trim()
    .length(26)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  dueDate: optionalDate,
  isRequired: z.boolean().default(true),
  deliveredToClient: z.boolean().optional(),
  deliveredOn: optionalDate,
});

export const toggleHandoverItemSchema = z.object({
  handoverPublicId: z.string().trim().length(26),
  itemPublicId: z.string().trim().length(26),
  isDone: z.boolean(),
});

export const deleteHandoverItemSchema = z.object({
  handoverPublicId: z.string().trim().length(26),
  itemPublicId: z.string().trim().length(26),
});

export const reorderHandoverItemsSchema = z.object({
  handoverPublicId: z.string().trim().length(26),
  itemType: z.enum(HANDOVER_ITEM_TYPES),
  orderedItemPublicIds: z
    .array(z.string().trim().length(26))
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate item IDs."),
});

export const completeHandoverActionSchema = completeHandoverSchema.extend({
  handoverPublicId: z.string().trim().length(26),
});

export const reopenHandoverActionSchema = reopenHandoverSchema.extend({
  handoverPublicId: z.string().trim().length(26),
});
