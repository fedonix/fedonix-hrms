import { and, count, eq, gte } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import {
  auditLogs,
  companyExpenses,
  companyOtherIncomes,
  financialAttachments,
  projectExpenses,
  projectPayments,
  projects,
  salaryPayments,
} from "@/db/schema";
import type {
  AttachmentResourceType,
  AttachmentTransactionType,
} from "@/lib/constants/enums";
import {
  getReceiptMaxFileSizeBytes,
  type CloudinaryConfig,
} from "@/lib/env";
import {
  buildReceiptSignRequestSchema,
  deleteReceiptAttachmentSchema,
  finalizeReceiptAttachmentSchema,
  type DeleteReceiptAttachmentInput,
  type FinalizeReceiptAttachmentInput,
  type ReceiptSignRequestInput,
} from "@/lib/validators/attachments";
import {
  AUDIT_ACTIONS,
  buildSafeAttachmentAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import type { ServiceActor } from "@/server/services/clients";
import {
  createReceiptUploadSignature,
  destroyCloudinaryAsset,
  isValidSignedReceiptUrl,
  verifyUploadGrantToken,
  type CloudinaryDestroyResult,
  type SignedReceiptUpload,
} from "@/server/cloudinary";

const UPLOAD_SIGN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const UPLOAD_SIGN_RATE_LIMIT_MAX = 40;

export class AttachmentServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "AttachmentServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface ResolvedTransactionTarget {
  transactionType: AttachmentTransactionType;
  transactionId: number;
  transactionPublicId: string;
  projectPublicId: string | null;
  isArchived: boolean;
  isVoided: boolean;
  referenceCode: string;
  legacyReceiptUrl: string | null;
  legacyReceiptPublicId: string | null;
}

type DbOrTx = Pick<AppDatabase, "select">;

/**
 * Verifies that the target financial transaction exists and resolves its internal ID,
 * parent project archive state (for project finance records), void state, and any
 * legacy single-column receipt metadata.
 */
export async function resolveTransactionTarget(
  dbOrTx: DbOrTx,
  transactionType: AttachmentTransactionType,
  transactionPublicId: string,
): Promise<ResolvedTransactionTarget | null> {
  switch (transactionType) {
    case "PROJECT_PAYMENT": {
      const [row] = await dbOrTx
        .select({
          id: projectPayments.id,
          publicId: projectPayments.publicId,
          paymentCode: projectPayments.paymentCode,
          voidedAt: projectPayments.voidedAt,
          receiptUrl: projectPayments.receiptUrl,
          receiptPublicId: projectPayments.receiptPublicId,
          projectPublicId: projects.publicId,
          isArchived: projects.isArchived,
        })
        .from(projectPayments)
        .innerJoin(projects, eq(projectPayments.projectId, projects.id))
        .where(eq(projectPayments.publicId, transactionPublicId))
        .limit(1);

      if (!row) return null;
      return {
        transactionType,
        transactionId: row.id,
        transactionPublicId: row.publicId,
        projectPublicId: row.projectPublicId,
        isArchived: row.isArchived,
        isVoided: row.voidedAt !== null,
        referenceCode: row.paymentCode,
        legacyReceiptUrl: row.receiptUrl ?? null,
        legacyReceiptPublicId: row.receiptPublicId ?? null,
      };
    }

    case "PROJECT_EXPENSE": {
      const [row] = await dbOrTx
        .select({
          id: projectExpenses.id,
          publicId: projectExpenses.publicId,
          expenseCode: projectExpenses.expenseCode,
          voidedAt: projectExpenses.voidedAt,
          receiptUrl: projectExpenses.receiptUrl,
          receiptPublicId: projectExpenses.receiptPublicId,
          projectPublicId: projects.publicId,
          isArchived: projects.isArchived,
        })
        .from(projectExpenses)
        .innerJoin(projects, eq(projectExpenses.projectId, projects.id))
        .where(eq(projectExpenses.publicId, transactionPublicId))
        .limit(1);

      if (!row) return null;
      return {
        transactionType,
        transactionId: row.id,
        transactionPublicId: row.publicId,
        projectPublicId: row.projectPublicId,
        isArchived: row.isArchived,
        isVoided: row.voidedAt !== null,
        referenceCode: row.expenseCode,
        legacyReceiptUrl: row.receiptUrl ?? null,
        legacyReceiptPublicId: row.receiptPublicId ?? null,
      };
    }

    case "COMPANY_EXPENSE": {
      const [row] = await dbOrTx
        .select({
          id: companyExpenses.id,
          publicId: companyExpenses.publicId,
          expenseCode: companyExpenses.expenseCode,
          voidedAt: companyExpenses.voidedAt,
          receiptUrl: companyExpenses.receiptUrl,
          receiptPublicId: companyExpenses.receiptPublicId,
        })
        .from(companyExpenses)
        .where(eq(companyExpenses.publicId, transactionPublicId))
        .limit(1);

      if (!row) return null;
      return {
        transactionType,
        transactionId: row.id,
        transactionPublicId: row.publicId,
        projectPublicId: null,
        isArchived: false,
        isVoided: row.voidedAt !== null,
        referenceCode: row.expenseCode,
        legacyReceiptUrl: row.receiptUrl ?? null,
        legacyReceiptPublicId: row.receiptPublicId ?? null,
      };
    }

    case "OTHER_INCOME": {
      const [row] = await dbOrTx
        .select({
          id: companyOtherIncomes.id,
          publicId: companyOtherIncomes.publicId,
          incomeCode: companyOtherIncomes.incomeCode,
          voidedAt: companyOtherIncomes.voidedAt,
          receiptUrl: companyOtherIncomes.receiptUrl,
          receiptPublicId: companyOtherIncomes.receiptPublicId,
        })
        .from(companyOtherIncomes)
        .where(eq(companyOtherIncomes.publicId, transactionPublicId))
        .limit(1);

      if (!row) return null;
      return {
        transactionType,
        transactionId: row.id,
        transactionPublicId: row.publicId,
        projectPublicId: null,
        isArchived: false,
        isVoided: row.voidedAt !== null,
        referenceCode: row.incomeCode,
        legacyReceiptUrl: row.receiptUrl ?? null,
        legacyReceiptPublicId: row.receiptPublicId ?? null,
      };
    }

    case "SALARY_PAYMENT": {
      const [row] = await dbOrTx
        .select({
          id: salaryPayments.id,
          publicId: salaryPayments.publicId,
          paymentCode: salaryPayments.paymentCode,
          voidedAt: salaryPayments.voidedAt,
        })
        .from(salaryPayments)
        .where(eq(salaryPayments.publicId, transactionPublicId))
        .limit(1);

      if (!row) return null;
      return {
        transactionType,
        transactionId: row.id,
        transactionPublicId: row.publicId,
        projectPublicId: null,
        isArchived: false,
        isVoided: row.voidedAt !== null,
        referenceCode: row.paymentCode,
        legacyReceiptUrl: null,
        legacyReceiptPublicId: null,
      };
    }
  }
}

/**
 * Enforces a per-user sliding-window rate limit on Cloudinary upload signing
 * requests using the existing audit_logs table (TiDB-safe, serverless-safe).
 */
export async function assertUploadSignRateLimit(
  actor: ServiceActor,
  ctx: RequestContext,
): Promise<void> {
  const db = getDb();
  const windowStart = new Date(Date.now() - UPLOAD_SIGN_RATE_LIMIT_WINDOW_MS);

  const [recent] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.actorUserId, actor.id),
        eq(auditLogs.action, AUDIT_ACTIONS.CLOUDINARY_UPLOAD_SIGNED),
        gte(auditLogs.createdAt, windowStart),
      ),
    );

  if ((recent?.total ?? 0) >= UPLOAD_SIGN_RATE_LIMIT_MAX) {
    try {
      await writeAuditLog({
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.RECEIPT_UPLOAD_RATE_LIMITED,
        entityType: "FINANCIAL_ATTACHMENT",
        entityId: actor.publicId,
        metadata: {
          recentCount: recent?.total ?? 0,
          windowMinutes: 15,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });
    } catch {
      // Do not suppress the rate-limit rejection if audit logging fails
    }

    throw new AttachmentServiceError(
      "RATE_LIMITED",
      429,
      "Too many upload requests in a short period. Please wait a few minutes and try again.",
    );
  }
}

export interface AttachmentServiceOptions {
  cloudinaryConfig?: CloudinaryConfig | null;
  grantSecret?: string;
  skipRateLimit?: boolean;
  destroyAsset?: (
    cloudinaryPublicId: string,
    resourceType: AttachmentResourceType,
    configOverride?: CloudinaryConfig | null,
  ) => Promise<CloudinaryDestroyResult>;
  failAuditForTest?: boolean;
}

/**
 * Step 1 of receipt upload: validates file metadata, verifies transaction
 * existence and mutability (blocks archived projects), checks rate limit,
 * and returns a signed direct-upload payload + bound grant token.
 */
export async function signReceiptUploadService(
  actor: ServiceActor,
  rawInput: ReceiptSignRequestInput | unknown,
  ctx: RequestContext,
  options?: AttachmentServiceOptions,
): Promise<SignedReceiptUpload> {
  const maxBytes =
    options?.cloudinaryConfig?.maxReceiptFileSizeBytes ??
    getReceiptMaxFileSizeBytes();

  const parsed = buildReceiptSignRequestSchema(maxBytes).safeParse(rawInput);
  if (!parsed.success) {
    throw new AttachmentServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid receipt upload metadata.",
    );
  }

  if (!options?.skipRateLimit) {
    await assertUploadSignRateLimit(actor, ctx);
  }

  const db = getDb();
  const target = await resolveTransactionTarget(
    db,
    parsed.data.transactionType,
    parsed.data.transactionPublicId,
  );
  if (!target) {
    throw new AttachmentServiceError(
      "TRANSACTION_NOT_FOUND",
      404,
      "Target financial transaction was not found.",
    );
  }

  if (target.isArchived) {
    throw new AttachmentServiceError(
      "ARCHIVED_READ_ONLY",
      409,
      "Cannot upload receipts to a transaction in an archived project. Unarchive the project first.",
    );
  }

  const signed = createReceiptUploadSignature(
    {
      actorUserId: actor.id,
      transactionType: target.transactionType,
      transactionPublicId: target.transactionPublicId,
      originalFilename: parsed.data.originalFilename,
      mimeType: parsed.data.mimeType,
    },
    options?.cloudinaryConfig,
    undefined,
    options?.grantSecret,
  );

  if (!signed) {
    throw new AttachmentServiceError(
      "CLOUDINARY_UNCONFIGURED",
      503,
      "Cloudinary credentials are not configured in this environment.",
    );
  }

  try {
    await writeAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.CLOUDINARY_UPLOAD_SIGNED,
      entityType: "FINANCIAL_ATTACHMENT",
      entityId: signed.attachmentPublicId,
      metadata: buildSafeAttachmentAuditMetadata({
        attachmentPublicId: signed.attachmentPublicId,
        transactionType: target.transactionType,
        transactionPublicId: target.transactionPublicId,
        originalFilename: parsed.data.originalFilename,
        fileFormat: signed.resourceType === "raw" ? "pdf" : "image",
        fileSizeBytes: parsed.data.fileSizeBytes,
        resourceType: signed.resourceType,
      }),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  } catch {
    // Non-fatal on sign; finalize is strictly fail-closed.
  }

  return signed;
}

export interface FinalizedAttachmentResult {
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

/**
 * Step 2 of receipt upload: verifies the server-issued grant token, validates
 * the Cloudinary response URL against the server-assigned public_id, persists
 * attachment metadata in `financial_attachments`, and writes a fail-closed
 * transactional audit log entry.
 */
export async function finalizeReceiptAttachmentService(
  actor: ServiceActor,
  rawInput: FinalizeReceiptAttachmentInput | unknown,
  ctx: RequestContext,
  options?: AttachmentServiceOptions,
): Promise<FinalizedAttachmentResult> {
  const parsed = finalizeReceiptAttachmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AttachmentServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid attachment metadata.",
    );
  }

  const grant = verifyUploadGrantToken(
    parsed.data.uploadGrantToken,
    options?.grantSecret,
  );
  if (!grant) {
    throw new AttachmentServiceError(
      "INVALID_UPLOAD_GRANT",
      400,
      "Upload authorization expired or is invalid. Please retry the upload.",
    );
  }

  if (grant.actorUserId !== actor.id) {
    throw new AttachmentServiceError(
      "FORBIDDEN_UPLOAD_GRANT",
      403,
      "Upload authorization token does not belong to the authenticated user.",
    );
  }

  if (parsed.data.resourceType !== grant.resourceType) {
    throw new AttachmentServiceError(
      "RESOURCE_TYPE_MISMATCH",
      400,
      "Uploaded asset type does not match the authorized file type.",
    );
  }

  if (parsed.data.bytes > grant.maxFileSizeBytes) {
    throw new AttachmentServiceError(
      "FILE_TOO_LARGE",
      400,
      "Uploaded file exceeds the allowed receipt size limit.",
    );
  }

  if (
    !isValidSignedReceiptUrl(
      parsed.data.secureUrl,
      grant.cloudinaryPublicId,
      grant.resourceType,
      options?.cloudinaryConfig,
    )
  ) {
    throw new AttachmentServiceError(
      "INVALID_ASSET_URL",
      400,
      "Uploaded asset URL does not match the authorized Cloudinary receipt location.",
    );
  }

  const fileFormat =
    grant.resourceType === "raw"
      ? "pdf"
      : (parsed.data.format || grant.fileFormat).toLowerCase();

  const db = getDb();

  return db.transaction(async (tx) => {
    const target = await resolveTransactionTarget(
      tx,
      grant.transactionType,
      grant.transactionPublicId,
    );
    if (!target) {
      throw new AttachmentServiceError(
        "TRANSACTION_NOT_FOUND",
        404,
        "Target financial transaction was not found.",
      );
    }

    if (target.isArchived) {
      throw new AttachmentServiceError(
        "ARCHIVED_READ_ONLY",
        409,
        "Cannot attach receipts to a transaction in an archived project.",
      );
    }

    // Idempotency check if finalize is retried for the same grant
    const [existing] = await tx
      .select()
      .from(financialAttachments)
      .where(eq(financialAttachments.publicId, grant.attachmentPublicId))
      .limit(1);

    if (existing) {
      if (
        existing.transactionType !== target.transactionType ||
        existing.transactionPublicId !== target.transactionPublicId
      ) {
        throw new AttachmentServiceError(
          "ATTACHMENT_CONFLICT",
          409,
          "Attachment identifier is already bound to another transaction.",
        );
      }

      const qs = new URLSearchParams({
        transactionType: existing.transactionType,
        transactionPublicId: existing.transactionPublicId,
      });
      return {
        publicId: existing.publicId,
        transactionType: existing.transactionType,
        transactionPublicId: existing.transactionPublicId,
        originalFilename: existing.originalFilename,
        resourceType: existing.resourceType,
        fileFormat: existing.fileFormat,
        mimeType: existing.mimeType,
        fileSizeBytes: existing.fileSizeBytes,
        status: "ACTIVE",
        uploadedAt: existing.uploadedAt.toISOString(),
        previewUrl: `/api/attachments/${existing.publicId}/file?${qs.toString()}`,
        downloadUrl: `/api/attachments/${existing.publicId}/file?${qs.toString()}&download=1`,
      };
    }

    const now = new Date();
    await tx.insert(financialAttachments).values({
      publicId: grant.attachmentPublicId,
      transactionType: target.transactionType,
      transactionId: target.transactionId,
      transactionPublicId: target.transactionPublicId,
      projectPublicId: target.projectPublicId,
      originalFilename: grant.originalFilename,
      cloudinaryPublicId: grant.cloudinaryPublicId,
      secureUrl: parsed.data.secureUrl,
      resourceType: grant.resourceType,
      fileFormat,
      mimeType: grant.mimeType,
      fileSizeBytes: parsed.data.bytes,
      uploadedByUserId: actor.id,
      uploadedAt: now,
      status: "ACTIVE",
    });

    if (options?.failAuditForTest) {
      throw new Error("Simulated transactional audit failure for fail-closed test.");
    }

    // Fail-closed transactional audit write
    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.RECEIPT_ATTACHMENT_UPLOADED,
        entityType: "FINANCIAL_ATTACHMENT",
        entityId: grant.attachmentPublicId,
        metadata: buildSafeAttachmentAuditMetadata({
          attachmentPublicId: grant.attachmentPublicId,
          transactionType: target.transactionType,
          transactionPublicId: target.transactionPublicId,
          originalFilename: grant.originalFilename,
          fileFormat,
          fileSizeBytes: parsed.data.bytes,
          resourceType: grant.resourceType,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    const qs = new URLSearchParams({
      transactionType: target.transactionType,
      transactionPublicId: target.transactionPublicId,
    });

    return {
      publicId: grant.attachmentPublicId,
      transactionType: target.transactionType,
      transactionPublicId: target.transactionPublicId,
      originalFilename: grant.originalFilename,
      resourceType: grant.resourceType,
      fileFormat,
      mimeType: grant.mimeType,
      fileSizeBytes: parsed.data.bytes,
      status: "ACTIVE",
      uploadedAt: now.toISOString(),
      previewUrl: `/api/attachments/${grant.attachmentPublicId}/file?${qs.toString()}`,
      downloadUrl: `/api/attachments/${grant.attachmentPublicId}/file?${qs.toString()}&download=1`,
    };
  });
}

export interface DeleteAttachmentResult {
  publicId: string;
  status: "DELETED";
  alreadyDeleted: boolean;
}

/**
 * Two-phase safe receipt deletion with Cloudinary reconciliation:
 * 1. Lock row FOR UPDATE, verify strict transaction ownership (anti-IDOR) and
 *    non-archived state, mark status = DELETING and increment delete_attempts.
 * 2. Call Cloudinary destroy API outside the DB lock.
 * 3. On Cloudinary success ("ok" or "not found"): mark DELETED + fail-closed
 *    transactional audit log. On Cloudinary failure: mark DELETE_FAILED with
 *    sanitized error message + audit log so the user can retry cleanly without
 *    silent database/storage divergence.
 */
export async function deleteReceiptAttachmentService(
  actor: ServiceActor,
  rawInput: DeleteReceiptAttachmentInput | unknown,
  ctx: RequestContext,
  options?: AttachmentServiceOptions,
): Promise<DeleteAttachmentResult> {
  const parsed = deleteReceiptAttachmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AttachmentServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid attachment deletion request.",
    );
  }

  const db = getDb();

  // Phase 1: Lock row & verify ownership
  const locked = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(financialAttachments)
      .where(eq(financialAttachments.publicId, parsed.data.attachmentPublicId))
      .for("update");

    if (
      !row ||
      row.transactionType !== parsed.data.transactionType ||
      row.transactionPublicId !== parsed.data.transactionPublicId
    ) {
      throw new AttachmentServiceError(
        "ATTACHMENT_NOT_FOUND",
        404,
        "Receipt attachment was not found for this transaction.",
      );
    }

    const target = await resolveTransactionTarget(
      tx,
      row.transactionType,
      row.transactionPublicId,
    );
    if (!target) {
      throw new AttachmentServiceError(
        "TRANSACTION_NOT_FOUND",
        404,
        "Parent financial transaction was not found.",
      );
    }

    if (target.isArchived) {
      throw new AttachmentServiceError(
        "ARCHIVED_READ_ONLY",
        409,
        "Cannot remove receipts from a transaction in an archived project.",
      );
    }

    if (row.status === "DELETED") {
      return {
        alreadyDeleted: true as const,
        row,
      };
    }

    if (row.status === "DELETING") {
      throw new AttachmentServiceError(
        "DELETE_IN_PROGRESS",
        409,
        "Receipt removal is already in progress. Please wait a moment and try again.",
      );
    }

    const nextAttempts = row.deleteAttempts + 1;
    await tx
      .update(financialAttachments)
      .set({
        status: "DELETING",
        deleteReason: parsed.data.deleteReason,
        deleteError: null,
        deleteAttempts: nextAttempts,
        lastDeleteAttemptAt: new Date(),
      })
      .where(eq(financialAttachments.id, row.id));

    return {
      alreadyDeleted: false as const,
      row: {
        ...row,
        deleteAttempts: nextAttempts,
      },
    };
  });

  if (locked.alreadyDeleted) {
    return {
      publicId: locked.row.publicId,
      status: "DELETED",
      alreadyDeleted: true,
    };
  }

  // Phase 2: External Cloudinary destroy
  const destroyFn = options?.destroyAsset ?? destroyCloudinaryAsset;
  const destroyResult = await destroyFn(
    locked.row.cloudinaryPublicId,
    locked.row.resourceType,
    options?.cloudinaryConfig,
  );

  if (!destroyResult.ok) {
    const safeError = (
      destroyResult.error ?? "Failed to remove receipt from Cloudinary storage."
    ).slice(0, 500);

    await db.transaction(async (tx) => {
      await tx
        .update(financialAttachments)
        .set({
          status: "DELETE_FAILED",
          deleteError: safeError,
        })
        .where(eq(financialAttachments.id, locked.row.id));

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.RECEIPT_ATTACHMENT_DELETE_FAILED,
          entityType: "FINANCIAL_ATTACHMENT",
          entityId: locked.row.publicId,
          metadata: buildSafeAttachmentAuditMetadata({
            attachmentPublicId: locked.row.publicId,
            transactionType: locked.row.transactionType,
            transactionPublicId: locked.row.transactionPublicId,
            originalFilename: locked.row.originalFilename,
            fileFormat: locked.row.fileFormat,
            fileSizeBytes: locked.row.fileSizeBytes,
            resourceType: locked.row.resourceType,
            deleteReason: parsed.data.deleteReason,
            deleteAttempts: locked.row.deleteAttempts,
            errorSummary: safeError.slice(0, 180),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    throw new AttachmentServiceError(
      "CLOUDINARY_DELETE_FAILED",
      502,
      "Cloudinary asset deletion failed. The receipt has been marked as pending cleanup so you can retry safely.",
    );
  }

  // Phase 3: Transactional commit + fail-closed audit
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(financialAttachments)
        .set({
          status: "DELETED",
          deletedAt: new Date(),
          deletedByUserId: actor.id,
          deleteReason: parsed.data.deleteReason,
          deleteError: null,
        })
        .where(eq(financialAttachments.id, locked.row.id));

      if (options?.failAuditForTest) {
        throw new Error(
          "Simulated transactional audit failure during attachment deletion.",
        );
      }

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.RECEIPT_ATTACHMENT_DELETED,
          entityType: "FINANCIAL_ATTACHMENT",
          entityId: locked.row.publicId,
          metadata: buildSafeAttachmentAuditMetadata({
            attachmentPublicId: locked.row.publicId,
            transactionType: locked.row.transactionType,
            transactionPublicId: locked.row.transactionPublicId,
            originalFilename: locked.row.originalFilename,
            fileFormat: locked.row.fileFormat,
            fileSizeBytes: locked.row.fileSizeBytes,
            resourceType: locked.row.resourceType,
            deleteReason: parsed.data.deleteReason,
            deleteAttempts: locked.row.deleteAttempts,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });
  } catch (error) {
    // Prevent row from remaining stuck in DELETING if the final DB/audit transaction rolled back
    try {
      await db
        .update(financialAttachments)
        .set({
          status: "DELETE_FAILED",
          deleteError:
            "Audit/database finalization failed after storage deletion; retry cleanup to reconcile.",
        })
        .where(eq(financialAttachments.id, locked.row.id));
    } catch {
      // Ignore fallback update error; surface primary error
    }
    throw error;
  }

  return {
    publicId: locked.row.publicId,
    status: "DELETED",
    alreadyDeleted: false,
  };
}
