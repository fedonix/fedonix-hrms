import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  notInArray,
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
  type UserRole,
} from "@/db/schema";
import { addCalendarDays, getCurrentBusinessDate } from "@/lib/dates";
import { isDatabaseConfigured } from "@/lib/env";
import {
  projectListFilterSchema,
  type ProjectListFilterInput,
} from "@/lib/validators/projects";
import { requireMemberAccess } from "@/server/auth/guards";
import { escapeLikePattern } from "@/server/queries/clients";
import type { AuditLogDto } from "@/server/queries/foundation";

export interface AssignedTeamMemberDto {
  userPublicId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  assignmentRole: string | null;
  assignedAt: string;
}

export interface AssignableUserDto {
  publicId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}

export interface ProjectListItemDto {
  publicId: string;
  projectCode: string;
  name: string;
  projectType: string | null;
  status: ProjectStatus;
  isArchived: boolean;
  startDate: string | null;
  expectedDeliveryDate: string | null;
  actualCompletionDate: string | null;
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
    businessName: string | null;
    status: ClientStatus;
  };
  assignees: AssignedTeamMemberDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectListResult {
  items: ProjectListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    active: number;
    archived: number;
  };
}

export interface ProjectWorkspaceHeaderDto {
  publicId: string;
  projectCode: string;
  name: string;
  projectType: string | null;
  status: ProjectStatus;
  contractAmountPaise: number;
  isArchived: boolean;
  archivedAt: string | null;
  websiteUrl: string | null;
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
    status: ClientStatus;
  };
}

export interface ProjectDetailDto {
  publicId: string;
  projectCode: string;
  name: string;
  projectType: string | null;
  description: string | null;
  websiteUrl: string | null;
  status: ProjectStatus;
  contractAmountPaise: number;
  startDate: string | null;
  expectedDeliveryDate: string | null;
  actualCompletionDate: string | null;
  internalNotes: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { username: string; displayName: string } | null;
  updatedBy: { username: string; displayName: string } | null;
  archivedBy: { username: string; displayName: string } | null;
  client: {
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
    status: ClientStatus;
  };
  assignees: AssignedTeamMemberDto[];
  activity: AuditLogDto[];
}

export interface Phase2DashboardMetrics {
  activeClients: number;
  archivedClients: number;
  activeProjects: number;
  dueSoonProjects: number;
  overdueActiveProjects: number;
  completedProjects: number;
  archivedProjects: number;
  businessDate: string;
}

export async function listProjects(
  rawFilter: Partial<ProjectListFilterInput> = {},
): Promise<ProjectListResult> {
  await requireMemberAccess();

  const parsed = projectListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : projectListFilterSchema.parse({});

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

  if (filter.archive === "ACTIVE") {
    conditions.push(eq(projects.isArchived, false));
  } else if (filter.archive === "ARCHIVED") {
    conditions.push(eq(projects.isArchived, true));
  }

  if (filter.status !== "ALL") {
    conditions.push(eq(projects.status, filter.status));
  }

  if (filter.projectType) {
    conditions.push(eq(projects.projectType, filter.projectType));
  }

  if (filter.clientPublicId) {
    conditions.push(eq(clients.publicId, filter.clientPublicId));
  }

  if (filter.assigneePublicId) {
    const assignedUserRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.publicId, filter.assigneePublicId))
      .limit(1);
    const assignedUser = assignedUserRows[0];
    if (!assignedUser) {
      return {
        items: [],
        total: 0,
        page: filter.page,
        pageSize: filter.pageSize,
        totalPages: 1,
        counts: await getProjectArchiveCounts(),
      };
    }
    const matchingProjectIds = await db
      .select({ projectId: projectAssignments.projectId })
      .from(projectAssignments)
      .where(eq(projectAssignments.userId, assignedUser.id));
    if (matchingProjectIds.length === 0) {
      return {
        items: [],
        total: 0,
        page: filter.page,
        pageSize: filter.pageSize,
        totalPages: 1,
        counts: await getProjectArchiveCounts(),
      };
    }
    conditions.push(
      inArray(
        projects.id,
        matchingProjectIds.map((r) => r.projectId),
      ),
    );
  }

  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${projects.projectCode}) LIKE ${pattern}`,
        sql`LOWER(${projects.name}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projects.projectType}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projects.description}, '')) LIKE ${pattern}`,
        sql`LOWER(${clients.displayName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${clients.businessName}, '')) LIKE ${pattern}`,
        sql`LOWER(${clients.clientCode}) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [totalRows, archiveCounts, rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(projects)
      .innerJoin(clients, eq(projects.clientId, clients.id))
      .where(whereClause),
    getProjectArchiveCounts(),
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
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
        clientPublicId: clients.publicId,
        clientCode: clients.clientCode,
        clientDisplayName: clients.displayName,
        clientBusinessName: clients.businessName,
        clientStatus: clients.status,
      })
      .from(projects)
      .innerJoin(clients, eq(projects.clientId, clients.id))
      .where(whereClause)
      .orderBy(desc(projects.updatedAt), desc(projects.id))
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  const projectIds = rows.map((r) => r.id);
  const assigneesMap = new Map<number, AssignedTeamMemberDto[]>();

  if (projectIds.length > 0) {
    const assignmentRows = await db
      .select({
        projectId: projectAssignments.projectId,
        assignmentRole: projectAssignments.assignmentRole,
        assignedAt: projectAssignments.assignedAt,
        userPublicId: users.publicId,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
      })
      .from(projectAssignments)
      .innerJoin(users, eq(projectAssignments.userId, users.id))
      .where(inArray(projectAssignments.projectId, projectIds))
      .orderBy(asc(users.displayName));

    for (const row of assignmentRows) {
      const list = assigneesMap.get(row.projectId) ?? [];
      list.push({
        userPublicId: row.userPublicId,
        username: row.username,
        displayName: row.displayName,
        role: row.role,
        isActive: row.isActive,
        assignmentRole: row.assignmentRole,
        assignedAt: row.assignedAt.toISOString(),
      });
      assigneesMap.set(row.projectId, list);
    }
  }

  return {
    items: rows.map((r) => ({
      publicId: r.publicId,
      projectCode: r.projectCode,
      name: r.name,
      projectType: r.projectType,
      status: r.status,
      isArchived: r.isArchived,
      startDate: r.startDate,
      expectedDeliveryDate: r.expectedDeliveryDate,
      actualCompletionDate: r.actualCompletionDate,
      client: {
        publicId: r.clientPublicId,
        clientCode: r.clientCode,
        displayName: r.clientDisplayName,
        businessName: r.clientBusinessName,
        status: r.clientStatus,
      },
      assignees: assigneesMap.get(r.id) ?? [],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages,
    counts: archiveCounts,
  };
}

async function getProjectArchiveCounts(): Promise<{
  active: number;
  archived: number;
}> {
  const db = getDb();
  const grouped = await db
    .select({
      isArchived: projects.isArchived,
      total: count(),
    })
    .from(projects)
    .groupBy(projects.isArchived);

  let active = 0;
  let archived = 0;
  for (const row of grouped) {
    if (row.isArchived) archived = Number(row.total);
    else active = Number(row.total);
  }
  return { active, archived };
}

export async function getProjectHeaderByPublicId(
  publicId: string,
): Promise<ProjectWorkspaceHeaderDto | null> {
  await requireMemberAccess();

  if (!publicId || publicId.length !== 26 || !isDatabaseConfigured()) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      projectType: projects.projectType,
      status: projects.status,
      contractAmountPaise: projects.contractAmountPaise,
      isArchived: projects.isArchived,
      archivedAt: projects.archivedAt,
      websiteUrl: projects.websiteUrl,
      clientPublicId: clients.publicId,
      clientCode: clients.clientCode,
      clientDisplayName: clients.displayName,
      clientStatus: clients.status,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, publicId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    publicId: row.publicId,
    projectCode: row.projectCode,
    name: row.name,
    projectType: row.projectType,
    status: row.status,
    contractAmountPaise: Number(row.contractAmountPaise),
    isArchived: row.isArchived,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    websiteUrl: row.websiteUrl,
    client: {
      publicId: row.clientPublicId,
      clientCode: row.clientCode,
      displayName: row.clientDisplayName,
      status: row.clientStatus,
    },
  };
}

export async function getProjectDetailByPublicId(
  publicId: string,
): Promise<ProjectDetailDto | null> {
  await requireMemberAccess();

  if (!publicId || publicId.length !== 26 || !isDatabaseConfigured()) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      project: projects,
      client: clients,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, publicId))
    .limit(1);

  const record = rows[0];
  if (!record) return null;

  const { project, client } = record;
  const actorIds = Array.from(
    new Set(
      [
        project.createdByUserId,
        project.updatedByUserId,
        project.archivedByUserId,
      ].filter((id): id is number => typeof id === "number"),
    ),
  );

  const [actorRows, assignmentRows, activityRows] = await Promise.all([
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
        assignmentRole: projectAssignments.assignmentRole,
        assignedAt: projectAssignments.assignedAt,
        userPublicId: users.publicId,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
      })
      .from(projectAssignments)
      .innerJoin(users, eq(projectAssignments.userId, users.id))
      .where(eq(projectAssignments.projectId, project.id))
      .orderBy(desc(users.isActive), asc(users.displayName)),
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
      .where(eq(auditLogs.projectPublicId, project.publicId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50),
  ]);

  const actorMap = new Map(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  return {
    publicId: project.publicId,
    projectCode: project.projectCode,
    name: project.name,
    projectType: project.projectType,
    description: project.description,
    websiteUrl: project.websiteUrl,
    status: project.status,
    contractAmountPaise: Number(project.contractAmountPaise),
    startDate: project.startDate,
    expectedDeliveryDate: project.expectedDeliveryDate,
    actualCompletionDate: project.actualCompletionDate,
    internalNotes: project.internalNotes,
    isArchived: project.isArchived,
    archivedAt: project.archivedAt ? project.archivedAt.toISOString() : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    createdBy: project.createdByUserId
      ? (actorMap.get(project.createdByUserId) ?? null)
      : null,
    updatedBy: project.updatedByUserId
      ? (actorMap.get(project.updatedByUserId) ?? null)
      : null,
    archivedBy: project.archivedByUserId
      ? (actorMap.get(project.archivedByUserId) ?? null)
      : null,
    client: {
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
      status: client.status,
    },
    assignees: assignmentRows.map((row) => ({
      userPublicId: row.userPublicId,
      username: row.username,
      displayName: row.displayName,
      role: row.role,
      isActive: row.isActive,
      assignmentRole: row.assignmentRole,
      assignedAt: row.assignedAt.toISOString(),
    })),
    activity: activityRows.map((a) => ({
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

export async function listAssignableUsers(options?: {
  activeOnly?: boolean;
}): Promise<AssignableUserDto[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const whereClause = options?.activeOnly ? eq(users.isActive, true) : undefined;

  return db
    .select({
      publicId: users.publicId,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(whereClause)
    .orderBy(desc(users.isActive), asc(users.displayName));
}

export async function listDistinctProjectTypes(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ projectType: projects.projectType })
    .from(projects)
    .where(isNotNull(projects.projectType))
    .orderBy(asc(projects.projectType));

  return rows
    .map((r) => r.projectType)
    .filter((val): val is string => Boolean(val && val.trim().length > 0));
}

export async function getPhase2DashboardMetrics(): Promise<Phase2DashboardMetrics> {
  await requireMemberAccess();
  const today = getCurrentBusinessDate();

  if (!isDatabaseConfigured()) {
    return {
      activeClients: 0,
      archivedClients: 0,
      activeProjects: 0,
      dueSoonProjects: 0,
      overdueActiveProjects: 0,
      completedProjects: 0,
      archivedProjects: 0,
      businessDate: today,
    };
  }

  const db = getDb();
  const dueSoonEnd = addCalendarDays(today, 7);
  const nonTerminalFilter = and(
    eq(projects.isArchived, false),
    notInArray(projects.status, ["COMPLETED", "CANCELLED"]),
  );

  const [
    clientStatusCounts,
    activeProjectRows,
    dueSoonRows,
    overdueRows,
    completedRows,
    archivedProjectRows,
  ] = await Promise.all([
    db
      .select({ status: clients.status, total: count() })
      .from(clients)
      .groupBy(clients.status),
    db.select({ total: count() }).from(projects).where(nonTerminalFilter),
    db
      .select({ total: count() })
      .from(projects)
      .where(
        and(
          nonTerminalFilter,
          isNotNull(projects.expectedDeliveryDate),
          gte(projects.expectedDeliveryDate, today),
          lte(projects.expectedDeliveryDate, dueSoonEnd),
        ),
      ),
    db
      .select({ total: count() })
      .from(projects)
      .where(
        and(
          nonTerminalFilter,
          isNotNull(projects.expectedDeliveryDate),
          lt(projects.expectedDeliveryDate, today),
        ),
      ),
    db
      .select({ total: count() })
      .from(projects)
      .where(eq(projects.status, "COMPLETED")),
    db
      .select({ total: count() })
      .from(projects)
      .where(eq(projects.isArchived, true)),
  ]);

  let activeClients = 0;
  let archivedClients = 0;
  for (const row of clientStatusCounts) {
    if (row.status === "ACTIVE") activeClients = Number(row.total);
    if (row.status === "ARCHIVED") archivedClients = Number(row.total);
  }

  return {
    activeClients,
    archivedClients,
    activeProjects: Number(activeProjectRows[0]?.total ?? 0),
    dueSoonProjects: Number(dueSoonRows[0]?.total ?? 0),
    overdueActiveProjects: Number(overdueRows[0]?.total ?? 0),
    completedProjects: Number(completedRows[0]?.total ?? 0),
    archivedProjects: Number(archivedProjectRows[0]?.total ?? 0),
    businessDate: today,
  };
}
