import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { financialAttachments, users } from "@/db/schema";
import type {
  AttachmentResourceType,
  AttachmentStatus,
  AttachmentTransactionType,
} from "@/lib/constants/enums";
import { resolveTransactionTarget } from "@/server/services/attachments";

export interface AttachmentListItem {
  publicId: string;
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  originalFilename: string;
  resourceType: AttachmentResourceType;
  fileFormat: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  uploadedByName: string;
  uploadedByUsername: string;
  status: AttachmentStatus;
  deleteError: string | null;
  deleteAttempts: number;
  previewUrl: string;
  downloadUrl: string;
}

export interface TransactionAttachmentsResponse {
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  referenceCode: string;
  isReadOnly: boolean;
  isVoided: boolean;
  attachments: AttachmentListItem[];
  legacyReceipt: {
    url: string;
    label: string;
  } | null;
}

/**
 * Lists ACTIVE and DELETE_FAILED attachments for a verified financial transaction,
 * together with archive/void read-only flags and any historical Phase 4/5 legacy
 * single-column receipt URL.
 */
export async function listAttachmentsForTransaction(
  transactionType: AttachmentTransactionType,
  transactionPublicId: string,
): Promise<TransactionAttachmentsResponse | null> {
  const db = getDb();
  const target = await resolveTransactionTarget(
    db,
    transactionType,
    transactionPublicId,
  );
  if (!target) {
    return null;
  }

  const rows = await db
    .select({
      publicId: financialAttachments.publicId,
      transactionType: financialAttachments.transactionType,
      transactionPublicId: financialAttachments.transactionPublicId,
      originalFilename: financialAttachments.originalFilename,
      resourceType: financialAttachments.resourceType,
      fileFormat: financialAttachments.fileFormat,
      mimeType: financialAttachments.mimeType,
      fileSizeBytes: financialAttachments.fileSizeBytes,
      uploadedAt: financialAttachments.uploadedAt,
      status: financialAttachments.status,
      deleteError: financialAttachments.deleteError,
      deleteAttempts: financialAttachments.deleteAttempts,
      uploadedByName: users.displayName,
      uploadedByUsername: users.username,
    })
    .from(financialAttachments)
    .leftJoin(users, eq(financialAttachments.uploadedByUserId, users.id))
    .where(
      and(
        eq(financialAttachments.transactionType, target.transactionType),
        eq(financialAttachments.transactionId, target.transactionId),
        inArray(financialAttachments.status, ["ACTIVE", "DELETE_FAILED"]),
      ),
    )
    .orderBy(desc(financialAttachments.uploadedAt));

  const qs = new URLSearchParams({
    transactionType: target.transactionType,
    transactionPublicId: target.transactionPublicId,
  }).toString();

  const attachments: AttachmentListItem[] = rows.map((row) => ({
    publicId: row.publicId,
    transactionType: row.transactionType,
    transactionPublicId: row.transactionPublicId,
    originalFilename: row.originalFilename,
    resourceType: row.resourceType,
    fileFormat: row.fileFormat,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedByName: row.uploadedByName ?? "Unknown User",
    uploadedByUsername: row.uploadedByUsername ?? "unknown",
    status: row.status,
    deleteError: row.deleteError ?? null,
    deleteAttempts: row.deleteAttempts,
    previewUrl: `/api/attachments/${row.publicId}/file?${qs}`,
    downloadUrl: `/api/attachments/${row.publicId}/file?${qs}&download=1`,
  }));

  return {
    transactionType: target.transactionType,
    transactionPublicId: target.transactionPublicId,
    referenceCode: target.referenceCode,
    isReadOnly: target.isArchived,
    isVoided: target.isVoided,
    attachments,
    legacyReceipt: target.legacyReceiptUrl
      ? {
          url: target.legacyReceiptUrl,
          label: "Legacy Receipt Link",
        }
      : null,
  };
}

/**
 * Batch counts visible attachments (`ACTIVE` + `DELETE_FAILED`) for a set of
 * transaction IDs in a single GROUP BY query (prevents N+1 queries on list pages).
 */
export async function getAttachmentCountsByTransactionIds(
  transactionType: AttachmentTransactionType,
  transactionIds: number[],
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (transactionIds.length === 0) {
    return counts;
  }

  const db = getDb();
  const rows = await db
    .select({
      transactionId: financialAttachments.transactionId,
      total: sql<number>`COUNT(*)`,
    })
    .from(financialAttachments)
    .where(
      and(
        eq(financialAttachments.transactionType, transactionType),
        inArray(financialAttachments.transactionId, transactionIds),
        inArray(financialAttachments.status, ["ACTIVE", "DELETE_FAILED"]),
      ),
    )
    .groupBy(financialAttachments.transactionId);

  for (const row of rows) {
    counts.set(Number(row.transactionId), Number(row.total));
  }

  return counts;
}

export interface AttachmentFileDeliveryRecord {
  publicId: string;
  originalFilename: string;
  secureUrl: string;
  mimeType: string;
  fileFormat: string;
  resourceType: AttachmentResourceType;
  fileSizeBytes: number;
}

/**
 * Strictly looks up an ACTIVE attachment bound to the specified transaction
 * (prevents cross-transaction IDOR on preview/download endpoints).
 */
export async function getAttachmentForFileDelivery(
  attachmentPublicId: string,
  transactionType: AttachmentTransactionType,
  transactionPublicId: string,
): Promise<AttachmentFileDeliveryRecord | null> {
  const db = getDb();
  const [row] = await db
    .select({
      publicId: financialAttachments.publicId,
      originalFilename: financialAttachments.originalFilename,
      secureUrl: financialAttachments.secureUrl,
      mimeType: financialAttachments.mimeType,
      fileFormat: financialAttachments.fileFormat,
      resourceType: financialAttachments.resourceType,
      fileSizeBytes: financialAttachments.fileSizeBytes,
      status: financialAttachments.status,
    })
    .from(financialAttachments)
    .where(
      and(
        eq(financialAttachments.publicId, attachmentPublicId),
        eq(financialAttachments.transactionType, transactionType),
        eq(financialAttachments.transactionPublicId, transactionPublicId),
        eq(financialAttachments.status, "ACTIVE"),
      ),
    )
    .limit(1);

  if (!row) return null;

  return {
    publicId: row.publicId,
    originalFilename: row.originalFilename,
    secureUrl: row.secureUrl,
    mimeType: row.mimeType,
    fileFormat: row.fileFormat,
    resourceType: row.resourceType,
    fileSizeBytes: row.fileSizeBytes,
  };
}
