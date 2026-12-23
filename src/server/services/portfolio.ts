import { and, eq, inArray, max, ne } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { portfolioImages, portfolioProjects, projects } from "@/db/schema";
import {
  createPortfolioSchema,
  getPublishBlockers,
  portfolioIdActionSchema,
  publishPortfolioSchema,
  reorderPortfolioSchema,
  slugify,
  toggleFeaturedPortfolioSchema,
  updatePortfolioSchema,
} from "@/lib/validators/portfolio";
import {
  AUDIT_ACTIONS,
  buildSafePhase7AuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

export interface PortfolioServiceTestHooks {
  failAuditForTest?: boolean;
}

function zodFieldErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

async function resolveUniqueSlug(
  desired: string,
  excludeId?: number,
): Promise<string> {
  const db = getDb();
  const base = slugify(desired) || `project-${ulid().slice(-6).toLowerCase()}`;
  const trimmedBase = base.slice(0, 110);

  let candidate = trimmedBase;
  for (let attempt = 0; attempt < 5; attempt++) {
    const rows = await db
      .select({ id: portfolioProjects.id })
      .from(portfolioProjects)
      .where(
        excludeId
          ? and(
              eq(portfolioProjects.slug, candidate),
              ne(portfolioProjects.id, excludeId),
            )
          : eq(portfolioProjects.slug, candidate),
      )
      .limit(1);
    if (rows.length === 0) return candidate;
    candidate = `${trimmedBase}-${ulid().slice(-5).toLowerCase()}`;
  }
  return `${trimmedBase}-${Date.now().toString(36)}`;
}

export async function createPortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = createPortfolioSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid portfolio entry.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  let linkedProjectId: number | null = null;
  let linkedProjectPublicId: string | null = null;

  if (data.projectPublicId) {
    const projRows = await db
      .select({
        id: projects.id,
        publicId: projects.publicId,
        isArchived: projects.isArchived,
      })
      .from(projects)
      .where(eq(projects.publicId, data.projectPublicId))
      .limit(1);

    const proj = projRows[0];
    if (!proj) {
      return { ok: false, error: "Selected project was not found." };
    }
    if (proj.isArchived) {
      return {
        ok: false,
        error: "Cannot create a portfolio entry for an archived project.",
      };
    }

    const existingLink = await db
      .select({ publicId: portfolioProjects.publicId })
      .from(portfolioProjects)
      .where(eq(portfolioProjects.projectId, proj.id))
      .limit(1);

    if (existingLink.length > 0) {
      return {
        ok: false,
        error: "This project already has a portfolio entry.",
      };
    }

    linkedProjectId = proj.id;
    linkedProjectPublicId = proj.publicId;
  }

  const slug = await resolveUniqueSlug(data.slug ?? data.title);
  const publicId = ulid();

  await db.transaction(async (tx) => {
    const maxOrderRows = await tx
      .select({ maxOrder: max(portfolioProjects.displayOrder) })
      .from(portfolioProjects);
    const nextOrder =
      maxOrderRows[0]?.maxOrder !== null &&
      maxOrderRows[0]?.maxOrder !== undefined
        ? Number(maxOrderRows[0].maxOrder) + 1
        : 0;

    await tx.insert(portfolioProjects).values({
      publicId,
      projectId: linkedProjectId,
      slug,
      title: data.title,
      tagline: data.tagline,
      summary: data.summary,
      industry: data.industry,
      publicClientLabel: data.publicClientLabel,
      services: data.services,
      technologies: data.technologies,
      projectUrl: data.projectUrl,
      completedOn: data.completedOn,
      isFeatured: data.isFeatured,
      displayOrder: nextOrder,
      status: "DRAFT",
      clientApprovalConfirmed: false,
      createdByUserId: actor.id,
      updatedByUserId: actor.id,
    });

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_CREATED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: publicId,
          projectPublicId: linkedProjectPublicId,
          slug,
          title: data.title,
          status: "DRAFT",
          isFeatured: data.isFeatured,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Portfolio draft "${data.title}" created.`,
    data: { publicId, slug },
  };
}

export async function updatePortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = updatePortfolioSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid portfolio entry.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, data.portfolioPublicId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }

  if (existing.status === "PUBLISHED") {
    return {
      ok: false,
      error:
        "Published entries must be unpublished before editing. Unpublish to Draft first, then preview and re-confirm approval before republishing.",
    };
  }

  if (existing.status === "ARCHIVED") {
    return {
      ok: false,
      error: "Archived entries must be restored to Draft before editing.",
    };
  }

  let linkedProjectPublicId: string | null = null;
  if (existing.projectId !== null) {
    const projRows = await db
      .select({
        publicId: projects.publicId,
        isArchived: projects.isArchived,
      })
      .from(projects)
      .where(eq(projects.id, existing.projectId))
      .limit(1);
    if (projRows[0]?.isArchived) {
      return {
        ok: false,
        error:
          "This portfolio entry is linked to an archived project and cannot be edited.",
      };
    }
    linkedProjectPublicId = projRows[0]?.publicId ?? null;
  }

  let nextSlug = existing.slug;
  if (data.slug && data.slug !== existing.slug) {
    if (existing.publishedAt !== null) {
      return {
        ok: false,
        error: "Slug cannot be changed after an entry has been published.",
        fieldErrors: { slug: "Slug is locked after first publish." },
      };
    }
    const conflict = await db
      .select({ id: portfolioProjects.id })
      .from(portfolioProjects)
      .where(
        and(
          eq(portfolioProjects.slug, data.slug),
          ne(portfolioProjects.id, existing.id),
        ),
      )
      .limit(1);
    if (conflict.length > 0) {
      return {
        ok: false,
        error: "Another portfolio entry already uses this slug.",
        fieldErrors: { slug: "Slug is already in use." },
      };
    }
    nextSlug = data.slug;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        slug: nextSlug,
        title: data.title,
        tagline: data.tagline,
        summary: data.summary,
        industry: data.industry,
        publicClientLabel: data.publicClientLabel,
        services: data.services,
        technologies: data.technologies,
        projectUrl: data.projectUrl,
        completedOn: data.completedOn,
        isFeatured: data.isFeatured,
        // Any edit clears prior approval so fresh preview + approval is required.
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_UPDATED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          projectPublicId: linkedProjectPublicId,
          slug: nextSlug,
          title: data.title,
          status: existing.status,
          isFeatured: data.isFeatured,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Portfolio draft "${data.title}" updated.`,
    data: { publicId: existing.publicId, slug: nextSlug },
  };
}

export async function publishPortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = publishPortfolioSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Fresh client-approval confirmation is required to publish.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, data.portfolioPublicId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }

  let coverActive = false;
  let coverHasAlt = false;
  if (existing.coverImageId !== null) {
    const imgRows = await db
      .select({
        status: portfolioImages.status,
        altText: portfolioImages.altText,
      })
      .from(portfolioImages)
      .where(
        and(
          eq(portfolioImages.id, existing.coverImageId),
          eq(portfolioImages.portfolioProjectId, existing.id),
        ),
      )
      .limit(1);
    const img = imgRows[0];
    coverActive = img?.status === "ACTIVE";
    coverHasAlt = Boolean(img?.altText?.trim());
  }

  const blockers = getPublishBlockers({
    status: existing.status,
    title: existing.title,
    summary: existing.summary,
    coverImageActive: coverActive,
    coverImageHasAlt: coverHasAlt,
    projectUrl: existing.projectUrl,
    approvalAttestedNow: data.approvalConfirmed === true,
  });

  if (blockers.length > 0) {
    return {
      ok: false,
      error: blockers[0]!,
    };
  }

  let linkedProjectPublicId: string | null = null;
  if (existing.projectId !== null) {
    const pRows = await db
      .select({ publicId: projects.publicId })
      .from(projects)
      .where(eq(projects.id, existing.projectId))
      .limit(1);
    linkedProjectPublicId = pRows[0]?.publicId ?? null;
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        status: "PUBLISHED",
        clientApprovalConfirmed: true,
        approvalConfirmedByUserId: actor.id,
        approvalConfirmedAt: now,
        publishedAt: existing.publishedAt ?? now,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_PUBLISHED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: linkedProjectPublicId,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          projectPublicId: linkedProjectPublicId,
          slug: existing.slug,
          title: existing.title,
          fromStatus: existing.status,
          toStatus: "PUBLISHED",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `"${existing.title}" is now published.`,
    data: { publicId: existing.publicId, slug: existing.slug },
  };
}

export async function unpublishPortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = portfolioIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid portfolio entry." };
  }

  const db = getDb();
  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, parsed.data.portfolioPublicId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }
  if (existing.status !== "PUBLISHED") {
    return {
      ok: false,
      error: "Only published portfolio entries can be unpublished.",
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        status: "DRAFT",
        // Reset approval so republishing requires preview + fresh confirmation.
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_UNPUBLISHED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          slug: existing.slug,
          title: existing.title,
          fromStatus: "PUBLISHED",
          toStatus: "DRAFT",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `"${existing.title}" unpublished to Draft. You can now edit it.`,
    data: { publicId: existing.publicId, slug: existing.slug },
  };
}

export async function archivePortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = portfolioIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid portfolio entry." };
  }

  const db = getDb();
  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, parsed.data.portfolioPublicId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }
  if (existing.status === "ARCHIVED") {
    return { ok: false, error: "Portfolio entry is already archived." };
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        status: "ARCHIVED",
        archivedAt: now,
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_ARCHIVED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          slug: existing.slug,
          title: existing.title,
          fromStatus: existing.status,
          toStatus: "ARCHIVED",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `"${existing.title}" archived.`,
    data: { publicId: existing.publicId, slug: existing.slug },
  };
}

export async function restorePortfolioProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  const parsed = portfolioIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid portfolio entry." };
  }

  const db = getDb();
  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, parsed.data.portfolioPublicId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }
  if (existing.status !== "ARCHIVED") {
    return { ok: false, error: "Only archived entries can be restored." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        status: "DRAFT",
        archivedAt: null,
        clientApprovalConfirmed: false,
        approvalConfirmedByUserId: null,
        approvalConfirmedAt: null,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_RESTORED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          slug: existing.slug,
          title: existing.title,
          fromStatus: "ARCHIVED",
          toStatus: "DRAFT",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `"${existing.title}" restored to Draft.`,
    data: { publicId: existing.publicId, slug: existing.slug },
  };
}

export async function toggleFeaturedPortfolioService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ publicId: string; isFeatured: boolean }>> {
  const parsed = toggleFeaturedPortfolioSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid featured toggle request." };
  }

  const db = getDb();
  const { portfolioPublicId, isFeatured } = parsed.data;

  const existingRows = await db
    .select()
    .from(portfolioProjects)
    .where(eq(portfolioProjects.publicId, portfolioPublicId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Portfolio entry not found." };
  }
  if (existing.status === "ARCHIVED") {
    return {
      ok: false,
      error: "Archived entries cannot be featured. Restore to Draft first.",
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(portfolioProjects)
      .set({
        isFeatured,
        updatedByUserId: actor.id,
      })
      .where(eq(portfolioProjects.id, existing.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_REORDERED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          portfolioPublicId: existing.publicId,
          slug: existing.slug,
          title: existing.title,
          isFeatured,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: isFeatured
      ? `"${existing.title}" marked as featured.`
      : `"${existing.title}" removed from featured.`,
    data: { publicId: existing.publicId, isFeatured },
  };
}

export async function reorderPortfolioProjectsService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  hooks?: PortfolioServiceTestHooks,
): Promise<ServiceResult<{ itemCount: number }>> {
  const parsed = reorderPortfolioSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid order list.",
    };
  }

  const db = getDb();
  const ids = parsed.data.orderedPublicIds;

  const existingRows = await db
    .select({
      id: portfolioProjects.id,
      publicId: portfolioProjects.publicId,
    })
    .from(portfolioProjects)
    .where(inArray(portfolioProjects.publicId, ids));

  const idMap = new Map(existingRows.map((r) => [r.publicId, r.id]));
  if (idMap.size !== ids.length) {
    return { ok: false, error: "One or more portfolio entries were not found." };
  }

  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      const dbId = idMap.get(ids[i]!)!;
      await tx
        .update(portfolioProjects)
        .set({ displayOrder: i, updatedByUserId: actor.id })
        .where(eq(portfolioProjects.id, dbId));
    }

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PORTFOLIO_PROJECT_REORDERED,
        entityType: "PORTFOLIO_PROJECT",
        entityId: ids[0]!,
        projectPublicId: null,
        metadata: buildSafePhase7AuditMetadata({
          itemCount: ids.length,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: "Display order updated.",
    data: { itemCount: ids.length },
  };
}
