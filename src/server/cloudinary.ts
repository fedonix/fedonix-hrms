import crypto from "node:crypto";
import { ulid } from "ulid";
import { z } from "zod";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  type AllowedReceiptMimeType,
  type AttachmentResourceType,
  type AttachmentTransactionType,
} from "@/lib/constants/enums";
import {
  getCloudinaryConfig,
  getReceiptMaxFileSizeBytes,
  getSessionSecret,
  type CloudinaryConfig,
} from "@/lib/env";
import { getExpectedFormatFromMime } from "@/lib/validators/attachments";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const ALLOWED_CLOUDINARY_FORMATS = "jpg,jpeg,png,webp";
export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB (Phase 1 portfolio / legacy route)
export const RECEIPT_UPLOAD_GRANT_TTL_SECONDS = 15 * 60; // 15 minutes

export const cloudinarySignRequestSchema = z.object({
  purpose: z.enum(["portfolio", "receipt"]),
  mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES, {
    message: "Only JPEG, PNG, and WebP images are permitted.",
  }),
  fileSizeBytes: z
    .number()
    .int()
    .positive("File size must be greater than 0 bytes.")
    .max(
      MAX_IMAGE_FILE_SIZE_BYTES,
      "Image size must not exceed 5 MB.",
    ),
});

export type CloudinaryUploadPurpose = z.infer<
  typeof cloudinarySignRequestSchema
>["purpose"];

export interface SignedCloudinaryUpload {
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  folder: string;
  allowedFormats: string;
  signature: string;
  maxFileSizeBytes: number;
}

export interface ReceiptUploadGrantPayload {
  v: 1;
  attachmentPublicId: string;
  actorUserId: number;
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  cloudinaryPublicId: string;
  resourceType: AttachmentResourceType;
  mimeType: AllowedReceiptMimeType;
  fileFormat: string;
  originalFilename: string;
  maxFileSizeBytes: number;
  exp: number;
}

export interface SignedReceiptUpload {
  attachmentPublicId: string;
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  publicId: string;
  resourceType: AttachmentResourceType;
  overwrite: "false";
  uniqueFilename: "false";
  allowedFormats?: string;
  signature: string;
  maxFileSizeBytes: number;
  uploadGrantToken: string;
  expiresAtIso: string;
}

export interface CloudinaryDestroyResult {
  ok: boolean;
  result?: "ok" | "not found";
  error?: string;
}

/**
 * Computes Cloudinary upload API signature from sorted parameters + API secret.
 * Supports SHA-256 (default, 64 hex chars) and SHA-1 (40 hex chars).
 * The API secret never leaves the server.
 */
export function computeCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string,
  algorithm: "sha1" | "sha256" = "sha256",
): string {
  const serialized = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== undefined && params[key] !== "")
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  return crypto
    .createHash(algorithm)
    .update(`${serialized}${apiSecret}`)
    .digest("hex");
}

export function createCloudinaryUploadSignature(
  purpose: CloudinaryUploadPurpose,
  configOverride?: CloudinaryConfig | null,
  timestampSeconds?: number,
): SignedCloudinaryUpload | null {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) {
    return null;
  }

  const timestamp = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const folder = `${config.folderPrefix}/${purpose === "portfolio" ? "portfolio" : "receipts"}`;

  const paramsToSign = {
    allowed_formats: ALLOWED_CLOUDINARY_FORMATS,
    folder,
    timestamp,
  };

  const signature = computeCloudinarySignature(
    paramsToSign,
    config.apiSecret,
    config.signatureAlgorithm ?? "sha256",
  );

  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
    timestamp,
    folder,
    allowedFormats: ALLOWED_CLOUDINARY_FORMATS,
    signature,
    maxFileSizeBytes: MAX_IMAGE_FILE_SIZE_BYTES,
  };
}

/**
 * Signs a short-lived server-issued upload grant token binding the authenticated
 * actor, target transaction, and exact server-generated Cloudinary public_id.
 */
export function createUploadGrantToken(
  payload: ReceiptUploadGrantPayload,
  secretOverride?: string,
): string {
  const secret = secretOverride ?? getSessionSecret();
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${sig}`;
}

export function verifyUploadGrantToken(
  token: string,
  secretOverride?: string,
  nowSeconds?: number,
): ReceiptUploadGrantPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const secret = secretOverride ?? getSessionSecret();
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as Partial<ReceiptUploadGrantPayload>;

    if (
      parsed.v !== 1 ||
      typeof parsed.attachmentPublicId !== "string" ||
      parsed.attachmentPublicId.length !== 26 ||
      typeof parsed.actorUserId !== "number" ||
      typeof parsed.transactionType !== "string" ||
      typeof parsed.transactionPublicId !== "string" ||
      parsed.transactionPublicId.length !== 26 ||
      typeof parsed.cloudinaryPublicId !== "string" ||
      parsed.cloudinaryPublicId.length === 0 ||
      (parsed.resourceType !== "image" && parsed.resourceType !== "raw") ||
      !(ALLOWED_RECEIPT_MIME_TYPES as readonly string[]).includes(
        parsed.mimeType ?? "",
      ) ||
      typeof parsed.fileFormat !== "string" ||
      typeof parsed.originalFilename !== "string" ||
      typeof parsed.maxFileSizeBytes !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const now = nowSeconds ?? Math.floor(Date.now() / 1000);
    if (parsed.exp <= now) {
      return null;
    }

    return parsed as ReceiptUploadGrantPayload;
  } catch {
    return null;
  }
}

export interface CreateReceiptUploadSignatureParams {
  actorUserId: number;
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  originalFilename: string;
  mimeType: AllowedReceiptMimeType;
  attachmentPublicId?: string;
}

/**
 * Generates a server-controlled Cloudinary direct upload signature and bound
 * upload grant token for PDF, JPG, JPEG, PNG, and WEBP receipts.
 */
export function createReceiptUploadSignature(
  params: CreateReceiptUploadSignatureParams,
  configOverride?: CloudinaryConfig | null,
  timestampSeconds?: number,
  grantSecretOverride?: string,
): SignedReceiptUpload | null {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) {
    return null;
  }

  const timestamp = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const { resourceType, defaultFormat } = getExpectedFormatFromMime(
    params.mimeType,
  );
  const attachmentPublicId = params.attachmentPublicId ?? ulid();
  const txSlug = params.transactionType.toLowerCase();
  const publicId =
    resourceType === "raw"
      ? `${config.folderPrefix}/receipts/${txSlug}/${attachmentPublicId}.pdf`
      : `${config.folderPrefix}/receipts/${txSlug}/${attachmentPublicId}`;

  const maxFileSizeBytes =
    config.maxReceiptFileSizeBytes ?? getReceiptMaxFileSizeBytes();

  const paramsToSign: Record<string, string | number> =
    resourceType === "image"
      ? {
          allowed_formats: ALLOWED_CLOUDINARY_FORMATS,
          overwrite: "false",
          public_id: publicId,
          timestamp,
          unique_filename: "false",
        }
      : {
          overwrite: "false",
          public_id: publicId,
          timestamp,
          unique_filename: "false",
        };

  const signature = computeCloudinarySignature(
    paramsToSign,
    config.apiSecret,
    config.signatureAlgorithm ?? "sha256",
  );

  const exp = timestamp + RECEIPT_UPLOAD_GRANT_TTL_SECONDS;
  const uploadGrantToken = createUploadGrantToken(
    {
      v: 1,
      attachmentPublicId,
      actorUserId: params.actorUserId,
      transactionType: params.transactionType,
      transactionPublicId: params.transactionPublicId,
      cloudinaryPublicId: publicId,
      resourceType,
      mimeType: params.mimeType,
      fileFormat: defaultFormat,
      originalFilename: params.originalFilename,
      maxFileSizeBytes,
      exp,
    },
    grantSecretOverride,
  );

  return {
    attachmentPublicId,
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/${resourceType}/upload`,
    timestamp,
    publicId,
    resourceType,
    overwrite: "false",
    uniqueFilename: "false",
    ...(resourceType === "image"
      ? { allowedFormats: ALLOWED_CLOUDINARY_FORMATS }
      : {}),
    signature,
    maxFileSizeBytes,
    uploadGrantToken,
    expiresAtIso: new Date(exp * 1000).toISOString(),
  };
}

/**
 * Validates that a client-submitted Cloudinary URL & public_id belong to
 * the configured Cloudinary account and expected upload folder prefix.
 */
export function isValidCloudinaryAssetReference(
  secureUrl: string,
  publicId: string,
  purpose: CloudinaryUploadPurpose,
  configOverride?: CloudinaryConfig | null,
): boolean {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) return false;

  const expectedFolder = `${config.folderPrefix}/${purpose === "portfolio" ? "portfolio" : "receipts"}/`;
  if (!publicId.startsWith(expectedFolder) || publicId.includes("..")) {
    return false;
  }

  try {
    const parsed = new URL(secureUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com"
    ) {
      return false;
    }
    return parsed.pathname.startsWith(`/${config.cloudName}/image/upload/`);
  } catch {
    return false;
  }
}

/**
 * Strictly validates that a finalized receipt secure_url matches the configured
 * Cloudinary cloudName, resourceType, and exact server-signed public_id.
 */
export function isValidSignedReceiptUrl(
  secureUrl: string,
  cloudinaryPublicId: string,
  resourceType: AttachmentResourceType,
  configOverride?: CloudinaryConfig | null,
): boolean {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) return false;

  if (
    !cloudinaryPublicId ||
    cloudinaryPublicId.includes("..") ||
    !cloudinaryPublicId.startsWith(`${config.folderPrefix}/receipts/`)
  ) {
    return false;
  }

  try {
    const parsed = new URL(secureUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com" ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      return false;
    }

    const prefix = `/${config.cloudName}/${resourceType}/upload/`;
    if (!parsed.pathname.startsWith(prefix)) {
      return false;
    }

    const remainder = decodeURIComponent(parsed.pathname.slice(prefix.length));
    if (remainder.includes("..")) return false;

    // Strip optional Cloudinary version prefix like "v1766000000/"
    const normalizedPath = remainder.replace(/^v\d+\//, "");

    if (resourceType === "raw") {
      return normalizedPath === cloudinaryPublicId;
    }

    // For images, Cloudinary appends .<ext> to the public_id
    if (normalizedPath === cloudinaryPublicId) {
      return true;
    }
    const imageExtMatch = normalizedPath.match(/^(.+)\.(jpg|jpeg|png|webp)$/i);
    return Boolean(imageExtMatch && imageExtMatch[1] === cloudinaryPublicId);
  } catch {
    return false;
  }
}

/**
 * Calls Cloudinary's signed destroy API for an attachment asset.
 * Treats "ok" and "not found" as idempotent deletion success.
 * Never leaks API secrets, keys, or signatures in returned error strings.
 */
export async function destroyCloudinaryAsset(
  cloudinaryPublicId: string,
  resourceType: AttachmentResourceType,
  configOverride?: CloudinaryConfig | null,
  fetchImpl: typeof fetch = fetch,
  timestampSeconds?: number,
): Promise<CloudinaryDestroyResult> {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) {
    return {
      ok: false,
      error: "Cloudinary credentials are not configured on the server.",
    };
  }

  const timestamp = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const signature = computeCloudinarySignature(
    {
      invalidate: "true",
      public_id: cloudinaryPublicId,
      timestamp,
    },
    config.apiSecret,
    config.signatureAlgorithm ?? "sha256",
  );

  const formBody = new URLSearchParams({
    public_id: cloudinaryPublicId,
    invalidate: "true",
    timestamp: String(timestamp),
    api_key: config.apiKey,
    signature,
  });

  const destroyUrl = `https://api.cloudinary.com/v1_1/${config.cloudName}/${resourceType}/destroy`;

  try {
    const response = await fetchImpl(destroyUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody.toString(),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await response.json().catch(() => null)) as {
      result?: string;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      const msg =
        data?.error?.message?.slice(0, 200) ??
        `Cloudinary storage rejected deletion (HTTP ${response.status}).`;
      return { ok: false, error: msg };
    }

    if (data?.result === "ok" || data?.result === "not found") {
      return { ok: true, result: data.result };
    }

    return {
      ok: false,
      error: `Unexpected Cloudinary destroy status: ${String(data?.result ?? "unknown").slice(0, 80)}`,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message.slice(0, 200)
        : "Network error communicating with Cloudinary storage.";
    return { ok: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Phase 7 Stage 3 — Portfolio Image Direct Upload Signing & Validation
// ---------------------------------------------------------------------------

export interface PortfolioUploadGrantPayload {
  v: 1;
  purpose: "portfolio_image";
  imagePublicId: string;
  actorUserId: number;
  portfolioPublicId: string;
  cloudinaryPublicId: string;
  mimeType: (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
  fileFormat: string;
  maxFileSizeBytes: number;
  exp: number;
}

export interface SignedPortfolioImageUpload {
  imagePublicId: string;
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  publicId: string;
  overwrite: "false";
  uniqueFilename: "false";
  allowedFormats: string;
  signature: string;
  maxFileSizeBytes: number;
  uploadGrantToken: string;
  expiresAtIso: string;
}

const MIME_TO_PORTFOLIO_FORMAT: Record<
  (typeof ALLOWED_IMAGE_MIME_TYPES)[number],
  string
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function createPortfolioUploadGrantToken(
  payload: PortfolioUploadGrantPayload,
  secretOverride?: string,
): string {
  const secret = secretOverride ?? getSessionSecret();
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyPortfolioUploadGrantToken(
  token: string,
  secretOverride?: string,
  nowSeconds?: number,
): PortfolioUploadGrantPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const secret = secretOverride ?? getSessionSecret();
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<PortfolioUploadGrantPayload>;

    if (
      parsed.v !== 1 ||
      parsed.purpose !== "portfolio_image" ||
      typeof parsed.imagePublicId !== "string" ||
      parsed.imagePublicId.length !== 26 ||
      typeof parsed.actorUserId !== "number" ||
      typeof parsed.portfolioPublicId !== "string" ||
      parsed.portfolioPublicId.length !== 26 ||
      typeof parsed.cloudinaryPublicId !== "string" ||
      parsed.cloudinaryPublicId.length === 0 ||
      !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(
        parsed.mimeType ?? "",
      ) ||
      typeof parsed.fileFormat !== "string" ||
      typeof parsed.maxFileSizeBytes !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }

    const now = nowSeconds ?? Math.floor(Date.now() / 1000);
    if (parsed.exp <= now) {
      return null;
    }
    return parsed as PortfolioUploadGrantPayload;
  } catch {
    return null;
  }
}

export function createPortfolioImageUploadSignature(
  params: {
    actorUserId: number;
    portfolioPublicId: string;
    mimeType: (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
    imagePublicId?: string;
  },
  configOverride?: CloudinaryConfig | null,
  timestampSeconds?: number,
  grantSecretOverride?: string,
): SignedPortfolioImageUpload | null {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) return null;

  const timestamp = timestampSeconds ?? Math.floor(Date.now() / 1000);
  const imagePublicId = params.imagePublicId ?? ulid();
  const cloudinaryPublicId = `${config.folderPrefix}/portfolio/${params.portfolioPublicId}/${imagePublicId}`;

  const paramsToSign: Record<string, string | number> = {
    allowed_formats: ALLOWED_CLOUDINARY_FORMATS,
    overwrite: "false",
    public_id: cloudinaryPublicId,
    timestamp,
    unique_filename: "false",
  };

  const signature = computeCloudinarySignature(
    paramsToSign,
    config.apiSecret,
    config.signatureAlgorithm ?? "sha256",
  );

  const exp = timestamp + RECEIPT_UPLOAD_GRANT_TTL_SECONDS;
  const uploadGrantToken = createPortfolioUploadGrantToken(
    {
      v: 1,
      purpose: "portfolio_image",
      imagePublicId,
      actorUserId: params.actorUserId,
      portfolioPublicId: params.portfolioPublicId,
      cloudinaryPublicId,
      mimeType: params.mimeType,
      fileFormat: MIME_TO_PORTFOLIO_FORMAT[params.mimeType],
      maxFileSizeBytes: MAX_IMAGE_FILE_SIZE_BYTES,
      exp,
    },
    grantSecretOverride,
  );

  return {
    imagePublicId,
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`,
    timestamp,
    publicId: cloudinaryPublicId,
    overwrite: "false",
    uniqueFilename: "false",
    allowedFormats: ALLOWED_CLOUDINARY_FORMATS,
    signature,
    maxFileSizeBytes: MAX_IMAGE_FILE_SIZE_BYTES,
    uploadGrantToken,
    expiresAtIso: new Date(exp * 1000).toISOString(),
  };
}

/**
 * Verifies a finalized portfolio image URL matches the configured cloud,
 * `/image/upload/`, and `<folderPrefix>/portfolio/<portfolioPublicId>/...`.
 */
export function isValidSignedPortfolioImageUrl(
  secureUrl: string,
  cloudinaryPublicId: string,
  portfolioPublicId: string,
  configOverride?: CloudinaryConfig | null,
): boolean {
  const config =
    configOverride !== undefined ? configOverride : getCloudinaryConfig();
  if (!config) return false;

  const expectedPrefix = `${config.folderPrefix}/portfolio/${portfolioPublicId}/`;
  if (
    !cloudinaryPublicId ||
    cloudinaryPublicId.includes("..") ||
    !cloudinaryPublicId.startsWith(expectedPrefix)
  ) {
    return false;
  }

  try {
    const parsed = new URL(secureUrl);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com" ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      return false;
    }

    const prefix = `/${config.cloudName}/image/upload/`;
    if (!parsed.pathname.startsWith(prefix)) {
      return false;
    }

    const remainder = decodeURIComponent(parsed.pathname.slice(prefix.length));
    if (remainder.includes("..")) return false;

    const normalizedPath = remainder.replace(/^v\d+\//, "");
    if (normalizedPath === cloudinaryPublicId) {
      return true;
    }
    const imageExtMatch = normalizedPath.match(/^(.+)\.(jpg|jpeg|png|webp)$/i);
    return Boolean(imageExtMatch && imageExtMatch[1] === cloudinaryPublicId);
  } catch {
    return false;
  }
}
