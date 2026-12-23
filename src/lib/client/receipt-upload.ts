"use client";

import {
  ALLOWED_RECEIPT_MIME_TYPES,
  DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
  type AllowedReceiptMimeType,
  type AttachmentResourceType,
  type AttachmentTransactionType,
} from "@/lib/constants/enums";
import { formatFileSize } from "@/lib/validators/attachments";

export interface ClientUploadedAttachment {
  publicId: string;
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  originalFilename: string;
  resourceType: AttachmentResourceType;
  fileFormat: string;
  mimeType: string;
  fileSizeBytes: number;
  status: "ACTIVE";
  uploadedAt: string;
  previewUrl: string;
  downloadUrl: string;
}

interface SignResponsePayload {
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

const EXTENSION_MIME_FALLBACK: Record<string, AllowedReceiptMimeType> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function resolveReceiptMimeType(
  file: File,
): AllowedReceiptMimeType | null {
  if (
    (ALLOWED_RECEIPT_MIME_TYPES as readonly string[]).includes(file.type)
  ) {
    return file.type as AllowedReceiptMimeType;
  }
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext && EXTENSION_MIME_FALLBACK[ext]) {
    return EXTENSION_MIME_FALLBACK[ext];
  }
  return null;
}

export function validateReceiptFileClient(
  file: File,
  maxBytes: number = DEFAULT_MAX_RECEIPT_FILE_SIZE_BYTES,
): { ok: true; mimeType: AllowedReceiptMimeType } | { ok: false; error: string } {
  if (!file || file.size <= 0) {
    return { ok: false, error: `"${file?.name ?? "File"}" is empty.` };
  }

  const mimeType = resolveReceiptMimeType(file);
  if (!mimeType) {
    return {
      ok: false,
      error: `"${file.name}" is not a supported format. Allowed: PDF, JPG, JPEG, PNG, WEBP.`,
    };
  }

  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `"${file.name}" (${formatFileSize(file.size)}) exceeds the ${formatFileSize(maxBytes)} limit.`,
    };
  }

  return { ok: true, mimeType };
}

function uploadDirectToCloudinary(
  signed: SignResponsePayload,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{
  secure_url: string;
  bytes: number;
  format?: string;
  resource_type?: string;
}> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", signed.apiKey);
    formData.append("timestamp", String(signed.timestamp));
    formData.append("public_id", signed.publicId);
    formData.append("overwrite", signed.overwrite);
    formData.append("unique_filename", signed.uniqueFilename);
    formData.append("signature", signed.signature);
    if (signed.allowedFormats) {
      formData.append("allowed_formats", signed.allowedFormats);
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", signed.uploadUrl);
    xhr.timeout = 90_000;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(
          92,
          Math.max(5, Math.round((event.loaded / event.total) * 92)),
        );
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.secure_url) {
        resolve({
          secure_url: String(parsed.secure_url),
          bytes: Number(parsed.bytes ?? file.size),
          format:
            typeof parsed.format === "string" ? parsed.format : undefined,
          resource_type:
            typeof parsed.resource_type === "string"
              ? parsed.resource_type
              : signed.resourceType,
        });
        return;
      }

      const cloudErr =
        parsed &&
        typeof parsed.error === "object" &&
        parsed.error !== null &&
        "message" in parsed.error
          ? String((parsed.error as { message?: unknown }).message ?? "")
          : "";

      reject(
        new Error(
          cloudErr
            ? `Cloudinary upload rejected: ${cloudErr}`
            : `Upload to storage failed (HTTP ${xhr.status}). Please retry.`,
        ),
      );
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Network error uploading receipt to storage. Check your connection and retry.",
        ),
      );
    };

    xhr.ontimeout = () => {
      reject(new Error("Receipt upload timed out. Please retry."));
    };

    xhr.send(formData);
  });
}

/**
 * Executes the 3-step secure direct receipt upload workflow:
 * 1. Request server-authorized Cloudinary signature + bound uploadGrantToken.
 * 2. Upload file directly from browser to Cloudinary with live progress.
 * 3. Finalize and persist metadata + fail-closed audit log on the server.
 */
export async function uploadReceiptToTransaction(params: {
  file: File;
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  onProgress?: (percent: number) => void;
}): Promise<ClientUploadedAttachment> {
  const validation = validateReceiptFileClient(params.file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  params.onProgress?.(2);

  // Step 1: Server-authorized signature & bound grant token
  const signRes = await fetch("/api/attachments/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      transactionType: params.transactionType,
      transactionPublicId: params.transactionPublicId,
      originalFilename: params.file.name,
      mimeType: validation.mimeType,
      fileSizeBytes: params.file.size,
    }),
  });

  const signJson = (await signRes.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    data?: SignResponsePayload;
  } | null;

  if (!signRes.ok || !signJson?.ok || !signJson.data) {
    throw new Error(
      signJson?.error ?? "Unable to authorize receipt upload with server.",
    );
  }

  const signed = signJson.data;
  params.onProgress?.(6);

  // Step 2: Direct browser upload to Cloudinary
  const cloudResult = await uploadDirectToCloudinary(
    signed,
    params.file,
    params.onProgress,
  );

  params.onProgress?.(95);

  // Step 3: Persist attachment metadata + audit log server-side
  const finalizeRes = await fetch("/api/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      uploadGrantToken: signed.uploadGrantToken,
      secureUrl: cloudResult.secure_url,
      bytes: cloudResult.bytes,
      format: cloudResult.format,
      resourceType: signed.resourceType,
    }),
  });

  const finalizeJson = (await finalizeRes.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    data?: ClientUploadedAttachment;
  } | null;

  if (!finalizeRes.ok || !finalizeJson?.ok || !finalizeJson.data) {
    throw new Error(
      finalizeJson?.error ??
        "File uploaded to storage, but saving receipt metadata failed. Please retry.",
    );
  }

  params.onProgress?.(100);
  return finalizeJson.data;
}

export async function uploadMultipleReceiptsToTransaction(params: {
  files: File[];
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  onProgress?: (status: {
    fileIndex: number;
    totalFiles: number;
    filename: string;
    percent: number;
  }) => void;
}): Promise<{
  succeeded: ClientUploadedAttachment[];
  failed: Array<{ file: File; error: string }>;
}> {
  const succeeded: ClientUploadedAttachment[] = [];
  const failed: Array<{ file: File; error: string }> = [];

  for (let i = 0; i < params.files.length; i++) {
    const file = params.files[i]!;
    try {
      const uploaded = await uploadReceiptToTransaction({
        file,
        transactionType: params.transactionType,
        transactionPublicId: params.transactionPublicId,
        onProgress: (percent) =>
          params.onProgress?.({
            fileIndex: i,
            totalFiles: params.files.length,
            filename: file.name,
            percent,
          }),
      });
      succeeded.push(uploaded);
    } catch (error) {
      failed.push({
        file,
        error:
          error instanceof Error
            ? error.message
            : "Failed to upload receipt file.",
      });
    }
  }

  return { succeeded, failed };
}
