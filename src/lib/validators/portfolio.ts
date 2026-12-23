import { z } from "zod";
import {
  PORTFOLIO_MAX_SHARE_ITEMS,
  PORTFOLIO_SHARE_TEMPLATES,
} from "@/lib/constants/enums";

const PRIVATE_HOST_PATTERN =
  /^(localhost|.*\.local|.*\.internal|.*\.localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?f[cd][0-9a-f]{2}:.*)$/i;

/** Public live-site URL: https only, no credentials, no private hosts. */
export function isSafePublicHttpsUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (PRIVATE_HOST_PATTERN.test(url.hostname)) return false;
  if (!url.hostname.includes(".")) return false;
  return true;
}

export const publicHttpsUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(isSafePublicHttpsUrl, {
    message: "Enter a public https:// URL (no localhost, private IPs, or credentials).",
  });

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .trim()
  .min(3)
  .max(120)
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens.");

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
}

const tagList = z
  .array(z.string().trim().min(1).max(40))
  .max(12)
  .transform((arr) => Array.from(new Set(arr)));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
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

export const portfolioDraftSchema = z.object({
  title: z.string().trim().min(2).max(120),
  slug: slugSchema.optional(),
  tagline: optionalText(160),
  summary: z.string().trim().min(20, "Summary must be at least 20 characters.").max(2000),
  industry: optionalText(100),
  publicClientLabel: optionalText(160),
  services: tagList.default([]),
  technologies: tagList.default([]),
  projectUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || isSafePublicHttpsUrl(v), {
      message: "Enter a public https:// URL.",
    }),
  completedOn: optionalDate,
  isFeatured: z.boolean().default(false),
});
export type PortfolioDraftInput = z.infer<typeof portfolioDraftSchema>;

export interface PublishReadinessInput {
  status: string;
  title: string;
  summary: string;
  coverImageActive: boolean;
  coverImageHasAlt: boolean;
  projectUrl: string | null;
  approvalAttestedNow: boolean;
}

/** Pure publish gate: returns a list of blocking problems (empty = ready). */
export function getPublishBlockers(input: PublishReadinessInput): string[] {
  const problems: string[] = [];
  if (input.status !== "DRAFT") problems.push("Only DRAFT entries can be published.");
  if (input.title.trim().length < 2) problems.push("Title is required.");
  if (input.summary.trim().length < 20) problems.push("Summary must be at least 20 characters.");
  if (!input.coverImageActive) problems.push("An active cover image is required.");
  else if (!input.coverImageHasAlt) problems.push("Cover image alt text is required.");
  if (input.projectUrl !== null && !isSafePublicHttpsUrl(input.projectUrl)) {
    problems.push("Project URL must be a public https URL.");
  }
  if (!input.approvalAttestedNow) {
    problems.push("Fresh client-approval confirmation is required to publish.");
  }
  return problems;
}

export const createShareSchema = z.object({
  portfolioPublicIds: z
    .array(z.string().length(26))
    .min(1, "Select at least one project.")
    .max(PORTFOLIO_MAX_SHARE_ITEMS, `Select at most ${PORTFOLIO_MAX_SHARE_ITEMS} projects.`)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate projects selected."),
  label: optionalText(120),
  messageTemplate: z.enum(PORTFOLIO_SHARE_TEMPLATES).default("SHORT"),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type CreateShareInput = z.infer<typeof createShareSchema>;

export const PORTFOLIO_FILTER_STATUSES = [
  "ALL",
  "DRAFT",
  "PUBLISHED",
  "ARCHIVED",
] as const;
export type PortfolioFilterStatus = (typeof PORTFOLIO_FILTER_STATUSES)[number];

export const PORTFOLIO_FEATURED_FILTERS = ["ALL", "FEATURED"] as const;
export type PortfolioFeaturedFilter =
  (typeof PORTFOLIO_FEATURED_FILTERS)[number];

export const PORTFOLIO_STATUS_LABELS: Record<
  "DRAFT" | "PUBLISHED" | "ARCHIVED",
  string
> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

export const portfolioListFilterSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  status: z.enum(PORTFOLIO_FILTER_STATUSES).optional().default("ALL"),
  featured: z.enum(PORTFOLIO_FEATURED_FILTERS).optional().default("ALL"),
  industry: z.string().trim().max(100).optional().default(""),
  page: z.coerce.number().int().min(1).max(500).optional().default(1),
  pageSize: z.coerce.number().int().min(5).max(50).optional().default(15),
});
export type PortfolioListFilterInput = z.infer<typeof portfolioListFilterSchema>;

export const createPortfolioSchema = portfolioDraftSchema.extend({
  projectPublicId: z
    .string()
    .trim()
    .length(26)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});
export type CreatePortfolioInput = z.infer<typeof createPortfolioSchema>;

export const updatePortfolioSchema = portfolioDraftSchema.extend({
  portfolioPublicId: z.string().trim().length(26),
});
export type UpdatePortfolioInput = z.infer<typeof updatePortfolioSchema>;

export const portfolioIdActionSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
});

export const publishPortfolioSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  approvalConfirmed: z.literal(true, {
    message: "You must confirm client approval before publishing.",
  }),
});

export const toggleFeaturedPortfolioSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  isFeatured: z.boolean(),
});

export const reorderPortfolioSchema = z.object({
  orderedPublicIds: z
    .array(z.string().trim().length(26))
    .min(1, "At least one portfolio entry is required.")
    .max(200)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Duplicate entries in order list.",
    ),
});

export const ALLOWED_PORTFOLIO_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AllowedPortfolioImageMimeType =
  (typeof ALLOWED_PORTFOLIO_IMAGE_MIME_TYPES)[number];

export const ALLOWED_PORTFOLIO_IMAGE_FORMATS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
] as const;

export const MAX_PORTFOLIO_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export const signPortfolioImageSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: z.enum(ALLOWED_PORTFOLIO_IMAGE_MIME_TYPES, {
    message: "Only JPG, JPEG, PNG, and WebP images are allowed.",
  }),
  fileSizeBytes: z
    .number()
    .int()
    .positive("Image file must not be empty.")
    .max(
      MAX_PORTFOLIO_IMAGE_BYTES,
      "Portfolio image must not exceed 5 MB.",
    ),
});

export const finalizePortfolioImageSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  uploadGrantToken: z.string().trim().min(16),
  cloudinaryPublicId: z.string().trim().min(1).max(255),
  secureUrl: z.string().trim().url().max(512),
  fileFormat: z.enum(ALLOWED_PORTFOLIO_IMAGE_FORMATS, {
    message: "Only JPG, JPEG, PNG, and WebP formats are allowed.",
  }),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(MAX_PORTFOLIO_IMAGE_BYTES, "Portfolio image must not exceed 5 MB."),
  width: z.number().int().positive().max(20000).nullable().optional(),
  height: z.number().int().positive().max(20000).nullable().optional(),
  altText: z
    .string()
    .trim()
    .min(2, "Alt text is required (minimum 2 characters).")
    .max(200, "Alt text must be 200 characters or fewer."),
  caption: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  setAsCover: z.boolean().optional().default(false),
});

export const updatePortfolioImageSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  imagePublicId: z.string().trim().length(26),
  altText: z
    .string()
    .trim()
    .min(2, "Alt text is required (minimum 2 characters).")
    .max(200, "Alt text must be 200 characters or fewer."),
  caption: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const portfolioImageActionSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  imagePublicId: z.string().trim().length(26),
});

export const reorderPortfolioImagesSchema = z.object({
  portfolioPublicId: z.string().trim().length(26),
  orderedImagePublicIds: z
    .array(z.string().trim().length(26))
    .min(1)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate image IDs."),
});

export const shareIdActionSchema = z.object({
  sharePublicId: z.string().trim().length(26),
});
