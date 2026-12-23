import { and, asc, count, eq, inArray, max } from "drizzle-orm";
import { getDb } from "@/db";
import { portfolioImages, portfolioProjects, projects } from "@/db/schema";
import { PORTFOLIO_MAX_IMAGES_PER_ENTRY } from "@/lib/constants/enums";
import { type CloudinaryConfig, getCloudinaryConfig } from "@/lib/env";
import {
  ALLOWED_PORTFOLIO_IMAGE_FORMATS,
  finalizePortfolioImageSchema,
  portfolioImageActionSchema,
  reorderPortfolioImagesSchema,
  signPortfolioImageSchema,
  updatePortfolioImageSchema,
} from "@/lib/validators/portfolio";
import {
  AUDIT_ACTIONS,
  buildSafePhase7AuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  createPortfolioImageUploadSignature,
  destroyCloudinaryAsset,
  isValidSignedPortfolioImageUrl,
  type SignedPortfolioImageUpload,
  verifyPortfolioUploadGrantToken,
} from "@/server/cloudinary";
import { assertUploadSignRateLimit } from "@/server/services/attachments";
import type { ServiceActor } from "@/server/services/clients";

export class PortfolioImageServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "PortfolioImageServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface PortfolioImageServiceOptions {
  cloudinaryConfig?: CloudinaryConfig | null;
  grantSecret?: string;
  fetchImpl?: typeof fetch;
  failAuditForTest?: boolean;
  skipRateLimit?: boolean;
}

export interface PortfolioImageItemResult {
  publicId: string;
  secureUrl: string;
  width: number | null;
  height: number | null;
  fileFormat: string;
  fileSizeBytes: number;
  altText: string | null;
  caption: string | null;
  sortOrder: number;
  status: "ACTIVE" | "DELETING" | "DELETE_FAILED" | "DELETED";
  isCover: boolean;
  deleteError: string | null;
  deleteAttempts: number;
}

async function assertPortfolioMutableForImages(
  portfolioPublicId: string,
  tx?: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
) {
  const db = tx ?? getDb();
  const [entry] = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, portfolioPublicId))
    .limit(1);

  if (!entry) {
    throw new PortfolioImageServiceError(
      "NOT_FOUND",
      404,
      "Portfolio entry not found.",
    );
  }
  if (entry.status === "PUBLISHED") {
    throw new PortfolioImageServiceError(
      "PUBLISHED_LOCKED",
      409,
      "Published entries must be unpublished to Draft before modifying images.",
    );
  }
  if (entry.status === "ARCHIVED") {
    throw new PortfolioImageServiceError(
      "ARCHIVED_LOCKED",
      409,
      "Archived entries must be restored to Draft before modifying images.",
    );
  }

  let linkedProjectPublicId: string | null = null;
  if (entry.projectId !== null) {
    const [proj] = await db
      .select({
        publicId: projects.publicId,
        isArchived: projects.isArchived,
      })
      .from(projects)
      .where(eq(projects.id, entry.projectId))
      .limit(1);
    if (proj?.isArchived) {
      throw new PortfolioImageServiceError(
        "ARCHIVED_READ_ONLY",
        409,
        "Cannot modify images for a portfolio entry linked to an archived project.",
      );
    }
    linkedProjectPublicId = proj?.publicId ?? null;
  }

  return { entry, linkedProjectPublicId };
}

export async function signPortfolioImageUploadService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<SignedPortfolioImageUpload> {
  const parsed = signPortfolioImageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid image upload request.",
    );
  }

  const { entry } = await assertPortfolioMutableForImages(
    parsed.data.portfolioPublicId,
  );

  const db = getDb();
  const [countRow] = await db
    .select({ total: count() })
    .from(portfolioImages)
    .where(
      and(
        eq(portfolioImages.portfolioProjectId, entry.id),
        inArray(portfolioImages.status, ["ACTIVE", "DELETING", "DELETE_FAILED"]),
      ),
    );
  if (Number(countRow?.total ?? 0) >= PORTFOLIO_MAX_IMAGES_PER_ENTRY) {
    throw new PortfolioImageServiceError(
      "IMAGE_LIMIT_REACHED",
      409,
      `Maximum of ${PORTFOLIO_MAX_IMAGES_PER_ENTRY} images per portfolio entry reached.`,
    );
  }

  if (!options?.skipRateLimit) {
    await assertUploadSignRateLimit(actor, ctx).catch((err: unknown) => {
      const e = err as { code?: string; status?: number; message?: string };
      throw new PortfolioImageServiceError(
        e.code ?? "RATE_LIMITED",
        e.status ?? 429,
        e.message ?? "Upload rate limit reached.",
      );
    });
  }

  const config =
    options?.cloudinaryConfig !== undefined
      ? options.cloudinaryConfig
      : getCloudinaryConfig();

  const signed = createPortfolioImageUploadSignature(
    {
      actorUserId: actor.id,
      portfolioPublicId: entry.publicId,
      mimeType: parsed.data.mimeType,
    },
    config,
    undefined,
    options?.grantSecret,
  );

  if (!signed) {
    throw new PortfolioImageServiceError(
      "CLOUDINARY_UNCONFIGURED",
      503,
      "Cloudinary image upload is not configured on the server.",
    );
  }

  return signed;
}

export async function finalizePortfolioImageService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<PortfolioImageItemResult> {
  const parsed = finalizePortfolioImageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid portfolio image metadata.",
    );
  }

  const data = parsed.data;
  const grant = verifyPortfolioUploadGrantToken(
    data.uploadGrantToken,
    options?.grantSecret,
  );
  if (!grant) {
    throw new PortfolioImageServiceError(
      "INVALID_UPLOAD_GRANT",
      400,
      "Upload authorization expired or is invalid. Please retry.",
    );
  }
  if (grant.actorUserId !== actor.id) {
    throw new PortfolioImageServiceError(
      "FORBIDDEN_UPLOAD_GRANT",
      403,
      "Upload authorization belongs to a different user.",
    );
  }
  if (grant.portfolioPublicId !== data.portfolioPublicId) {
    throw new PortfolioImageServiceError(
      "FORBIDDEN_UPLOAD_GRANT",
      403,
      "Upload authorization does not match this portfolio entry.",
    );
  }
  if (data.cloudinaryPublicId !== grant.cloudinaryPublicId) {
    throw new PortfolioImageServiceError(
      "METADATA_MISMATCH",
      400,
      "Uploaded asset identifier does not match the signed upload grant.",
    );
  }
  if (
    !(ALLOWED_PORTFOLIO_IMAGE_FORMATS as readonly string[]).includes(
      data.fileFormat,
    ) ||
    data.fileSizeBytes > grant.maxFileSizeBytes
  ) {
    throw new PortfolioImageServiceError(
      "METADATA_MISMATCH",
      400,
      "Uploaded image format or size exceeds permitted constraints.",
    );
  }

  const config =
    options?.cloudinaryConfig !== undefined
      ? options.cloudinaryConfig
      : getCloudinaryConfig();
  if (
    !isValidSignedPortfolioImageUrl(
      data.secureUrl,
      data.cloudinaryPublicId,
      data.portfolioPublicId,
      config,
    )
  ) {
    throw new PortfolioImageServiceError(
      "INVALID_ASSET_URL",
      400,
      "Uploaded image URL failed Cloudinary portfolio validation.",
    );
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const [lockedEntry] = await tx
      .select()
      .from(portfolioProjects)
      .where(eq(portfolioProjects.publicId, data.portfolioPublicId))
      .for("update");

    if (!lockedEntry) {
      throw new PortfolioImageServiceError(
        "NOT_FOUND",
        404,
        "Portfolio entry not found.",
      );
    }

    const { linkedProjectPublicId } = await assertPortfolioMutableForImages(
      data.portfolioPublicId,
      tx,
    );

    const [dup] = await tx
      .select({ id: portfolioImages.id })
      .from(portfolioImages)
      .where(eq(portfolioImages.cloudinaryPublicId, data.cloudinaryPublicId))
      .limit(1);
    if (dup) {
      throw new PortfolioImageServiceError(
        "DUPLICATE_ASSET",
        409,
        "This uploaded image has already been finalized.",
      );
    }

    const [countRow] = await tx
      .select({ total: count() })
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.portfolioProjectId, lockedEntry.id),
          inArray(portfolioImages.status, ["ACTIVE", "DELETING", "DELETE_FAILED"]),
        ),
      );
    if (Number(countRow?.total ?? 0) >= PORTFOLIO_MAX_IMAGES_PER_ENTRY) {
      throw new PortfolioImageServiceError(
        "IMAGE_LIMIT_REACHED",
        409,
        `Maximum of ${PORTFOLIO_MAX_IMAGES_PER_ENTRY} images per portfolio entry reached.`,
      );
    }

    const [maxSort] = await tx
      .select({ maxSort: max(portfolioImages.sortOrder) })
      .from(portfolioImages)
      .where(eq(portfolioImages.portfolioProjectId, lockedEntry.id));
    const nextSort =
      maxSort?.maxSort !== null && maxSort?.maxSort !== undefined
        ? Number(maxSort.maxSort) + 1
        : 0;

    const insertRes = await tx.insert(portfolioImages).values({
      publicId: grant.imagePublicId,
      portfolioProjectId: lockedEntry.id,
      cloudinaryPublicId: data.cloudinaryPublicId,
      secureUrl: data.secureUrl,
      width: data.width ?? null,
      height: data.height ?? null,
      fileFormat: data.fileFormat,
      fileSizeBytes: data.fileSizeBytes,
      altText: data.altText,
      caption: data.caption,
      sortOrder: nextSort,
      status: "ACTIVE",
      uploadedByUserId: actor.id,
    });
    const insertedId = Number(insertRes[0].insertId);
    const shouldBeCover =
      data.setAsCover || lockedEntry.coverImageId === null;

    await tx
      .update(portfolioProjects)
      .set({
        ...(shouldBeCover ? { coverImageId: insertedId } : {}),
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, lockedEntry.id));

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPLOADED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: lockedEntry.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: lockedEntry.publicId,
          imagePublicId: grant.imagePublicId,
          fileFormat: data.fileFormat,
          fileSizeBytes: data.fileSizeBytes,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      publicId: grant.imagePublicId,
      secureUrl: data.secureUrl,
      width: data.width ?? null,
      height: data.height ?? null,
      fileFormat: data.fileFormat,
      fileSizeBytes: data.fileSizeBytes,
      altText: data.altText,
      caption: data.caption,
      sortOrder: nextSort,
      status: "ACTIVE",
      isCover: shouldBeCover,
      deleteError: null,
      deleteAttempts: 0,
    };
  });
}

export async function updatePortfolioImageService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<{ publicId: string }> {
  const parsed = updatePortfolioImageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid image details.",
    );
  }

  const db = getDb();
  const data = parsed.data;
  await db.transaction(async (tx) => {
    const { entry, linkedProjectPublicId } =
      await assertPortfolioMutableForImages(data.portfolioPublicId, tx);

    const [img] = await tx
      .select()
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.publicId, data.imagePublicId),
          eq(portfolioImages.portfolioProjectId, entry.id),
        ),
      )
      .limit(1);

    if (!img || img.status !== "ACTIVE") {
      throw new PortfolioImageServiceError(
        "NOT_FOUND",
        404,
        "Active portfolio image not found.",
      );
    }

    await tx
      .update(portfolioImages)
      .set({ altText: data.altText, caption: data.caption })
      .where(eq(portfolioImages.id, img.id));

    await tx
      .update(portfolioProjects)
      .set({
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, entry.id));

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPDATED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: entry.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: entry.publicId,
          imagePublicId: img.publicId,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return { publicId: data.imagePublicId };
}

export async function setCoverPortfolioImageService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<{ publicId: string }> {
  const parsed = portfolioImageActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      "Invalid cover image request.",
    );
  }

  const db = getDb();
  const data = parsed.data;
  await db.transaction(async (tx) => {
    const { entry, linkedProjectPublicId } =
      await assertPortfolioMutableForImages(data.portfolioPublicId, tx);

    const [img] = await tx
      .select()
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.publicId, data.imagePublicId),
          eq(portfolioImages.portfolioProjectId, entry.id),
        ),
      )
      .limit(1);

    if (!img || img.status !== "ACTIVE") {
      throw new PortfolioImageServiceError(
        "NOT_FOUND",
        404,
        "Active portfolio image not found.",
      );
    }
    if (!img.altText?.trim()) {
      throw new PortfolioImageServiceError(
        "ALT_TEXT_REQUIRED",
        400,
        "Cover image must have alt text before being selected.",
      );
    }

    await tx
      .update(portfolioProjects)
      .set({
        coverImageId: img.id,
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, entry.id));

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPDATED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: entry.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: entry.publicId,
          imagePublicId: img.publicId,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return { publicId: data.imagePublicId };
}

export async function reorderPortfolioImagesService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<{ imageCount: number }> {
  const parsed = reorderPortfolioImagesSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid image order.",
    );
  }

  const db = getDb();
  const data = parsed.data;
  await db.transaction(async (tx) => {
    const { entry, linkedProjectPublicId } =
      await assertPortfolioMutableForImages(data.portfolioPublicId, tx);

    const activeRows = await tx
      .select({ id: portfolioImages.id, publicId: portfolioImages.publicId })
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.portfolioProjectId, entry.id),
          eq(portfolioImages.status, "ACTIVE"),
        ),
      )
      .orderBy(asc(portfolioImages.sortOrder));

    const map = new Map(activeRows.map((r) => [r.publicId, r.id]));
    if (
      data.orderedImagePublicIds.length !== map.size ||
      data.orderedImagePublicIds.some((id) => !map.has(id))
    ) {
      throw new PortfolioImageServiceError(
        "VALIDATION_ERROR",
        400,
        "Order list must include all active images for this entry.",
      );
    }

    for (let i = 0; i < data.orderedImagePublicIds.length; i++) {
      await tx
        .update(portfolioImages)
        .set({ sortOrder: i })
        .where(eq(portfolioImages.id, map.get(data.orderedImagePublicIds[i]!)!));
    }

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_UPDATED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: entry.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: entry.publicId,
          imageCount: data.orderedImagePublicIds.length,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return { imageCount: data.orderedImagePublicIds.length };
}

export async function deletePortfolioImageService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioImageServiceOptions,
): Promise<{ publicId: string; status: "DELETED" }> {
  const parsed = portfolioImageActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioImageServiceError(
      "VALIDATION_ERROR",
      400,
      "Invalid image deletion request.",
    );
  }

  const db = getDb();
  const data = parsed.data;

  // Phase 1: Lock & transition to DELETING
  const locked = await db.transaction(async (tx) => {
    const { entry, linkedProjectPublicId } =
      await assertPortfolioMutableForImages(data.portfolioPublicId, tx);

    const [row] = await tx
      .select()
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.publicId, data.imagePublicId),
          eq(portfolioImages.portfolioProjectId, entry.id),
        ),
      )
      .for("update");

    if (!row) {
      throw new PortfolioImageServiceError(
        "NOT_FOUND",
        404,
        "Portfolio image not found.",
      );
    }
    if (row.status === "DELETED") {
      throw new PortfolioImageServiceError(
        "ALREADY_DELETED",
        409,
        "Portfolio image has already been deleted.",
      );
    }
    if (row.status === "DELETING") {
      throw new PortfolioImageServiceError(
        "DELETE_IN_PROGRESS",
        409,
        "Deletion is already in progress for this image.",
      );
    }

    const nextAttempts = row.deleteAttempts + 1;
    await tx
      .update(portfolioImages)
      .set({
        status: "DELETING",
        deleteAttempts: nextAttempts,
        lastDeleteAttemptAt: new Date(),
        deleteError: null,
      })
      .where(eq(portfolioImages.id, row.id));

    return { row, entry, linkedProjectPublicId, nextAttempts };
  });

  // Phase 2: External Cloudinary destroy
  const config =
    options?.cloudinaryConfig !== undefined
      ? options.cloudinaryConfig
      : getCloudinaryConfig();

  const destroyRes = await destroyCloudinaryAsset(
    locked.row.cloudinaryPublicId,
    "image",
    config,
    options?.fetchImpl,
  );

  // Phase 3: Reconcile DB + fail-closed audit
  if (!destroyRes.ok) {
    const errText = (
      destroyRes.error ?? "Cloudinary deletion failed."
    ).slice(0, 500);
    await db.transaction(async (tx) => {
      await tx
        .update(portfolioImages)
        .set({
          status: "DELETE_FAILED",
          deleteError: errText,
          lastDeleteAttemptAt: new Date(),
        })
        .where(eq(portfolioImages.id, locked.row.id));

      if (options?.failAuditForTest) {
        throw new Error("Simulated audit failure");
      }

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_DELETE_FAILED,
          entityType: "PORTFOLIO_PROJECT",
          entityId: locked.entry.publicId,
          projectPublicId: locked.linkedProjectPublicId,
          metadata: buildSafePhase7AuditMetadata({
            portfolioPublicId: locked.entry.publicId,
            imagePublicId: locked.row.publicId,
            deleteAttempts: locked.nextAttempts,
            errorSummary: errText,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    throw new PortfolioImageServiceError(
      "CLOUDINARY_DELETE_FAILED",
      502,
      `Could not delete image from Cloudinary: ${errText}. You can retry cleanup.`,
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(portfolioImages)
      .set({
        status: "DELETED",
        deletedAt: new Date(),
        deleteError: null,
      })
      .where(eq(portfolioImages.id, locked.row.id));

    if (locked.entry.coverImageId === locked.row.id) {
      await tx
        .update(portfolioProjects)
        .set({
          coverImageId: null,
          clientApprovalConfirmed: false,
          approvalConfirmedByUserId: null,
          approvalConfirmedAt: null,
          updatedByUserId: actor.id,
        })
        .where(eq(portfolioProjects.id, locked.entry.id));
    }

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_IMAGE_DELETED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: locked.entry.publicId,
        projectPublicId: locked.linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: locked.entry.publicId,
          imagePublicId: locked.row.publicId,
          deleteAttempts: locked.nextAttempts,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return { publicId: locked.row.publicId, status: "DELETED" };
}
