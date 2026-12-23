import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  auditLogs,
  clients,
  credentials,
  handoverItems,
  projectHandovers,
  projects,
  users,
  type CredentialStatus,
  type HandoverItemType,
  type HandoverStatus,
  type HandoverTrainingStatus,
  type ProjectStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  handoverListFilterSchema,
  type HandoverListFilterInput,
} from "@/lib/validators/handovers";
import { requireMemberAccess } from "@/server/auth/guards";
import { escapeLikePattern } from "@/server/queries/clients";

/** Safe credential metadata only — never queries or returns `credential_fields`. */
export interface HandoverCredentialRefDto {
  publicId: string;
  credentialCode: string;
  name: string;
  platform: string;
  category: string | null;
  loginUrl: string | null;
  status: CredentialStatus;
}

export interface HandoverItemDto {
  publicId: string;
  itemType: HandoverItemType;
  title: string;
  description: string | null;
  linkUrl: string | null;
  credentialRef: HandoverCredentialRefDto | null;
  assignedUser: {
    publicId: string;
    username: string;
    displayName: string;
  } | null;
  dueDate: string | null;
  isRequired: boolean;
  isDone: boolean;
  doneAt: string | null;
  doneBy: { username: string; displayName: string } | null;
  deliveredToClient: boolean;
  deliveredOn: string | null;
  sortOrder: number;
}

export interface HandoverListItemDto {
  publicId: string;
  status: HandoverStatus;
  trainingStatus: HandoverTrainingStatus;
  domainName: string | null;
  hostingProvider: string | null;
  completedAt: string | null;
  updatedAt: string;
  totalItems: number;
  doneItems: number;
  openRequiredItems: number;
  project: {
    publicId: string;
    projectCode: string;
    name: string;
    status: ProjectStatus;
    isArchived: boolean;
  };
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
  };
}

export interface HandoverListResult {
  items: HandoverListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    all: number;
    notStarted: number;
    inProgress: number;
    ready: number;
    completed: number;
  };
}

export interface HandoverHistoryEntryDto {
  publicId: string;
  action: string;
  actorUsername: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

export interface HandoverDetailDto {
  publicId: string;
  status: HandoverStatus;
  hostingProvider: string | null;
  hostingNotes: string | null;
  domainName: string | null;
  domainRegistrar: string | null;
  domainExpiresOn: string | null;
  dnsNotes: string | null;
  trainingStatus: HandoverTrainingStatus;
  trainingDate: string | null;
  trainerName: string | null;
  trainingNotes: string | null;
  handoverNotes: string | null;
  clientAcceptanceNote: string | null;
  clientAcceptedOn: string | null;
  completedAt: string | null;
  completedBy: { username: string; displayName: string } | null;
  reopenedCount: number;
  createdAt: string;
  updatedAt: string;
  items: HandoverItemDto[];
  history: HandoverHistoryEntryDto[];
}

export interface HandoverWorkspaceData {
  project: {
    publicId: string;
    projectCode: string;
    name: string;
    projectType: string | null;
    websiteUrl: string | null;
    status: ProjectStatus;
    isArchived: boolean;
    client: {
      publicId: string;
      clientCode: string;
      displayName: string;
    };
  };
  handover: HandoverDetailDto | null;
  availableCredentials: HandoverCredentialRefDto[];
  assignableUsers: Array<{
    publicId: string;
    username: string;
    displayName: string;
  }>;
}

/**
 * Secret-free, internal-note-free DTO for browser print summary.
 * Excludes `handoverNotes`, client contact details, financial data, and any
 * credential field values.
 */
export interface HandoverPrintSummaryDto {
  projectCode: string;
  projectName: string;
  websiteUrl: string | null;
  clientDisplayName: string;
  status: HandoverStatus;
  completedAt: string | null;
  completedByName: string | null;
  clientAcceptanceNote: string | null;
  clientAcceptedOn: string | null;
  hostingProvider: string | null;
  hostingNotes: string | null;
  domainName: string | null;
  domainRegistrar: string | null;
  domainExpiresOn: string | null;
  dnsNotes: string | null;
  trainingStatus: HandoverTrainingStatus;
  trainingDate: string | null;
  trainerName: string | null;
  trainingNotes: string | null;
  checklist: Array<{ title: string; isDone: boolean; isRequired: boolean }>;
  deliverables: Array<{
    title: string;
    description: string | null;
    linkUrl: string | null;
    deliveredToClient: boolean;
    deliveredOn: string | null;
  }>;
  credentialReferences: Array<{
    title: string;
    credentialCode: string;
    name: string;
    platform: string;
    category: string | null;
    loginUrl: string | null;
    status: CredentialStatus;
    deliveredToClient: boolean;
  }>;
  pendingTasks: Array<{
    title: string;
    dueDate: string | null;
    isDone: boolean;
  }>;
}

export async function listHandovers(
  rawFilter: Partial<HandoverListFilterInput> = {},
): Promise<HandoverListResult> {
  await requireMemberAccess();

  const parsed = handoverListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : handoverListFilterSchema.parse({});

  if (!isDatabaseConfigured()) {
    return {
      items: [],
      total: 0,
      page: filter.page,
      pageSize: filter.pageSize,
      totalPages: 1,
      counts: {
        all: 0,
        notStarted: 0,
        inProgress: 0,
        ready: 0,
        completed: 0,
      },
    };
  }

  const db = getDb();
  const conditions = [];
  if (filter.status !== "ALL") {
    conditions.push(eq(projectHandovers.status, filter.status));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${projects.projectCode}) LIKE ${pattern}`,
        sql`LOWER(${projects.name}) LIKE ${pattern}`,
        sql`LOWER(${clients.displayName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projectHandovers.domainName}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projectHandovers.hostingProvider}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [totalRows, statusRows, rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(projectHandovers)
      .innerJoin(projects, eq(projectHandovers.projectId, projects.id))
      .innerJoin(clients, eq(projects.clientId, clients.id))
      .where(whereClause),
    db
      .select({ status: projectHandovers.status, total: count() })
      .from(projectHandovers)
      .groupBy(projectHandovers.status),
    db
      .select({
        id: projectHandovers.id,
        publicId: projectHandovers.publicId,
        status: projectHandovers.status,
        trainingStatus: projectHandovers.trainingStatus,
        domainName: projectHandovers.domainName,
        hostingProvider: projectHandovers.hostingProvider,
        completedAt: projectHandovers.completedAt,
        updatedAt: projectHandovers.updatedAt,
        projectPublicId: projects.publicId,
        projectCode: projects.projectCode,
        projectName: projects.name,
        projectStatus: projects.status,
        projectArchived: projects.isArchived,
        clientPublicId: clients.publicId,
        clientCode: clients.clientCode,
        clientName: clients.displayName,
      })
      .from(projectHandovers)
      .innerJoin(projects, eq(projectHandovers.projectId, projects.id))
      .innerJoin(clients, eq(projects.clientId, clients.id))
      .where(whereClause)
      .orderBy(desc(projectHandovers.updatedAt))
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const counts = {
    all: 0,
    notStarted: 0,
    inProgress: 0,
    ready: 0,
    completed: 0,
  };
  for (const r of statusRows) {
    const n = Number(r.total);
    counts.all += n;
    if (r.status === "NOT_STARTED") counts.notStarted = n;
    if (r.status === "IN_PROGRESS") counts.inProgress = n;
    if (r.status === "READY_FOR_HANDOVER") counts.ready = n;
    if (r.status === "COMPLETED") counts.completed = n;
  }

  const handoverIds = rows.map((r) => r.id);
  const itemStats = new Map<
    number,
    { total: number; done: number; openReq: number }
  >();
  if (handoverIds.length > 0) {
    const itemRows = await db
      .select({
        handoverId: handoverItems.handoverId,
        isDone: handoverItems.isDone,
        isRequired: handoverItems.isRequired,
      })
      .from(handoverItems)
      .where(inArray(handoverItems.handoverId, handoverIds));

    for (const item of itemRows) {
      const s = itemStats.get(item.handoverId) ?? {
        total: 0,
        done: 0,
        openReq: 0,
      };
      s.total += 1;
      if (item.isDone) s.done += 1;
      else if (item.isRequired) s.openReq += 1;
      itemStats.set(item.handoverId, s);
    }
  }

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));

  return {
    items: rows.map((r) => {
      const st = itemStats.get(r.id) ?? { total: 0, done: 0, openReq: 0 };
      return {
        publicId: r.publicId,
        status: r.status,
        trainingStatus: r.trainingStatus,
        domainName: r.domainName,
        hostingProvider: r.hostingProvider,
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
        updatedAt: r.updatedAt.toISOString(),
        totalItems: st.total,
        doneItems: st.done,
        openRequiredItems: st.openReq,
        project: {
          publicId: r.projectPublicId,
          projectCode: r.projectCode,
          name: r.projectName,
          status: r.projectStatus,
          isArchived: r.projectArchived,
        },
        client: {
          publicId: r.clientPublicId,
          clientCode: r.clientCode,
          displayName: r.clientName,
        },
      };
    }),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages,
    counts,
  };
}

export async function getHandoverWorkspaceByProjectPublicId(
  projectPublicId: string,
): Promise<HandoverWorkspaceData | null> {
  await requireMemberAccess();
  if (!isDatabaseConfigured() || !projectPublicId) return null;

  const db = getDb();
  const [projRow] = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      projectType: projects.projectType,
      websiteUrl: projects.websiteUrl,
      status: projects.status,
      isArchived: projects.isArchived,
      clientId: projects.clientId,
      clientPublicId: clients.publicId,
      clientCode: clients.clientCode,
      clientDisplayName: clients.displayName,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, projectPublicId))
    .limit(1);

  if (!projRow) return null;

  const [handoverRows, availableCredentials, activeUsers] = await Promise.all([
    db
      .select()
      .from(projectHandovers)
      .where(eq(projectHandovers.projectId, projRow.id))
      .limit(1),
    db
      .select({
        publicId: credentials.publicId,
        credentialCode: credentials.credentialCode,
        name: credentials.name,
        platform: credentials.platform,
        category: credentials.category,
        loginUrl: credentials.loginUrl,
        status: credentials.status,
      })
      .from(credentials)
      .where(
        and(
          eq(credentials.status, "ACTIVE"),
          or(
            eq(credentials.projectId, projRow.id),
            and(
              eq(credentials.clientId, projRow.clientId),
              isNull(credentials.projectId),
            ),
          ),
        ),
      )
      .orderBy(asc(credentials.name)),
    db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
        displayName: users.displayName,
        isActive: users.isActive,
      })
      .from(users)
      .orderBy(asc(users.displayName)),
  ]);

  const userMap = new Map(activeUsers.map((u) => [u.id, u]));
  const assignableUsers = activeUsers
    .filter((u) => u.isActive)
    .map((u) => ({
      publicId: u.publicId,
      username: u.username,
      displayName: u.displayName,
    }));

  const h = handoverRows[0];
  let handover: HandoverDetailDto | null = null;

  if (h) {
    const [itemRows, historyRows] = await Promise.all([
      db
        .select()
        .from(handoverItems)
        .where(eq(handoverItems.handoverId, h.id))
        .orderBy(asc(handoverItems.sortOrder), asc(handoverItems.id)),
      db
        .select({
          publicId: auditLogs.publicId,
          action: auditLogs.action,
          actorUsername: auditLogs.actorUsername,
          createdAt: auditLogs.createdAt,
          metadataJson: auditLogs.metadataJson,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, "HANDOVER"),
            eq(auditLogs.entityId, h.publicId),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(40),
    ]);

    const credIds = Array.from(
      new Set(
        itemRows
          .map((i) => i.credentialId)
          .filter((id): id is number => id !== null),
      ),
    );
    const credMap = new Map<number, HandoverCredentialRefDto>();
    if (credIds.length > 0) {
      const credRows = await db
        .select({
          id: credentials.id,
          publicId: credentials.publicId,
          credentialCode: credentials.credentialCode,
          name: credentials.name,
          platform: credentials.platform,
          category: credentials.category,
          loginUrl: credentials.loginUrl,
          status: credentials.status,
        })
        .from(credentials)
        .where(inArray(credentials.id, credIds));
      for (const c of credRows) {
        credMap.set(c.id, {
          publicId: c.publicId,
          credentialCode: c.credentialCode,
          name: c.name,
          platform: c.platform,
          category: c.category,
          loginUrl: c.loginUrl,
          status: c.status,
        });
      }
    }

    handover = {
      publicId: h.publicId,
      status: h.status,
      hostingProvider: h.hostingProvider,
      hostingNotes: h.hostingNotes,
      domainName: h.domainName,
      domainRegistrar: h.domainRegistrar,
      domainExpiresOn: h.domainExpiresOn,
      dnsNotes: h.dnsNotes,
      trainingStatus: h.trainingStatus,
      trainingDate: h.trainingDate,
      trainerName: h.trainerName,
      trainingNotes: h.trainingNotes,
      handoverNotes: h.handoverNotes,
      clientAcceptanceNote: h.clientAcceptanceNote,
      clientAcceptedOn: h.clientAcceptedOn,
      completedAt: h.completedAt ? h.completedAt.toISOString() : null,
      completedBy: h.completedByUserId
        ? (() => {
            const u = userMap.get(h.completedByUserId);
            return u
              ? { username: u.username, displayName: u.displayName }
              : null;
          })()
        : null,
      reopenedCount: h.reopenedCount,
      createdAt: h.createdAt.toISOString(),
      updatedAt: h.updatedAt.toISOString(),
      items: itemRows.map((item) => {
        const assignee = item.assignedUserId
          ? userMap.get(item.assignedUserId)
          : undefined;
        const doneUser = item.doneByUserId
          ? userMap.get(item.doneByUserId)
          : undefined;
        return {
          publicId: item.publicId,
          itemType: item.itemType,
          title: item.title,
          description: item.description,
          linkUrl: item.linkUrl,
          credentialRef: item.credentialId
            ? (credMap.get(item.credentialId) ?? null)
            : null,
          assignedUser: assignee
            ? {
                publicId: assignee.publicId,
                username: assignee.username,
                displayName: assignee.displayName,
              }
            : null,
          dueDate: item.dueDate,
          isRequired: item.isRequired,
          isDone: item.isDone,
          doneAt: item.doneAt ? item.doneAt.toISOString() : null,
          doneBy: doneUser
            ? { username: doneUser.username, displayName: doneUser.displayName }
            : null,
          deliveredToClient: item.deliveredToClient,
          deliveredOn: item.deliveredOn,
          sortOrder: item.sortOrder,
        };
      }),
      history: historyRows.map((hr) => ({
        publicId: hr.publicId,
        action: hr.action,
        actorUsername: hr.actorUsername,
        createdAt: hr.createdAt.toISOString(),
        metadata:
          hr.metadataJson && typeof hr.metadataJson === "object"
            ? (hr.metadataJson as Record<string, unknown>)
            : null,
      })),
    };
  }

  return {
    project: {
      publicId: projRow.publicId,
      projectCode: projRow.projectCode,
      name: projRow.name,
      projectType: projRow.projectType,
      websiteUrl: projRow.websiteUrl,
      status: projRow.status,
      isArchived: projRow.isArchived,
      client: {
        publicId: projRow.clientPublicId,
        clientCode: projRow.clientCode,
        displayName: projRow.clientDisplayName,
      },
    },
    handover,
    availableCredentials,
    assignableUsers,
  };
}

/**
 * Builds a strictly secret-free, internal-note-free print summary DTO from
 * workspace data. Excludes `handoverNotes`, client contacts, financial data,
 * and all credential field values.
 */
export function toHandoverPrintSummary(
  workspace: HandoverWorkspaceData,
): HandoverPrintSummaryDto | null {
  if (!workspace.handover) return null;
  const h = workspace.handover;
  return {
    projectCode: workspace.project.projectCode,
    projectName: workspace.project.name,
    websiteUrl: workspace.project.websiteUrl,
    clientDisplayName: workspace.project.client.displayName,
    status: h.status,
    completedAt: h.completedAt,
    completedByName: h.completedBy?.displayName ?? null,
    clientAcceptanceNote: h.clientAcceptanceNote,
    clientAcceptedOn: h.clientAcceptedOn,
    hostingProvider: h.hostingProvider,
    hostingNotes: h.hostingNotes,
    domainName: h.domainName,
    domainRegistrar: h.domainRegistrar,
    domainExpiresOn: h.domainExpiresOn,
    dnsNotes: h.dnsNotes,
    trainingStatus: h.trainingStatus,
    trainingDate: h.trainingDate,
    trainerName: h.trainerName,
    trainingNotes: h.trainingNotes,
    checklist: h.items
      .filter((i) => i.itemType === "CHECKLIST")
      .map((i) => ({
        title: i.title,
        isDone: i.isDone,
        isRequired: i.isRequired,
      })),
    deliverables: h.items
      .filter((i) => i.itemType === "DELIVERABLE")
      .map((i) => ({
        title: i.title,
        description: i.description,
        linkUrl: i.linkUrl,
        deliveredToClient: i.deliveredToClient,
        deliveredOn: i.deliveredOn,
      })),
    credentialReferences: h.items
      .filter((i) => i.itemType === "CREDENTIAL_REFERENCE" && i.credentialRef)
      .map((i) => ({
        title: i.title,
        credentialCode: i.credentialRef!.credentialCode,
        name: i.credentialRef!.name,
        platform: i.credentialRef!.platform,
        category: i.credentialRef!.category,
        loginUrl: i.credentialRef!.loginUrl,
        status: i.credentialRef!.status,
        deliveredToClient: i.deliveredToClient,
      })),
    pendingTasks: h.items
      .filter((i) => i.itemType === "PENDING_TASK")
      .map((i) => ({
        title: i.title,
        dueDate: i.dueDate,
        isDone: i.isDone,
      })),
  };
}
