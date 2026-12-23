"use client";

import {
  ALLOWED_PORTFOLIO_IMAGE_MIME_TYPES,
  MAX_PORTFOLIO_IMAGE_BYTES,
  type AllowedPortfolioImageMimeType,
} from "@/lib/validators/portfolio";

interface SignPortfolioResponse {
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

const EXTENSION_MIME_FALLBACK: Record<string, AllowedPortfolioImageMimeType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function resolvePortfolioImageMimeType(
  file: File,
): AllowedPortfolioImageMimeType | null {
  if (
    (ALLOWED_PORTFOLIO_IMAGE_MIME_TYPES as readonly string[]).includes(
      file.type,
    )
  ) {
    return file.type as AllowedPortfolioImageMimeType;
  }
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext && EXTENSION_MIME_FALLBACK[ext]) {
    return EXTENSION_MIME_FALLBACK[ext];
  }
  return null;
}

export function validatePortfolioImageClient(
  file: File,
):
  | { ok: true; mimeType: AllowedPortfolioImageMimeType }
  | { ok: false; error: string } {
  if (!file || file.size <= 0) {
    return { ok: false, error: `"${file?.name ?? "File"}" is empty.` };
  }
  const mimeType = resolvePortfolioImageMimeType(file);
  if (!mimeType) {
    return {
      ok: false,
      error: `"${file.name}" is not supported. Allowed: JPG, JPEG, PNG, WebP (max 5 MB).`,
    };
  }
  if (file.size > MAX_PORTFOLIO_IMAGE_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" exceeds the 5 MB limit.`,
    };
  }
  return { ok: true, mimeType };
}

export async function uploadPortfolioImageDirect(params: {
  portfolioPublicId: string;
  file: File;
  altText: string;
  caption?: string;
  setAsCover?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const checked = validatePortfolioImageClient(params.file);
  if (!checked.ok) {
    throw new Error(checked.error);
  }

  const signRes = await fetch("/api/portfolio/images/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      portfolioPublicId: params.portfolioPublicId,
      originalFilename: params.file.name,
      mimeType: checked.mimeType,
      fileSizeBytes: params.file.size,
    }),
  });

  const signJson = (await signRes.json().catch(() => null)) as {
    ok?: boolean;
    data?: SignPortfolioResponse;
    error?: string;
  } | null;

  if (!signRes.ok || !signJson?.ok || !signJson.data) {
    throw new Error(
      signJson?.error ?? "Unable to authorize portfolio image upload.",
    );
  }

  const signed = signJson.data;
  const form = new FormData();
  form.append("file", params.file);
  form.append("api_key", signed.apiKey);
  form.append("timestamp", String(signed.timestamp));
  form.append("signature", signed.signature);
  form.append("public_id", signed.publicId);
  form.append("overwrite", signed.overwrite);
  form.append("unique_filename", signed.uniqueFilename);
  form.append("allowed_formats", signed.allowedFormats);

  const cloudResult = await new Promise<{
    public_id: string;
    secure_url: string;
    format: string;
    bytes: number;
    width?: number;
    height?: number;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", signed.uploadUrl);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        params.onProgress(Math.round((ev.loaded / ev.total) * 90));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          public_id?: string;
          secure_url?: string;
          format?: string;
          bytes?: number;
          width?: number;
          height?: number;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
          resolve({
            public_id: parsed.public_id ?? signed.publicId,
            secure_url: parsed.secure_url,
            format: (parsed.format ?? "").toLowerCase(),
            bytes: parsed.bytes ?? params.file.size,
            width: parsed.width,
            height: parsed.height,
          });
        } else {
          reject(
            new Error(
              parsed.error?.message ??
                `Cloudinary upload failed (HTTP ${xhr.status}).`,
            ),
          );
        }
      } catch {
        reject(new Error("Invalid response from Cloudinary."));
      }
    };
    xhr.onerror = () =>
      reject(new Error("Network error uploading image to Cloudinary."));
    xhr.send(form);
  });

  params.onProgress?.(95);

  const finalizeRes = await fetch("/api/portfolio/images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      portfolioPublicId: params.portfolioPublicId,
      uploadGrantToken: signed.uploadGrantToken,
      cloudinaryPublicId: cloudResult.public_id,
      secureUrl: cloudResult.secure_url,
      fileFormat: cloudResult.format,
      fileSizeBytes: cloudResult.bytes,
      width: cloudResult.width ?? null,
      height: cloudResult.height ?? null,
      altText: params.altText.trim(),
      caption: params.caption?.trim() || undefined,
      setAsCover: Boolean(params.setAsCover),
    }),
  });

  const finalizeJson = (await finalizeRes.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
  } | null;

  if (!finalizeRes.ok || !finalizeJson?.ok) {
    throw new Error(
      finalizeJson?.error ?? "Failed to save uploaded portfolio image.",
    );
  }
  params.onProgress?.(100);
}
