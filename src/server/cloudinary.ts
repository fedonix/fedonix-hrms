import crypto from "node:crypto";
import { z } from "zod";
import { getCloudinaryConfig, type CloudinaryConfig } from "@/lib/env";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const ALLOWED_CLOUDINARY_FORMATS = "jpg,jpeg,png,webp";
export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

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

/**
 * Computes Cloudinary upload API SHA-256 signature from sorted parameters + API secret.
 * The API secret never leaves the server.
 */
export function computeCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const serialized = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== undefined && params[key] !== "")
    .map((key) => `${key}=${params[key]}`)
    .join("&");

  return crypto
    .createHash("sha256")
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

  const signature = computeCloudinarySignature(paramsToSign, config.apiSecret);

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
    if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") {
      return false;
    }
    return parsed.pathname.startsWith(`/${config.cloudName}/image/upload/`);
  } catch {
    return false;
  }
}
