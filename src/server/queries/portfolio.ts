import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  portfolioImages,
  portfolioProjects,
  projects,
  users,
  type PortfolioStatus,
  type ProjectStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  getPublishBlockers,
  portfolioListFilterSchema,
  type PortfolioListFilterInput,
} from "@/lib/validators/portfolio";
import { requireMemberAccess } from "@/server/auth/guards";
import { escapeLikePattern } from "@/server/queries/clients";

export interface PortfolioImageDto {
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
  deleteError: string | null;
  deleteAttempts: number;
  isCover: boolean;
}

export interface PortfolioLinkedProjectDto {
  publicId: string;
  projectCode: string;
  name: string;
  status: ProjectStatus;
  isArchived: boolean;
}

export interface PortfolioListItemDto {
  publicId: string;
  slug: string;
  title: string;
  tagline: string | null;
  industry: string | null;
  publicClientLabel: string | null;
  services: string[];
  technologies: string[];
  projectUrl: string | null;
  completedOn: string | null;
  isFeatured: boolean;
  displayOrder: number;
  status: PortfolioStatus;
  clientApprovalConfirmed: boolean;
  publishedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  imageCount: number;
  linkedProject: PortfolioLinkedProjectDto | null;
}

export interface PortfolioListResult {
  items: PortfolioListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    all: number;
    draft: number;
    published: number;
    archived: number;
  };
}

export interface PortfolioDetailDto {
  publicId: string;
  slug: string;
  title: string;
  tagline: string | null;
  summary: string;
  industry: string | null;
  publicClientLabel: string | null;
  services: string[];
  technologies: string[];
  projectUrl: string | null;
  completedOn: string | null;
  isFeatured: boolean;
  displayOrder: number;
  status: PortfolioStatus;
  clientApprovalConfirmed: boolean;
  approvalConfirmedBy: { username: string; displayName: string } | null;
  approvalConfirmedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { username: string; displayName: string } | null;
  updatedBy: { username: string; displayName: string } | null;
  linkedProject: PortfolioLinkedProjectDto | null;
  images: PortfolioImageDto[];
  coverImagePublicId: string | null;
  publishBlockers: string[];
}

export interface ProjectPrefillOptionDto {
  publicId: string;
  projectCode: string;
  name: string;
  projectType: string | null;
  description: string | null;
  websiteUrl: string | null;
  actualCompletionDate: string | null;
  status: ProjectStatus;
  isArchived: boolean;
}

function parseTagArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.filter((item): item is string => typeof item === "string");
  }
  return [];
}

export async function listPortfolioProjects(
  rawFilter: Partial<PortfolioListFilterInput> = {},
): Promise<PortfolioListResult> {
  await requireMemberAccess();

  const parsed = portfolioListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : portfolioListFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      counts: { all: 0, draft: 0, published: 0, archived: 0 },
    };
  }

  const db = getDb();
  const conditions = [];

  if (filter.status !== "ALL") {
    conditions.push(eq(portfolioProjects.status, filter.status));
  }
  if (filter.featured === "FEATURED") {
    conditions.push(eq(portfolioProjects.isFeatured, true));
  }
  if (filter.industry) {
    conditions.push(eq(portfolioProjects.industry, filter.industry));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${portfolioProjects.title}) LIKE ${pattern}`,
        sql`LOWER(${portfolioProjects.slug}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${portfolioProjects.tagline}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${portfolioProjects.industry}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${portfolioProjects.publicClientLabel}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [totalRows, statusCountRows, rows] = await Promise.all([
    db.select({ total: count() }).from(portfolioProjects).where(whereClause),
    db
      .select({ status: portfolioProjects.status, total: count() })
      .from(portfolioProjects)
      .groupBy(portfolioProjects.status),
    db
      .select({
        id: portfolioProjects.id,
        publicId: portfolioProjects.publicId,
        slug: portfolioProjects.slug,
        title: portfolioProjects.title,
        tagline: portfolioProjects.tagline,
        industry: portfolioProjects.industry,
        publicClientLabel: portfolioProjects.publicClientLabel,
        services: portfolioProjects.services,
        technologies: portfolioProjects.technologies,
        projectUrl: portfolioProjects.projectUrl,
        completedOn: portfolioProjects.completedOn,
        coverImageId: portfolioProjects.coverImageId,
        isFeatured: portfolioProjects.isFeatured,
        displayOrder: portfolioProjects.displayOrder,
        status: portfolioProjects.status,
        clientApprovalConfirmed: portfolioProjects.clientApprovalConfirmed,
        publishedAt: portfolioProjects.publishedAt,
        archivedAt: portfolioProjects.archivedAt,
        updatedAt: portfolioProjects.updatedAt,
        linkedProjectPublicId: projects.publicId,
        linkedProjectCode: projects.projectCode,
        linkedProjectName: projects.name,
        linkedProjectStatus: projects.status,
        linkedProjectArchived: projects.isArchived,
      })
      .from(portfolioProjects)
      .leftJoin(projects, eq(portfolioProjects.projectId, projects.id))
      .where(whereClause)
      .orderBy(
        desc(portfolioProjects.isFeatured),
        asc(portfolioProjects.displayOrder),
        desc(portfolioProjects.updatedAt),
      )
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const counts = { all: 0, draft: 0, published: 0, archived: 0 };
  for (const r of statusCountRows) {
    const n = Number(r.total);
    counts.all += n;
    if (r.status === "DRAFT") counts.draft = n;
    if (r.status === "PUBLISHED") counts.published = n;
    if (r.status === "ARCHIVED") counts.archived = n;
  }

  const ids = rows.map((r) => r.id);
  const imageCounts = new Map<number, number>();
  const coverMap = new Map<number, { url: string; alt: string | null }>();

  if (ids.length > 0) {
    const activeImages = await db
      .select({
        id: portfolioImages.id,
        portfolioProjectId: portfolioImages.portfolioProjectId,
        secureUrl: portfolioImages.secureUrl,
        altText: portfolioImages.altText,
      })
      .from(portfolioImages)
      .where(
        and(
          inArray(portfolioImages.portfolioProjectId, ids),
          eq(portfolioImages.status, "ACTIVE"),
        ),
      );

    for (const img of activeImages) {
      imageCounts.set(
        img.portfolioProjectId,
        (imageCounts.get(img.portfolioProjectId) ?? 0) + 1,
      );
      coverMap.set(img.id, { url: img.secureUrl, alt: img.altText });
    }
  }

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  const items: PortfolioListItemDto[] = rows.map((r) => {
    const cover = r.coverImageId ? coverMap.get(r.coverImageId) : undefined;
    return {
      publicId: r.publicId,
      slug: r.slug,
      title: r.title,
      tagline: r.tagline,
      industry: r.industry,
      publicClientLabel: r.publicClientLabel,
      services: parseTagArray(r.services),
      technologies: parseTagArray(r.technologies),
      projectUrl: r.projectUrl,
      completedOn: r.completedOn,
      isFeatured: r.isFeatured,
      displayOrder: r.displayOrder,
      status: r.status,
      clientApprovalConfirmed: r.clientApprovalConfirmed,
      publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
      archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
      updatedAt: r.updatedAt.toISOString(),
      coverImageUrl: cover?.url ?? null,
      coverImageAlt: cover?.alt ?? null,
      imageCount: imageCounts.get(r.id) ?? 0,
      linkedProject:
        r.linkedProjectPublicId &&
        r.linkedProjectCode &&
        r.linkedProjectName &&
        r.linkedProjectStatus !== null &&
        r.linkedProjectArchived !== null
          ? {
              publicId: r.linkedProjectPublicId,
              projectCode: r.linkedProjectCode,
              name: r.linkedProjectName,
              status: r.linkedProjectStatus,
              isArchived: r.linkedProjectArchived,
            }
          : null,
    };
  });

  return {
    items,
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages,
    counts,
  };
}

export async function listDistinctPortfolioIndustries(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ industry: portfolioProjects.industry })
    .from(portfolioProjects)
    .where(isNotNull(portfolioProjects.industry))
    .orderBy(asc(portfolioProjects.industry));

  return rows
    .map((r) => r.industry?.trim() ?? "")
    .filter((v) => v.length > 0);
}

async function buildPortfolioDetailDto(
  row: typeof portfolioProjects.$inferSelect,
): Promise<PortfolioDetailDto> {
  const db = getDb();

  const userIds = [
    row.createdByUserId,
    row.updatedByUserId,
    row.approvalConfirmedByUserId,
  ].filter((id): id is number => id !== null);

  const [userRows, linkedProjectRows, imageRows] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
          })
          .from(users)
          .where(inArray(users.id, Array.from(new Set(userIds))))
      : Promise.resolve([]),
    row.projectId !== null
      ? db
          .select({
            publicId: projects.publicId,
            projectCode: projects.projectCode,
            name: projects.name,
            status: projects.status,
            isArchived: projects.isArchived,
          })
          .from(projects)
          .where(eq(projects.id, row.projectId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        id: portfolioImages.id,
        publicId: portfolioImages.publicId,
        secureUrl: portfolioImages.secureUrl,
        width: portfolioImages.width,
        height: portfolioImages.height,
        fileFormat: portfolioImages.fileFormat,
        fileSizeBytes: portfolioImages.fileSizeBytes,
        altText: portfolioImages.altText,
        caption: portfolioImages.caption,
        sortOrder: portfolioImages.sortOrder,
        status: portfolioImages.status,
        deleteError: portfolioImages.deleteError,
        deleteAttempts: portfolioImages.deleteAttempts,
      })
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.portfolioProjectId, row.id),
          inArray(portfolioImages.status, ["ACTIVE", "DELETING", "DELETE_FAILED"]),
        ),
      )
      .orderBy(asc(portfolioImages.sortOrder), asc(portfolioImages.id)),
  ]);

  const userMap = new Map(
    userRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  const coverRow = row.coverImageId
    ? imageRows.find((img) => img.id === row.coverImageId && img.status === "ACTIVE")
    : undefined;

  const blockers = getPublishBlockers({
    status: row.status,
    title: row.title,
    summary: row.summary,
    coverImageActive: Boolean(coverRow),
    coverImageHasAlt: Boolean(coverRow?.altText?.trim()),
    projectUrl: row.projectUrl,
    approvalAttestedNow: true,
  });

  return {
    publicId: row.publicId,
    slug: row.slug,
    title: row.title,
    tagline: row.tagline,
    summary: row.summary,
    industry: row.industry,
    publicClientLabel: row.publicClientLabel,
    services: parseTagArray(row.services),
    technologies: parseTagArray(row.technologies),
    projectUrl: row.projectUrl,
    completedOn: row.completedOn,
    isFeatured: row.isFeatured,
    displayOrder: row.displayOrder,
    status: row.status,
    clientApprovalConfirmed: row.clientApprovalConfirmed,
    approvalConfirmedBy: row.approvalConfirmedByUserId
      ? (userMap.get(row.approvalConfirmedByUserId) ?? null)
      : null,
    approvalConfirmedAt: row.approvalConfirmedAt
      ? row.approvalConfirmedAt.toISOString()
      : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdByUserId
      ? (userMap.get(row.createdByUserId) ?? null)
      : null,
    updatedBy: row.updatedByUserId
      ? (userMap.get(row.updatedByUserId) ?? null)
      : null,
    linkedProject: linkedProjectRows[0] ?? null,
    images: imageRows.map((img) => ({
      publicId: img.publicId,
      secureUrl: img.secureUrl,
      width: img.width,
      height: img.height,
      fileFormat: img.fileFormat,
      fileSizeBytes: img.fileSizeBytes,
      altText: img.altText,
      caption: img.caption,
      sortOrder: img.sortOrder,
      status: img.status,
      deleteError: img.deleteError,
      deleteAttempts: img.deleteAttempts,
      isCover: row.coverImageId === img.id && img.status === "ACTIVE",
    })),
    coverImagePublicId: coverRow?.publicId ?? null,
    publishBlockers: blockers,
  };
}

export async function getPortfolioProjectByPublicId(
  publicId: string,
): Promise<PortfolioDetailDto | null> {
  await requireMemberAccess();
  if (!isDatabaseConfigured() || !publicId) return null;

  const db = getDb();
  const rows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, publicId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return buildPortfolioDetailDto(row);
}

export async function getPortfolioForProject(
  projectPublicId: string,
): Promise<{
  entry: PortfolioDetailDto | null;
  prefill: ProjectPrefillOptionDto | null;
}> {
  await requireMemberAccess();
  if (!isDatabaseConfigured() || !projectPublicId) {
    return { entry: null, prefill: null };
  }

  const db = getDb();
  const projRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      projectType: projects.projectType,
      description: projects.description,
      websiteUrl: projects.websiteUrl,
      actualCompletionDate: projects.actualCompletionDate,
      status: projects.status,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .where(eq(projects.publicId, projectPublicId))
    .limit(1);

  const project = projRows[0];
  if (!project) {
    return { entry: null, prefill: null };
  }

  const existing = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.projectId, project.id))
    .limit(1);

  const entry = existing[0] ? await buildPortfolioDetailDto(existing[0]) : null;
  const prefill: ProjectPrefillOptionDto = {
    publicId: project.publicId,
    projectCode: project.projectCode,
    name: project.name,
    projectType: project.projectType,
    description: project.description,
    websiteUrl: project.websiteUrl,
    actualCompletionDate: project.actualCompletionDate,
    status: project.status,
    isArchived: project.isArchived,
  };

  return { entry, prefill };
}

/**
 * Lists non-archived projects that do not yet have a portfolio entry,
 * returning only public-safe prefill fields (never client contacts, finance,
 * or internalNotes).
 */
export async function listProjectsAvailableForPortfolio(): Promise<
  ProjectPrefillOptionDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .select({
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      projectType: projects.projectType,
      description: projects.description,
      websiteUrl: projects.websiteUrl,
      actualCompletionDate: projects.actualCompletionDate,
      status: projects.status,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .leftJoin(portfolioProjects, eq(portfolioProjects.projectId, projects.id))
    .where(
      and(
        eq(projects.isArchived, false),
        isNull(portfolioProjects.id),
      ),
    )
    .orderBy(desc(projects.updatedAt))
    .limit(100);

  return rows;
}

export async function getPhase7DashboardCounts(): Promise<{
  publishedPortfolio: number;
  draftPortfolio: number;
  completedHandovers: number;
  activeHandovers: number;
}> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) {
    return {
      publishedPortfolio: 0,
      draftPortfolio: 0,
      completedHandovers: 0,
      activeHandovers: 0,
    };
  }
  const db = getDb();
  const { projectHandovers } = await import("@/db/schema");

  const [pfRows, hoRows] = await Promise.all([
    db
      .select({ status: portfolioProjects.status, total: count() })
      .from(portfolioProjects)
      .groupBy(portfolioProjects.status),
    db
      .select({ status: projectHandovers.status, total: count() })
      .from(projectHandovers)
      .groupBy(projectHandovers.status),
  ]);

  let publishedPortfolio = 0;
  let draftPortfolio = 0;
  for (const r of pfRows) {
    if (r.status === "PUBLISHED") publishedPortfolio = Number(r.total);
    if (r.status === "DRAFT") draftPortfolio = Number(r.total);
  }

  let completedHandovers = 0;
  let activeHandovers = 0;
  for (const r of hoRows) {
    if (r.status === "COMPLETED") completedHandovers = Number(r.total);
    else activeHandovers += Number(r.total);
  }

  return {
    publishedPortfolio,
    draftPortfolio,
    completedHandovers,
    activeHandovers,
  };
}
