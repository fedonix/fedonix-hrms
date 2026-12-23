import { and, count, eq, gte, inArray } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  auditLogs,
  portfolioProjects,
  portfolioShareItems,
  portfolioShares,
} from "@/db/schema";
import { getPublicSiteUrl } from "@/lib/env";
import {
  createShareSchema,
  shareIdActionSchema,
} from "@/lib/validators/portfolio";
import {
  AUDIT_ACTIONS,
  buildSafePhase7AuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  buildShareUrl,
  generateShareToken,
  hashShareToken,
} from "@/server/portfolio/share-token";
import type { ServiceActor } from "@/server/services/clients";

const SHARE_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const SHARE_RATE_LIMIT_MAX = 30;

export class PortfolioShareServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "PortfolioShareServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface PortfolioShareServiceOptions {
  publicSiteOrigin?: string;
  skipRateLimit?: boolean;
  failAuditForTest?: boolean;
  rateLimitMaxOverride?: number;
}

export interface CreatedShareResult {
  sharePublicId: string;
  shareUrl: string;
  expiresAtIso: string | null;
  itemCount: number;
}

export async function assertShareCreateRateLimit(
  actor: ServiceActor,
  maxOverride?: number,
): Promise<void> {
  const db = getDb();
  const windowStart = new Date(Date.now() - SHARE_RATE_LIMIT_WINDOW_MS);
  const limit = maxOverride ?? SHARE_RATE_LIMIT_MAX;

  const [row] = await db
    .select({ total: count() })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.actorUserId, actor.id),
        inArray(auditLogs.action, [
          AUDIT_ACTIONS.PORTFOLIO_SHARE_CREATED,
          AUDIT_ACTIONS.PORTFOLIO_SHARE_REGENERATED,
        ]),
        gte(auditLogs.createdAt, windowStart),
      ),
    );

  if (Number(row?.total ?? 0) >= limit) {
    throw new PortfolioShareServiceError(
      "RATE_LIMITED",
      429,
      "Share creation rate limit reached. Please wait a few minutes before creating more links.",
    );
  }
}

export async function createPortfolioShareService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioShareServiceOptions,
): Promise<CreatedShareResult> {
  const parsed = createShareSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioShareServiceError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues[0]?.message ?? "Invalid share request.",
    );
  }

  const data = parsed.data;
  if (!options?.skipRateLimit) {
    await assertShareCreateRateLimit(actor, options?.rateLimitMaxOverride);
  }

  let siteOrigin: string;
  try {
    siteOrigin = options?.publicSiteOrigin ?? getPublicSiteUrl();
  } catch (err) {
    throw new PortfolioShareServiceError(
      "CONFIG_ERROR",
      500,
      err instanceof Error ? err.message : "PUBLIC_SITE_URL is not configured.",
    );
  }

  const db = getDb();
  const selectedRows = await db
    .select({
      id: portfolioProjects.id,
      publicId: portfolioProjects.publicId,
      status: portfolioProjects.status,
      clientApprovalConfirmed: portfolioProjects.clientApprovalConfirmed,
    })
    .from(portfolioProjects)
    .where(inArray(portfolioProjects.publicId, data.portfolioPublicIds));

  const rowMap = new Map(selectedRows.map((r) => [r.publicId, r]));
  if (rowMap.size !== data.portfolioPublicIds.length) {
    throw new PortfolioShareServiceError(
      "NOT_FOUND",
      404,
      "One or more selected portfolio projects were not found.",
    );
  }

  for (const pid of data.portfolioPublicIds) {
    const row = rowMap.get(pid)!;
    if (row.status !== "PUBLISHED" || !row.clientApprovalConfirmed) {
      throw new PortfolioShareServiceError(
        "UNPUBLISHED_SELECTION",
        409,
        "Only Published and client-approved portfolio entries can be shared.",
      );
    }
  }

  const rawToken = generateShareToken();
  const tokenHash = hashShareToken(rawToken);
  const sharePublicId = ulid();
  const expiresAt =
    data.expiresInDays !== undefined
      ? new Date(Date.now() + data.expiresInDays * 86_400_000)
      : null;

  await db.transaction(async (tx) => {
    const ins = await tx.insert(portfolioShares).values({
      publicId: sharePublicId,
      tokenHash,
      label: data.label,
      messageTemplate: data.messageTemplate,
      expiresAt,
      createdByUserId: actor.id,
    });
    const shareId = Number(ins[0].insertId);

    await tx.insert(portfolioShareItems).values(
      data.portfolioPublicIds.map((pid, idx) => ({
        shareId,
        portfolioProjectId: rowMap.get(pid)!.id,
        sortOrder: idx,
      })),
    );

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_SHARE_CREATED,
        entityType: "PORTFOLIO_SHARE",
        entityId: sharePublicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          sharePublicId,
          itemCount: data.portfolioPublicIds.length,
          messageTemplate: data.messageTemplate,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    sharePublicId,
    shareUrl: buildShareUrl(siteOrigin, rawToken),
    expiresAtIso: expiresAt ? expiresAt.toISOString() : null,
    itemCount: data.portfolioPublicIds.length,
  };
}

export async function regeneratePortfolioShareService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioShareServiceOptions,
): Promise<{ sharePublicId: string; shareUrl: string }> {
  const parsed = shareIdActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioShareServiceError(
      "VALIDATION_ERROR",
      400,
      "Invalid share identifier.",
    );
  }

  if (!options?.skipRateLimit) {
    await assertShareCreateRateLimit(actor, options?.rateLimitMaxOverride);
  }

  let siteOrigin: string;
  try {
    siteOrigin = options?.publicSiteOrigin ?? getPublicSiteUrl();
  } catch (err) {
    throw new PortfolioShareServiceError(
      "CONFIG_ERROR",
      500,
      err instanceof Error ? err.message : "PUBLIC_SITE_URL is not configured.",
    );
  }

  const rawToken = generateShareToken();
  const nextHash = hashShareToken(rawToken);
  const now = new Date();
  const db = getDb();

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(portfolioShares)
      .where(eq(portfolioShares.publicId, parsed.data.sharePublicId))
      .for("update");

    if (!existing) {
      throw new PortfolioShareServiceError(
        "NOT_FOUND",
        404,
        "Share link not found.",
      );
    }
    if (existing.revokedAt !== null) {
      throw new PortfolioShareServiceError(
        "SHARE_REVOKED",
        409,
        "Revoked share links cannot be regenerated. Create a new share link instead.",
      );
    }

    const nextCount = existing.regeneratedCount + 1;
    await tx
      .update(portfolioShares)
      .set({
        tokenHash: nextHash,
        regeneratedCount: nextCount,
        tokenRotatedAt: now,
      })
      .where(eq(portfolioShares.id, existing.id));

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_SHARE_REGENERATED,
        entityType: "PORTFOLIO_SHARE",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          sharePublicId: existing.publicId,
          regeneratedCount: nextCount,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    sharePublicId: parsed.data.sharePublicId,
    shareUrl: buildShareUrl(siteOrigin, rawToken),
  };
}

export async function revokePortfolioShareService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  options?: PortfolioShareServiceOptions,
): Promise<{ sharePublicId: string; revokedAtIso: string }> {
  const parsed = shareIdActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PortfolioShareServiceError(
      "VALIDATION_ERROR",
      400,
      "Invalid share identifier.",
    );
  }

  const now = new Date();
  const db = getDb();

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(portfolioShares)
      .where(eq(portfolioShares.publicId, parsed.data.sharePublicId))
      .for("update");

    if (!existing) {
      throw new PortfolioShareServiceError(
        "NOT_FOUND",
        404,
        "Share link not found.",
      );
    }
    if (existing.revokedAt !== null) {
      throw new PortfolioShareServiceError(
        "ALREADY_REVOKED",
        409,
        "This share link is already revoked.",
      );
    }

    await tx
      .update(portfolioShares)
      .set({
        revokedAt: now,
        revokedByUserId: actor.id,
      })
      .where(eq(portfolioShares.id, existing.id));

    if (options?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_SHARE_REVOKED,
        entityType: "PORTFOLIO_SHARE",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          sharePublicId: existing.publicId,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    sharePublicId: parsed.data.sharePublicId,
    revokedAtIso: now.toISOString(),
  };
}
