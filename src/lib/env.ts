import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error("src/lib/env.ts must never be imported on the client.");
}

const booleanFromEnv = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined || val === "") return true;
    return val.toLowerCase() !== "false" && val !== "0";
  });

const intFromEnv = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val === "") return fallback;
      const parsed = Number.parseInt(val, 10);
      return Number.isNaN(parsed) ? fallback : parsed;
    })
    .pipe(z.number().int().min(min).max(max));

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional().default(""),
  DATABASE_SSL: booleanFromEnv,
  DATABASE_SSL_CA: z.string().optional().default(""),
  DATABASE_POOL_LIMIT: intFromEnv(5, 1, 20),
  DATABASE_QUERY_TIMEOUT_MS: intFromEnv(10_000, 1_000, 60_000),
  SESSION_SECRET: z.string().optional().default(""),
  SESSION_MAX_AGE_DAYS: intFromEnv(7, 1, 30),
  BOOTSTRAP_USERS_FILE: z.string().optional().default(""),
  BOOTSTRAP_USERS_JSON: z.string().optional().default(""),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(""),
  CLOUDINARY_API_KEY: z.string().optional().default(""),
  CLOUDINARY_API_SECRET: z.string().optional().default(""),
  CLOUDINARY_UPLOAD_FOLDER_PREFIX: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : "fedonix")),
  CLOUDINARY_SIGNATURE_ALGORITHM: z
    .enum(["sha1", "sha256"])
    .optional()
    .default("sha256"),
  RECEIPT_MAX_FILE_SIZE_MB: intFromEnv(10, 1, 25),
  PUBLIC_SITE_URL: z.string().optional().default(""),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }
  return parsed.data;
}

export function requireDatabaseUrl(): string {
  const env = getServerEnv();
  if (!env.DATABASE_URL || !env.DATABASE_URL.startsWith("mysql://")) {
    throw new Error(
      "DATABASE_URL is missing or invalid. Set a valid TiDB/MySQL connection URL (mysql://...) in .env.local.",
    );
  }
  return env.DATABASE_URL;
}

export function isDatabaseConfigured(): boolean {
  const env = getServerEnv();
  return env.DATABASE_URL.startsWith("mysql://");
}

export function getSessionSecret(): string {
  const env = getServerEnv();
  if (env.SESSION_SECRET.length >= 32) {
    return env.SESSION_SECRET;
  }
  if (env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET must be set to at least 32 characters in production.",
    );
  }
  return "dev-only-insecure-fallback-session-secret-change-me";
}

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folderPrefix: string;
  signatureAlgorithm?: "sha1" | "sha256";
  maxReceiptFileSizeBytes?: number;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const env = getServerEnv();
  if (
    !env.CLOUDINARY_CLOUD_NAME ||
    !env.CLOUDINARY_API_KEY ||
    !env.CLOUDINARY_API_SECRET
  ) {
    return null;
  }
  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
    folderPrefix: env.CLOUDINARY_UPLOAD_FOLDER_PREFIX,
    signatureAlgorithm: env.CLOUDINARY_SIGNATURE_ALGORITHM,
    maxReceiptFileSizeBytes: env.RECEIPT_MAX_FILE_SIZE_MB * 1024 * 1024,
  };
}

export function getReceiptMaxFileSizeBytes(): number {
  const env = getServerEnv();
  return env.RECEIPT_MAX_FILE_SIZE_MB * 1024 * 1024;
}

/**
 * Evaluates a PUBLIC_SITE_URL candidate. Pure (unit-testable).
 * Production requires a valid https origin; non-production permits http for
 * localhost development and falls back to APP_URL. The request origin is NEVER
 * consulted, so untrusted Host / X-Forwarded-* headers cannot influence links.
 */
export function resolvePublicSiteUrl(input: {
  nodeEnv: "development" | "test" | "production";
  publicSiteUrl: string;
  appUrl: string;
}): string {
  const raw = input.publicSiteUrl.trim();
  const isProd = input.nodeEnv === "production";
  const candidate = raw.length > 0 ? raw : isProd ? "" : input.appUrl;

  if (candidate.length === 0) {
    throw new Error(
      "PUBLIC_SITE_URL is required in production (valid https origin).",
    );
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error("PUBLIC_SITE_URL is not a valid URL.");
  }

  if (isProd && url.protocol !== "https:") {
    throw new Error("PUBLIC_SITE_URL must use https:// in production.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("PUBLIC_SITE_URL must use http(s).");
  }
  if (url.username || url.password) {
    throw new Error("PUBLIC_SITE_URL must not contain credentials.");
  }
  if (isProd && (url.search || url.hash || (url.pathname !== "/" && url.pathname !== ""))) {
    throw new Error("PUBLIC_SITE_URL must be a bare origin in production.");
  }
  return url.origin;
}

export function getPublicSiteUrl(): string {
  const env = getServerEnv();
  return resolvePublicSiteUrl({
    nodeEnv: env.NODE_ENV,
    publicSiteUrl: env.PUBLIC_SITE_URL,
    appUrl: env.APP_URL,
  });
}