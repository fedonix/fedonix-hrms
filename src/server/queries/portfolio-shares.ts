import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  portfolioImages,
  portfolioProjects,
  portfolioShareItems,
  portfolioShares,
  users,
  type PortfolioShareTemplate,
  type PortfolioStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import { requireMemberAccess } from "@/server/auth/guards";

export interface ShareablePortfolioItemDto {
  publicId: string;
  slug: string;
  title: string;
  tagline: string | null;
  industry: string | null;
  services: string[];
  projectUrl: string | null;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
}

export interface PortfolioShareListItemDto {
  publicId: string;
  label: string | null;
  messageTemplate: PortfolioShareTemplate;
  expiresAt: string | null;
  isExpired: boolean;
  revokedAt: string | null;
  regeneratedCount: number;
  tokenRotatedAt: string | null;
  createdAt: string;
  createdBy: { username: string; displayName: string } | null;
  revokedBy: { username: string; displayName: string } | null;
  items: Array<{
    publicId: string;
    slug: string;
    title: string;
    status: PortfolioStatus;
  }>;
}

function parseTags(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((x): x is string => typeof x === "string");
}

export async function listPublishedPortfolioForSharing(): Promise<
  ShareablePortfolioItemDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .select({
      publicId: portfolioProjects.publicId,
      slug: portfolioProjects.slug,
      title: portfolioProjects.title,
      tagline: portfolioProjects.tagline,
      industry: portfolioProjects.industry,
      services: portfolioProjects.services,
      projectUrl: portfolioProjects.projectUrl,
      coverImageId: portfolioProjects.coverImageId,
    })
    .from(portfolioProjects)
    .where(
      and(
        eq(portfolioProjects.status, "PUBLISHED"),
        eq(portfolioProjects.clientApprovalConfirmed, true),
      ),
    )
    .orderBy(
      desc(portfolioProjects.isFeatured),
      asc(portfolioProjects.displayOrder),
      desc(portfolioProjects.publishedAt),
    );

  const coverIds = rows
    .map((r) => r.coverImageId)
    .filter((id): id is number => id !== null);

  const coverMap = new Map<number, { url: string; alt: string | null }>();
  if (coverIds.length > 0) {
    const imgRows = await db
      .select({
        id: portfolioImages.id,
        secureUrl: portfolioImages.secureUrl,
        altText: portfolioImages.altText,
      })
      .from(portfolioImages)
      .where(
        and(
          inArray(portfolioImages.id, coverIds),
          eq(portfolioImages.status, "ACTIVE"),
        ),
      );
    for (const img of imgRows) {
      coverMap.set(img.id, { url: img.secureUrl, alt: img.altText });
    }
  }

  return rows.map((r) => {
    const cover = r.coverImageId ? coverMap.get(r.coverImageId) : undefined;
    return {
      publicId: r.publicId,
      slug: r.slug,
      title: r.title,
      tagline: r.tagline,
      industry: r.industry,
      services: parseTags(r.services),
      projectUrl: r.projectUrl,
      coverImageUrl: cover?.url ?? null,
      coverImageAlt: cover?.alt ?? null,
    };
  });
}

/**
 * Lists share records for management. Never selects or returns `tokenHash`.
 */
export async function listPortfolioShares(): Promise<
  PortfolioShareListItemDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const shares = await db
    .select({
      id: portfolioShares.id,
      publicId: portfolioShares.publicId,
      label: portfolioShares.label,
      messageTemplate: portfolioShares.messageTemplate,
      expiresAt: portfolioShares.expiresAt,
      revokedAt: portfolioShares.revokedAt,
      regeneratedCount: portfolioShares.regeneratedCount,
      tokenRotatedAt: portfolioShares.tokenRotatedAt,
      createdAt: portfolioShares.createdAt,
      createdByUserId: portfolioShares.createdByUserId,
      revokedByUserId: portfolioShares.revokedByUserId,
    })
    .from(portfolioShares)
    .orderBy(desc(portfolioShares.createdAt))
    .limit(50);

  if (shares.length === 0) return [];

  const shareIds = shares.map((s) => s.id);
  const userIds = Array.from(
    new Set(
      shares
        .flatMap((s) => [s.createdByUserId, s.revokedByUserId])
        .filter((id): id is number => id !== null),
    ),
  );

  const [userRows, itemRows] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
    db
      .select({
        shareId: portfolioShareItems.shareId,
        publicId: portfolioProjects.publicId,
        slug: portfolioProjects.slug,
        title: portfolioProjects.title,
        status: portfolioProjects.status,
      })
      .from(portfolioShareItems)
      .innerJoin(
        portfolioProjects,
        eq(portfolioShareItems.portfolioProjectId, portfolioProjects.id),
      )
      .where(inArray(portfolioShareItems.shareId, shareIds))
      .orderBy(asc(portfolioShareItems.sortOrder)),
  ]);

  const userMap = new Map(
    userRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  const itemsByShare = new Map<
    number,
    PortfolioShareListItemDto["items"]
  >();
  for (const item of itemRows) {
    const list = itemsByShare.get(item.shareId) ?? [];
    list.push({
      publicId: item.publicId,
      slug: item.slug,
      title: item.title,
      status: item.status,
    });
    itemsByShare.set(item.shareId, list);
  }

  const nowMs = Date.now();
  return shares.map((s) => ({
    publicId: s.publicId,
    label: s.label,
    messageTemplate: s.messageTemplate,
    expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
    isExpired:
      s.revokedAt === null &&
      s.expiresAt !== null &&
      s.expiresAt.getTime() <= nowMs,
    revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
    regeneratedCount: s.regeneratedCount,
    tokenRotatedAt: s.tokenRotatedAt ? s.tokenRotatedAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    createdBy: s.createdByUserId
      ? (userMap.get(s.createdByUserId) ?? null)
      : null,
    revokedBy: s.revokedByUserId
      ? (userMap.get(s.revokedByUserId) ?? null)
      : null,
    items: itemsByShare.get(s.id) ?? [],
  }));
}
