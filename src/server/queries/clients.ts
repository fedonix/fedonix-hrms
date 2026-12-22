import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  auditLogs,
  clients,
  projectAssignments,
  projects,
  users,
  type ClientStatus,
  type ClientType,
  type ProjectStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  clientListFilterSchema,
  type ClientListFilterInput,
} from "@/lib/validators/clients";
import { requireMemberAccess } from "@/server/auth/guards";
import type { AuditLogDto } from "@/server/queries/foundation";

export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export interface ClientListItemDto {
  publicId: string;
  clientCode: string;
  clientType: ClientType;
  displayName: string;
  contactPerson: string | null;
  businessName: string | null;
  businessType: string | null;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  status: ClientStatus;
  totalProjects: number;
  activeProjects: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClientListResult {
  items: ClientListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    active: number;
    archived: number;
  };
}

export interface ClientOptionDto {
  publicId: string;
  clientCode: string;
  displayName: string;
  businessName: string | null;
  status: ClientStatus;
}

export interface ClientAssociatedProjectDto {
  publicId: string;
  projectCode: string;
  name: string;
  projectType: string | null;
  status: ProjectStatus;
  isArchived: boolean;
  startDate: string | null;
  expectedDeliveryDate: string | null;
  actualCompletionDate: string | null;
  assignees: Array<{
    userPublicId: string;
    username: string;
    displayName: string;
    assignmentRole: string | null;
    isActive: boolean;
  }>;
  updatedAt: string;
}

export interface ClientDetailDto {
  publicId: string;
  clientCode: string;
  clientType: ClientType;
  displayName: string;
  contactPerson: string | null;
  businessName: string | null;
  businessType: string | null;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  address: string | null;
  notes: string | null;
  status: ClientStatus;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { username: string; displayName: string } | null;
  updatedBy: { username: string; displayName: string } | null;
  archivedBy: { username: string; displayName: string } | null;
  projects: ClientAssociatedProjectDto[];
  recentActivity: AuditLogDto[];
}

export async function listClients(
  rawFilter: Partial<ClientListFilterInput> = {},
): Promise<ClientListResult> {
  await requireMemberAccess();

  const parsed = clientListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : clientListFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      counts: { active: 0, archived: 0 },
    };
  }

  const db = getDb();
  const conditions = [];

  if (filter.status !== "ALL") {
    conditions.push(eq(clients.status, filter.status));
  }
  if (filter.clientType !== "ALL") {
    conditions.push(eq(clients.clientType, filter.clientType));
  }
  if (filter.businessType) {
    conditions.push(eq(clients.businessType, filter.businessType));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${clients.clientCode}) LIKE ${pattern}`,
        sql`LOWER(${clients.displayName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.businessName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.contactPerson}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.businessType}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.email}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.phone}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.whatsappNumber}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [totalRows, statusCountRows, rows] = await Promise.all([
    db.select({ total: count() }).from(clients).where(whereClause),
    db
      .select({
        status: clients.status,
        total: count(),
      })
      .from(clients)
      .groupBy(clients.status),
    db
      .select({
        id: clients.id,
        publicId: clients.publicId,
        clientCode: clients.clientCode,
        clientType: clients.clientType,
        displayName: clients.displayName,
        contactPerson: clients.contactPerson,
        businessName: clients.businessName,
        businessType: clients.businessType,
        email: clients.email,
        phone: clients.phone,
        whatsappNumber: clients.whatsappNumber,
        status: clients.status,
        createdAt: clients.createdAt,
        updatedAt: clients.updatedAt,
      })
      .from(clients)
      .where(whereClause)
      .orderBy(desc(clients.updatedAt), desc(clients.id))
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  let activeCount = 0;
  let archivedCount = 0;
  for (const row of statusCountRows) {
    if (row.status === "ACTIVE") activeCount = Number(row.total);
    if (row.status === "ARCHIVED") archivedCount = Number(row.total);
  }

  // Hydrate project counts for the current page in one grouped query
  const clientIds = rows.map((r) => r.id);
  const projectCountsMap = new Map<
    number,
    { totalProjects: number; activeProjects: number }
  >();

  if (clientIds.length > 0) {
    const projectAggs = await db
      .select({
        clientId: projects.clientId,
        totalProjects: count(),
        activeProjects: sql<number>`SUM(CASE WHEN ${projects.isArchived} = false AND ${projects.status} NOT IN ('COMPLETED', 'CANCELLED') THEN 1 ELSE 0 END)`,
      })
      .from(projects)
      .where(inArray(projects.clientId, clientIds))
      .groupBy(projects.clientId);

    for (const agg of projectAggs) {
      projectCountsMap.set(agg.clientId, {
        totalProjects: Number(agg.totalProjects ?? 0),
        activeProjects: Number(agg.activeProjects ?? 0),
      });
    }
  }

  const items: ClientListItemDto[] = rows.map((r) => {
    const agg = projectCountsMap.get(r.id);
    return {
      publicId: r.publicId,
      clientCode: r.clientCode,
      clientType: r.clientType,
      displayName: r.displayName,
      contactPerson: r.contactPerson,
      businessName: r.businessName,
      businessType: r.businessType,
      email: r.email,
      phone: r.phone,
      whatsappNumber: r.whatsappNumber,
      status: r.status,
      totalProjects: agg?.totalProjects ?? 0,
      activeProjects: agg?.activeProjects ?? 0,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  });

  return {
    items,
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages,
    counts: {
      active: activeCount,
      archived: archivedCount,
    },
  };
}

export async function getClientByPublicId(
  publicId: string,
): Promise<ClientDetailDto | null> {
  await requireMemberAccess();

  if (!publicId || publicId.length !== 26 || !isDatabaseConfigured()) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(clients)
    .where(eq(clients.publicId, publicId))
    .limit(1);

  const client = rows[0];
  if (!client) return null;

  const actorIds = Array.from(
    new Set(
      [
        client.createdByUserId,
        client.updatedByUserId,
        client.archivedByUserId,
      ].filter((id): id is number => typeof id === "number"),
    ),
  );

  const [actorRows, associatedProjects, activityRows] = await Promise.all([
    actorIds.length > 0
      ? db
          .select({
            id: users.id,
            username: users.username,
            displayName: users.displayName,
          })
          .from(users)
          .where(inArray(users.id, actorIds))
      : Promise.resolve([]),
    db
      .select({
        id: projects.id,
        publicId: projects.publicId,
        projectCode: projects.projectCode,
        name: projects.name,
        projectType: projects.projectType,
        status: projects.status,
        isArchived: projects.isArchived,
        startDate: projects.startDate,
        expectedDeliveryDate: projects.expectedDeliveryDate,
        actualCompletionDate: projects.actualCompletionDate,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(eq(projects.clientId, client.id))
      .orderBy(asc(projects.isArchived), desc(projects.updatedAt)),
    db
      .select({
        publicId: auditLogs.publicId,
        actorUsername: auditLogs.actorUsername,
        actorRole: auditLogs.actorRole,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadataJson: auditLogs.metadataJson,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "CLIENT"),
          eq(auditLogs.entityId, client.publicId),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(20),
  ]);

  const actorMap = new Map(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  const projectIds = associatedProjects.map((p) => p.id);
  const assigneesByProject = new Map<
    number,
    ClientAssociatedProjectDto["assignees"]
  >();

  if (projectIds.length > 0) {
    const assignmentRows = await db
      .select({
        projectId: projectAssignments.projectId,
        assignmentRole: projectAssignments.assignmentRole,
        userPublicId: users.publicId,
        username: users.username,
        displayName: users.displayName,
        isActive: users.isActive,
      })
      .from(projectAssignments)
      .innerJoin(users, eq(projectAssignments.userId, users.id))
      .where(inArray(projectAssignments.projectId, projectIds))
      .orderBy(asc(users.displayName));

    for (const row of assignmentRows) {
      const list = assigneesByProject.get(row.projectId) ?? [];
      list.push({
        userPublicId: row.userPublicId,
        username: row.username,
        displayName: row.displayName,
        assignmentRole: row.assignmentRole,
        isActive: row.isActive,
      });
      assigneesByProject.set(row.projectId, list);
    }
  }

  return {
    publicId: client.publicId,
    clientCode: client.clientCode,
    clientType: client.clientType,
    displayName: client.displayName,
    contactPerson: client.contactPerson,
    businessName: client.businessName,
    businessType: client.businessType,
    email: client.email,
    phone: client.phone,
    whatsappNumber: client.whatsappNumber,
    address: client.address,
    notes: client.notes,
    status: client.status,
    archivedAt: client.archivedAt ? client.archivedAt.toISOString() : null,
    createdAt: client.createdAt.toISOString(),
    updatedAt: client.updatedAt.toISOString(),
    createdBy: client.createdByUserId
      ? (actorMap.get(client.createdByUserId) ?? null)
      : null,
    updatedBy: client.updatedByUserId
      ? (actorMap.get(client.updatedByUserId) ?? null)
      : null,
    archivedBy: client.archivedByUserId
      ? (actorMap.get(client.archivedByUserId) ?? null)
      : null,
    projects: associatedProjects.map((p) => ({
      publicId: p.publicId,
      projectCode: p.projectCode,
      name: p.name,
      projectType: p.projectType,
      status: p.status,
      isArchived: p.isArchived,
      startDate: p.startDate,
      expectedDeliveryDate: p.expectedDeliveryDate,
      actualCompletionDate: p.actualCompletionDate,
      assignees: assigneesByProject.get(p.id) ?? [],
      updatedAt: p.updatedAt.toISOString(),
    })),
    recentActivity: activityRows.map((a) => ({
      publicId: a.publicId,
      actorUsername: a.actorUsername,
      actorRole: a.actorRole,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      metadata: a.metadataJson,
      ipAddress: a.ipAddress,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function listClientOptions(options?: {
  activeOnly?: boolean;
}): Promise<ClientOptionDto[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const whereClause = options?.activeOnly
    ? eq(clients.status, "ACTIVE")
    : undefined;

  return db
    .select({
      publicId: clients.publicId,
      clientCode: clients.clientCode,
      displayName: clients.displayName,
      businessName: clients.businessName,
      status: clients.status,
    })
    .from(clients)
    .where(whereClause)
    .orderBy(asc(clients.displayName));
}

export async function listDistinctBusinessTypes(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ businessType: clients.businessType })
    .from(clients)
    .where(isNotNull(clients.businessType))
    .orderBy(asc(clients.businessType));

  return rows
    .map((r) => r.businessType)
    .filter((val): val is string => Boolean(val && val.trim().length > 0));
}
