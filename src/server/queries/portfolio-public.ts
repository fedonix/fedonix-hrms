import { and, asc, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  portfolioImages,
  portfolioProjects,
  portfolioShareItems,
  portfolioShares,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  isSafePublicHttpsUrl,
  SLUG_PATTERN,
} from "@/lib/validators/portfolio";
import {
  hashShareToken,
  isWellFormedShareToken,
} from "@/server/portfolio/share-token";

/**
 * Dedicated public-only portfolio DTOs.
 * Intentionally excludes internal IDs (publicId, projectId), client records,
 * financial data, credentials, handovers, audit metadata, and Cloudinary
 * internal public_ids/upload grants.
 */
export interface PublicPortfolioImageDto {
  secureUrl: string;
  width: number | null;
  height: number | null;
  altText: string;
  caption: string | null;
}

export interface PublicPortfolioSummaryDto {
  slug: string;
  title: string;
  tagline: string | null;
  industry: string | null;
  publicClientLabel: string | null;
  services: string[];
  technologies: string[];
  completedOn: string | null;
  isFeatured: boolean;
  coverImage: PublicPortfolioImageDto | null;
}

export interface PublicPortfolioDetailDto extends PublicPortfolioSummaryDto {
  summary: string;
  projectUrl: string | null;
  galleryImages: PublicPortfolioImageDto[];
}

export interface PublicSharePageDto {
  items: PublicPortfolioDetailDto[];
}

function parsePublicTags(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
    .slice(0, 12);
}

function safePublicUrl(url: string | null): string | null {
  if (!url) return null;
  return isSafePublicHttpsUrl(url) ? url : null;
}

/**
 * Lists all explicitly PUBLISHED + client-approved portfolio entries for `/work`.
 */
export async function listPublicPortfolioEntries(): Promise<
  PublicPortfolioSummaryDto[]
> {
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .select({
      id: portfolioProjects.id,
      slug: portfolioProjects.slug,
      title: portfolioProjects.title,
      tagline: portfolioProjects.tagline,
      industry: portfolioProjects.industry,
      publicClientLabel: portfolioProjects.publicClientLabel,
      services: portfolioProjects.services,
      technologies: portfolioProjects.technologies,
      completedOn: portfolioProjects.completedOn,
      isFeatured: portfolioProjects.isFeatured,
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

  if (rows.length === 0) return [];

  const coverIds = rows
    .map((r) => r.coverImageId)
    .filter((id): id is number => id !== null);

  const coverMap = new Map<number, PublicPortfolioImageDto>();
  if (coverIds.length > 0) {
    const imgRows = await db
      .select({
        id: portfolioImages.id,
        secureUrl: portfolioImages.secureUrl,
        width: portfolioImages.width,
        height: portfolioImages.height,
        altText: portfolioImages.altText,
        caption: portfolioImages.caption,
      })
      .from(portfolioImages)
      .where(
        and(
          inArray(portfolioImages.id, coverIds),
          eq(portfolioImages.status, "ACTIVE"),
        ),
      );

    for (const img of imgRows) {
      if (img.altText?.trim()) {
        coverMap.set(img.id, {
          secureUrl: img.secureUrl,
          width: img.width,
          height: img.height,
          altText: img.altText.trim(),
          caption: img.caption,
        });
      }
    }
  }

  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    tagline: r.tagline,
    industry: r.industry,
    publicClientLabel: r.publicClientLabel,
    services: parsePublicTags(r.services),
    technologies: parsePublicTags(r.technologies),
    completedOn: r.completedOn,
    isFeatured: r.isFeatured,
    coverImage: r.coverImageId ? (coverMap.get(r.coverImageId) ?? null) : null,
  }));
}

/**
 * Fetches a single PUBLISHED + client-approved portfolio entry for `/work/[slug]`.
 * Returns null for Draft, Archived, unapproved, or nonexistent slugs.
 */
export async function getPublicPortfolioBySlug(
  slug: string,
): Promise<PublicPortfolioDetailDto | null> {
  if (!isDatabaseConfigured() || !SLUG_PATTERN.test(slug)) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      id: portfolioProjects.id,
      slug: portfolioProjects.slug,
      title: portfolioProjects.title,
      tagline: portfolioProjects.tagline,
      summary: portfolioProjects.summary,
      industry: portfolioProjects.industry,
      publicClientLabel: portfolioProjects.publicClientLabel,
      services: portfolioProjects.services,
      technologies: portfolioProjects.technologies,
      projectUrl: portfolioProjects.projectUrl,
      completedOn: portfolioProjects.completedOn,
      isFeatured: portfolioProjects.isFeatured,
      coverImageId: portfolioProjects.coverImageId,
    })
    .from(portfolioProjects)
    .where(
      and(
        eq(portfolioProjects.slug, slug),
        eq(portfolioProjects.status, "PUBLISHED"),
        eq(portfolioProjects.clientApprovalConfirmed, true),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const imgRows = await db
    .select({
      id: portfolioImages.id,
      secureUrl: portfolioImages.secureUrl,
      width: portfolioImages.width,
      height: portfolioImages.height,
      altText: portfolioImages.altText,
      caption: portfolioImages.caption,
    })
    .from(portfolioImages)
    .where(
      and(
        eq(portfolioImages.portfolioProjectId, row.id),
        eq(portfolioImages.status, "ACTIVE"),
      ),
    )
    .orderBy(asc(portfolioImages.sortOrder), asc(portfolioImages.id));

  let coverImage: PublicPortfolioImageDto | null = null;
  const galleryImages: PublicPortfolioImageDto[] = [];

  for (const img of imgRows) {
    const dto: PublicPortfolioImageDto = {
      secureUrl: img.secureUrl,
      width: img.width,
      height: img.height,
      altText: img.altText?.trim() || row.title,
      caption: img.caption,
    };
    if (row.coverImageId === img.id) {
      coverImage = dto;
    } else {
      galleryImages.push(dto);
    }
  }

  return {
    slug: row.slug,
    title: row.title,
    tagline: row.tagline,
    summary: row.summary,
    industry: row.industry,
    publicClientLabel: row.publicClientLabel,
    services: parsePublicTags(row.services),
    technologies: parsePublicTags(row.technologies),
    projectUrl: safePublicUrl(row.projectUrl),
    completedOn: row.completedOn,
    isFeatured: row.isFeatured,
    coverImage,
    galleryImages,
  };
}

/**
 * Resolves an unrevoked, unexpired share link `/s/[token]` by SHA-256 token hash.
 * Filters items at render time to PUBLISHED + client-approved entries only.
 * Returns null if token is malformed, missing, revoked, expired, or has 0 live items.
 */
export async function getPublicShareByToken(
  rawToken: string,
): Promise<PublicSharePageDto | null> {
  if (!isDatabaseConfigured() || !isWellFormedShareToken(rawToken)) {
    return null;
  }

  const tokenHash = hashShareToken(rawToken);
  const db = getDb();
  const now = new Date();

  const [share] = await db
    .select({
      id: portfolioShares.id,
    })
    .from(portfolioShares)
    .where(
      and(
        eq(portfolioShares.tokenHash, tokenHash),
        isNull(portfolioShares.revokedAt),
        or(
          isNull(portfolioShares.expiresAt),
          gt(portfolioShares.expiresAt, now),
        ),
      ),
    )
    .limit(1);

  if (!share) return null;

  const itemRows = await db
    .select({
      id: portfolioProjects.id,
      slug: portfolioProjects.slug,
      title: portfolioProjects.title,
      tagline: portfolioProjects.tagline,
      summary: portfolioProjects.summary,
      industry: portfolioProjects.industry,
      publicClientLabel: portfolioProjects.publicClientLabel,
      services: portfolioProjects.services,
      technologies: portfolioProjects.technologies,
      projectUrl: portfolioProjects.projectUrl,
      completedOn: portfolioProjects.completedOn,
      isFeatured: portfolioProjects.isFeatured,
      coverImageId: portfolioProjects.coverImageId,
    })
    .from(portfolioShareItems)
    .innerJoin(
      portfolioProjects,
      eq(portfolioShareItems.portfolioProjectId, portfolioProjects.id),
    )
    .where(
      and(
        eq(portfolioShareItems.shareId, share.id),
        eq(portfolioProjects.status, "PUBLISHED"),
        eq(portfolioProjects.clientApprovalConfirmed, true),
      ),
    )
    .orderBy(asc(portfolioShareItems.sortOrder));

  if (itemRows.length === 0) return null;

  const projectIds = itemRows.map((r) => r.id);
  const imgRows = await db
    .select({
      id: portfolioImages.id,
      portfolioProjectId: portfolioImages.portfolioProjectId,
      secureUrl: portfolioImages.secureUrl,
      width: portfolioImages.width,
      height: portfolioImages.height,
      altText: portfolioImages.altText,
      caption: portfolioImages.caption,
    })
    .from(portfolioImages)
    .where(
      and(
        inArray(portfolioImages.portfolioProjectId, projectIds),
        eq(portfolioImages.status, "ACTIVE"),
      ),
    )
    .orderBy(asc(portfolioImages.sortOrder), asc(portfolioImages.id));

  const imagesByProject = new Map<number, typeof imgRows>();
  for (const img of imgRows) {
    const list = imagesByProject.get(img.portfolioProjectId) ?? [];
    list.push(img);
    imagesByProject.set(img.portfolioProjectId, list);
  }

  const items: PublicPortfolioDetailDto[] = itemRows.map((row) => {
    const imgs = imagesByProject.get(row.id) ?? [];
    let coverImage: PublicPortfolioImageDto | null = null;
    const galleryImages: PublicPortfolioImageDto[] = [];
    for (const img of imgs) {
      const dto: PublicPortfolioImageDto = {
        secureUrl: img.secureUrl,
        width: img.width,
        height: img.height,
        altText: img.altText?.trim() || row.title,
        caption: img.caption,
      };
      if (row.coverImageId === img.id) {
        coverImage = dto;
      } else {
        galleryImages.push(dto);
      }
    }

    return {
      slug: row.slug,
      title: row.title,
      tagline: row.tagline,
      summary: row.summary,
      industry: row.industry,
      publicClientLabel: row.publicClientLabel,
      services: parsePublicTags(row.services),
      technologies: parsePublicTags(row.technologies),
      projectUrl: safePublicUrl(row.projectUrl),
      completedOn: row.completedOn,
      isFeatured: row.isFeatured,
      coverImage,
      galleryImages,
    };
  });

  return { items };
}
