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
  credentialFields,
  credentials,
  projects,
  users,
  type ClientStatus,
  type CredentialFieldScope,
  type CredentialFieldType,
  type CredentialStatus,
} from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import {
  credentialListFilterSchema,
  STANDARD_FIELD_KEYS,
  type CredentialListFilterInput,
} from "@/lib/validators/credentials";
import { requireMemberAccess } from "@/server/auth/guards";
import { escapeLikePattern } from "@/server/queries/clients";
import type { AuditLogDto } from "@/server/queries/foundation";

export const MASKED_SECRET_DISPLAY = "••••••••••••";

export interface CredentialListItemDto {
  publicId: string;
  credentialCode: string;
  name: string;
  platform: string;
  category: string | null;
  loginUrl: string | null;
  username: string | null;
  email: string | null;
  accountId: string | null;
  status: CredentialStatus;
  handoverEligible: boolean;
  kekKeyVersion: number;
  encryptedFieldCount: number;
  customFieldCount: number;
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
    status: ClientStatus;
  };
  project: {
    publicId: string;
    projectCode: string;
    name: string;
    isArchived: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CredentialListResult {
  items: CredentialListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: {
    active: number;
    archived: number;
  };
}

/**
 * Masked DTO for every field returned to pages/components.
 * NEVER contains encryptedValue, iv, authTag, or decrypted secrets.
 */
export interface MaskedCredentialFieldDto {
  publicId: string;
  fieldScope: CredentialFieldScope;
  fieldKey: string | null;
  label: string;
  fieldType: CredentialFieldType;
  isEncrypted: boolean;
  includeInHandover: boolean;
  sortOrder: number;
  plainValue: string | null;
  maskedDisplay: string | null;
  updatedAt: string;
}

export interface CredentialDetailDto {
  publicId: string;
  credentialCode: string;
  name: string;
  platform: string;
  category: string | null;
  loginUrl: string | null;
  username: string | null;
  email: string | null;
  accountId: string | null;
  status: CredentialStatus;
  handoverEligible: boolean;
  recordVersion: number;
  kekKeyVersion: number;
  dekVersion: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { username: string; displayName: string } | null;
  updatedBy: { username: string; displayName: string } | null;
  archivedBy: { username: string; displayName: string } | null;
  client: {
    publicId: string;
    clientCode: string;
    displayName: string;
    businessName: string | null;
    status: ClientStatus;
  };
  project: {
    publicId: string;
    projectCode: string;
    name: string;
    isArchived: boolean;
  } | null;
  standardProtected: {
    password: MaskedCredentialFieldDto | null;
    recoveryEmail: MaskedCredentialFieldDto | null;
    recoveryPhone: MaskedCredentialFieldDto | null;
    notes: MaskedCredentialFieldDto | null;
  };
  customFields: MaskedCredentialFieldDto[];
  activity: AuditLogDto[];
}

export interface ProjectOptionForCredentialDto {
  publicId: string;
  projectCode: string;
  name: string;
  clientPublicId: string;
  isArchived: boolean;
}

/**
 * Projects a DB credential_fields row strictly into a safe masked DTO.
 * Never returns plaintext for encrypted rows or raw ciphertext blobs.
 */
export function toMaskedCredentialFieldDto(row: {
  publicId: string;
  fieldScope: CredentialFieldScope;
  fieldKey: string | null;
  label: string;
  fieldType: CredentialFieldType;
  isEncrypted: boolean;
  includeInHandover: boolean;
  sortOrder: number;
  plainValue: string | null;
  updatedAt: Date;
}): MaskedCredentialFieldDto {
  const isSensitive =
    row.isEncrypted ||
    row.fieldType === "SECRET" ||
    row.fieldScope !== "CUSTOM";

  return {
    publicId: row.publicId,
    fieldScope: row.fieldScope,
    fieldKey: row.fieldKey,
    label: row.label,
    fieldType: row.fieldType,
    isEncrypted: isSensitive,
    includeInHandover: row.includeInHandover,
    sortOrder: row.sortOrder,
    plainValue: isSensitive ? null : row.plainValue,
    maskedDisplay: isSensitive ? MASKED_SECRET_DISPLAY : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCredentials(
  rawFilter: Partial<CredentialListFilterInput> = {},
): Promise<CredentialListResult> {
  await requireMemberAccess();

  const parsed = credentialListFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : credentialListFilterSchema.parse({});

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
    conditions.push(eq(credentials.status, filter.status));
  }
  if (filter.clientPublicId) {
    conditions.push(eq(clients.publicId, filter.clientPublicId));
  }
  if (filter.projectPublicId) {
    conditions.push(eq(projects.publicId, filter.projectPublicId));
  }
  if (filter.platform) {
    conditions.push(eq(credentials.platform, filter.platform));
  }
  if (filter.category) {
    conditions.push(eq(credentials.category, filter.category));
  }
  if (filter.q) {
    // Strictly searches non-secret metadata only
    const pattern = `%${escapeLikePattern(filter.q.toLowerCase())}%`;
    conditions.push(
      or(
        sql`LOWER(${credentials.credentialCode}) LIKE ${pattern}`,
        sql`LOWER(${credentials.name}) LIKE ${pattern}`,
        sql`LOWER(${credentials.platform}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${credentials.category}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${credentials.username}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${credentials.email}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${credentials.accountId}, '')) LIKE ${pattern}`,
        sql`LOWER(${clients.displayName}) LIKE ${pattern}`,
        sql`LOWER(${clients.clientCode}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projects.name}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${projects.projectCode}, '')) LIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  // Scope status counts to project if projectPublicId is supplied (useful for workspace tab)
  const countWhere = filter.projectPublicId
    ? eq(projects.publicId, filter.projectPublicId)
    : undefined;

  const [totalRows, statusCountRows, rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(credentials)
      .innerJoin(clients, eq(credentials.clientId, clients.id))
      .leftJoin(projects, eq(credentials.projectId, projects.id))
      .where(whereClause),
    db
      .select({
        status: credentials.status,
        total: count(),
      })
      .from(credentials)
      .leftJoin(projects, eq(credentials.projectId, projects.id))
      .where(countWhere)
      .groupBy(credentials.status),
    db
      .select({
        // Strictly non-secret columns — ZERO crypto envelope columns selected
        id: credentials.id,
        publicId: credentials.publicId,
        credentialCode: credentials.credentialCode,
        name: credentials.name,
        platform: credentials.platform,
        category: credentials.category,
        loginUrl: credentials.loginUrl,
        username: credentials.username,
        email: credentials.email,
        accountId: credentials.accountId,
        status: credentials.status,
        handoverEligible: credentials.handoverEligible,
        kekKeyVersion: credentials.kekKeyVersion,
        createdAt: credentials.createdAt,
        updatedAt: credentials.updatedAt,
        clientPublicId: clients.publicId,
        clientCode: clients.clientCode,
        clientDisplayName: clients.displayName,
        clientStatus: clients.status,
        projectPublicId: projects.publicId,
        projectCode: projects.projectCode,
        projectName: projects.name,
        projectIsArchived: projects.isArchived,
      })
      .from(credentials)
      .innerJoin(clients, eq(credentials.clientId, clients.id))
      .leftJoin(projects, eq(credentials.projectId, projects.id))
      .where(whereClause)
      .orderBy(desc(credentials.updatedAt), desc(credentials.id))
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

  const credIds = rows.map((r) => r.id);
  const fieldCountsMap = new Map<
    number,
    { encryptedFieldCount: number; customFieldCount: number }
  >();

  if (credIds.length > 0) {
    const aggs = await db
      .select({
        credentialId: credentialFields.credentialId,
        encryptedFieldCount: sql<number>`SUM(CASE WHEN ${credentialFields.isEncrypted} = true THEN 1 ELSE 0 END)`,
        customFieldCount: sql<number>`SUM(CASE WHEN ${credentialFields.fieldScope} = 'CUSTOM' THEN 1 ELSE 0 END)`,
      })
      .from(credentialFields)
      .where(inArray(credentialFields.credentialId, credIds))
      .groupBy(credentialFields.credentialId);

    for (const agg of aggs) {
      fieldCountsMap.set(agg.credentialId, {
        encryptedFieldCount: Number(agg.encryptedFieldCount ?? 0),
        customFieldCount: Number(agg.customFieldCount ?? 0),
      });
    }
  }

  return {
    items: rows.map((r) => {
      const counts = fieldCountsMap.get(r.id);
      return {
        publicId: r.publicId,
        credentialCode: r.credentialCode,
        name: r.name,
        platform: r.platform,
        category: r.category,
        loginUrl: r.loginUrl,
        username: r.username,
        email: r.email,
        accountId: r.accountId,
        status: r.status,
        handoverEligible: r.handoverEligible,
        kekKeyVersion: r.kekKeyVersion,
        encryptedFieldCount: counts?.encryptedFieldCount ?? 0,
        customFieldCount: counts?.customFieldCount ?? 0,
        client: {
          publicId: r.clientPublicId,
          clientCode: r.clientCode,
          displayName: r.clientDisplayName,
          status: r.clientStatus,
        },
        project: r.projectPublicId
          ? {
              publicId: r.projectPublicId,
              projectCode: r.projectCode!,
              name: r.projectName!,
              isArchived: Boolean(r.projectIsArchived),
            }
          : null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    }),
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

export async function getCredentialDetailByPublicId(
  publicId: string,
): Promise<CredentialDetailDto | null> {
  await requireMemberAccess();

  if (!publicId || publicId.length !== 26 || !isDatabaseConfigured()) {
    return null;
  }

  const db = getDb();
  const rows = await db
    .select({
      // Strictly non-secret columns — ZERO wrapped DEK columns selected
      id: credentials.id,
      publicId: credentials.publicId,
      credentialCode: credentials.credentialCode,
      name: credentials.name,
      platform: credentials.platform,
      category: credentials.category,
      loginUrl: credentials.loginUrl,
      username: credentials.username,
      email: credentials.email,
      accountId: credentials.accountId,
      status: credentials.status,
      handoverEligible: credentials.handoverEligible,
      recordVersion: credentials.recordVersion,
      kekKeyVersion: credentials.kekKeyVersion,
      dekVersion: credentials.dekVersion,
      archivedAt: credentials.archivedAt,
      archivedByUserId: credentials.archivedByUserId,
      createdByUserId: credentials.createdByUserId,
      updatedByUserId: credentials.updatedByUserId,
      createdAt: credentials.createdAt,
      updatedAt: credentials.updatedAt,
      clientPublicId: clients.publicId,
      clientCode: clients.clientCode,
      clientDisplayName: clients.displayName,
      clientBusinessName: clients.businessName,
      clientStatus: clients.status,
      projectPublicId: projects.publicId,
      projectCode: projects.projectCode,
      projectName: projects.name,
      projectIsArchived: projects.isArchived,
    })
    .from(credentials)
    .innerJoin(clients, eq(credentials.clientId, clients.id))
    .leftJoin(projects, eq(credentials.projectId, projects.id))
    .where(eq(credentials.publicId, publicId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const actorIds = Array.from(
    new Set(
      [row.createdByUserId, row.updatedByUserId, row.archivedByUserId].filter(
        (id): id is number => typeof id === "number",
      ),
    ),
  );

  const [actorRows, fieldRows, activityRows] = await Promise.all([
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
        // Strictly omit encryptedValue, iv, authTag from detail queries
        publicId: credentialFields.publicId,
        fieldScope: credentialFields.fieldScope,
        fieldKey: credentialFields.fieldKey,
        label: credentialFields.label,
        fieldType: credentialFields.fieldType,
        isEncrypted: credentialFields.isEncrypted,
        includeInHandover: credentialFields.includeInHandover,
        sortOrder: credentialFields.sortOrder,
        plainValue: credentialFields.plainValue,
        updatedAt: credentialFields.updatedAt,
      })
      .from(credentialFields)
      .where(eq(credentialFields.credentialId, row.id))
      .orderBy(asc(credentialFields.sortOrder), asc(credentialFields.id)),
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
      .where(eq(auditLogs.credentialPublicId, row.publicId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50),
  ]);

  const actorMap = new Map(
    actorRows.map((u) => [
      u.id,
      { username: u.username, displayName: u.displayName },
    ]),
  );

  let password: MaskedCredentialFieldDto | null = null;
  let recoveryEmail: MaskedCredentialFieldDto | null = null;
  let recoveryPhone: MaskedCredentialFieldDto | null = null;
  let notes: MaskedCredentialFieldDto | null = null;
  const customFields: MaskedCredentialFieldDto[] = [];

  for (const fieldRow of fieldRows) {
    const dto = toMaskedCredentialFieldDto(fieldRow);
    if (fieldRow.fieldKey === STANDARD_FIELD_KEYS.PASSWORD) {
      password = dto;
    } else if (fieldRow.fieldKey === STANDARD_FIELD_KEYS.RECOVERY_EMAIL) {
      recoveryEmail = dto;
    } else if (fieldRow.fieldKey === STANDARD_FIELD_KEYS.RECOVERY_PHONE) {
      recoveryPhone = dto;
    } else if (fieldRow.fieldKey === STANDARD_FIELD_KEYS.NOTES) {
      notes = dto;
    } else {
      customFields.push(dto);
    }
  }

  return {
    publicId: row.publicId,
    credentialCode: row.credentialCode,
    name: row.name,
    platform: row.platform,
    category: row.category,
    loginUrl: row.loginUrl,
    username: row.username,
    email: row.email,
    accountId: row.accountId,
    status: row.status,
    handoverEligible: row.handoverEligible,
    recordVersion: row.recordVersion,
    kekKeyVersion: row.kekKeyVersion,
    dekVersion: row.dekVersion,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdByUserId
      ? (actorMap.get(row.createdByUserId) ?? null)
      : null,
    updatedBy: row.updatedByUserId
      ? (actorMap.get(row.updatedByUserId) ?? null)
      : null,
    archivedBy: row.archivedByUserId
      ? (actorMap.get(row.archivedByUserId) ?? null)
      : null,
    client: {
      publicId: row.clientPublicId,
      clientCode: row.clientCode,
      displayName: row.clientDisplayName,
      businessName: row.clientBusinessName,
      status: row.clientStatus,
    },
    project: row.projectPublicId
      ? {
          publicId: row.projectPublicId,
          projectCode: row.projectCode!,
          name: row.projectName!,
          isArchived: Boolean(row.projectIsArchived),
        }
      : null,
    standardProtected: {
      password,
      recoveryEmail,
      recoveryPhone,
      notes,
    },
    customFields,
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

export async function listProjectOptionsForCredentials(): Promise<
  ProjectOptionForCredentialDto[]
> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  return db
    .select({
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      name: projects.name,
      clientPublicId: clients.publicId,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .orderBy(asc(projects.isArchived), asc(projects.name));
}

export async function listDistinctCredentialPlatforms(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ platform: credentials.platform })
    .from(credentials)
    .orderBy(asc(credentials.platform));

  return rows
    .map((r) => r.platform)
    .filter((v): v is string => Boolean(v && v.trim().length > 0));
}

export async function listDistinctCredentialCategories(): Promise<string[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db
    .selectDistinct({ category: credentials.category })
    .from(credentials)
    .where(isNotNull(credentials.category))
    .orderBy(asc(credentials.category));

  return rows
    .map((r) => r.category)
    .filter((v): v is string => Boolean(v && v.trim().length > 0));
}
