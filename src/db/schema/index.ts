import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  date,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const USER_ROLES = ["SUPER_ADMIN", "MEMBER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CLIENT_TYPES = ["INDIVIDUAL", "BUSINESS"] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

export const CLIENT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const PROJECT_STATUSES = [
  "INQUIRY",
  "PLANNING",
  "IN_PROGRESS",
  "ON_HOLD",
  "REVIEW",
  "COMPLETED",
  "CANCELLED",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/**
 * 1. users
 * Internal FEDONIX accounts (1 SUPER_ADMIN + 5 MEMBER initial accounts).
 * Username + password only; no email login requirement, no 2FA, no public signup.
 */
export const users = mysqlTable(
  "users",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    username: varchar("username", { length: 64 }).notNull(),
    displayName: varchar("display_name", { length: 120 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    role: mysqlEnum("role", USER_ROLES).notNull().default("MEMBER"),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { mode: "date" }),
    deactivatedAt: timestamp("deactivated_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_users_public_id").on(table.publicId),
    uniqueIndex("uq_users_username").on(table.username),
    index("idx_users_role_active").on(table.role, table.isActive),
  ],
);

/**
 * 2. sessions
 * Server-validated opaque sessions. Raw tokens live only in HttpOnly cookies;
 * only their SHA-256 hex digest (token_hash) is persisted in TiDB.
 */
export const sessions = mysqlTable(
  "sessions",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    userId: bigint("user_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 255 }),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_sessions_public_id").on(table.publicId),
    uniqueIndex("uq_sessions_token_hash").on(table.tokenHash),
    index("idx_sessions_user_revoked").on(table.userId, table.revokedAt),
    index("idx_sessions_expires").on(table.expiresAt),
  ],
);

/**
 * 3. audit_logs
 * Append-only audit trail for auth, user management, settings, and future
 * financial / credential vault / handover events.
 */
export const auditLogs = mysqlTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    actorUserId: bigint("actor_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    actorUsername: varchar("actor_username", { length: 64 }),
    actorRole: varchar("actor_role", { length: 32 }),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    projectPublicId: char("project_public_id", { length: 26 }),
    metadataJson: json("metadata_json").$type<Record<string, unknown> | null>(),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_audit_logs_public_id").on(table.publicId),
    index("idx_audit_logs_created").on(table.createdAt),
    index("idx_audit_logs_actor_created").on(table.actorUserId, table.createdAt),
    index("idx_audit_logs_action_created").on(table.action, table.createdAt),
    index("idx_audit_logs_action_ip_created").on(
      table.action,
      table.ipAddress,
      table.createdAt,
    ),
    index("idx_audit_logs_action_entity_created").on(
      table.action,
      table.entityId,
      table.createdAt,
    ),
    index("idx_audit_logs_entity").on(table.entityType, table.entityId),
    index("idx_audit_logs_project_created").on(
      table.projectPublicId,
      table.createdAt,
    ),
  ],
);

/**
 * 4. system_settings
 * Key-value structured application configuration (e.g., bootstrap_state,
 * company_opening_balance, security policies). Editable by SUPER_ADMIN only.
 */
export const systemSettings = mysqlTable(
  "system_settings",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    settingKey: varchar("setting_key", { length: 120 }).notNull(),
    settingValueJson: json("setting_value_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    description: varchar("description", { length: 500 }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_system_settings_public_id").on(table.publicId),
    uniqueIndex("uq_system_settings_key").on(table.settingKey),
  ],
);

/**
 * 5. code_sequences
 * Concurrency-safe sequence counters for human-readable identifiers
 * (e.g. CLIENT -> CL-0001, PROJECT:2026 -> FDX-2026-001).
 */
export const codeSequences = mysqlTable("code_sequences", {
  sequenceKey: varchar("sequence_key", { length: 32 }).primaryKey(),
  lastValue: int("last_value", { unsigned: true }).notNull().default(0),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`)
    .onUpdateNow(),
});

/**
 * 6. clients
 * Internal client directory supporting both individuals and businesses.
 * Only display_name is mandatory; archiving preserves all historical projects.
 */
export const clients = mysqlTable(
  "clients",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    clientCode: varchar("client_code", { length: 24 }).notNull(),
    clientType: mysqlEnum("client_type", CLIENT_TYPES)
      .notNull()
      .default("BUSINESS"),
    displayName: varchar("display_name", { length: 160 }).notNull(),
    contactPerson: varchar("contact_person", { length: 120 }),
    businessName: varchar("business_name", { length: 160 }),
    businessType: varchar("business_type", { length: 100 }),
    email: varchar("email", { length: 191 }),
    phone: varchar("phone", { length: 32 }),
    whatsappNumber: varchar("whatsapp_number", { length: 32 }),
    address: text("address"),
    notes: text("notes"),
    status: mysqlEnum("status", CLIENT_STATUSES).notNull().default("ACTIVE"),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    archivedByUserId: bigint("archived_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_clients_public_id").on(table.publicId),
    uniqueIndex("uq_clients_client_code").on(table.clientCode),
    index("idx_clients_status_updated").on(table.status, table.updatedAt),
    index("idx_clients_status_name").on(table.status, table.displayName),
    index("idx_clients_type_status").on(table.clientType, table.status),
    index("idx_clients_business_type").on(table.businessType),
  ],
);

/**
 * 7. projects
 * Client-linked projects with 7 lifecycle statuses and separate soft-archive
 * state so archived COMPLETED/CANCELLED projects preserve terminal status and
 * future financial/vault/handover history.
 */
export const projects = mysqlTable(
  "projects",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectCode: varchar("project_code", { length: 24 }).notNull(),
    clientId: bigint("client_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 160 }).notNull(),
    projectType: varchar("project_type", { length: 100 }),
    description: text("description"),
    websiteUrl: varchar("website_url", { length: 512 }),
    status: mysqlEnum("status", PROJECT_STATUSES).notNull().default("INQUIRY"),
    startDate: date("start_date", { mode: "string" }),
    expectedDeliveryDate: date("expected_delivery_date", { mode: "string" }),
    actualCompletionDate: date("actual_completion_date", { mode: "string" }),
    internalNotes: text("internal_notes"),
    isArchived: boolean("is_archived").notNull().default(false),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    archivedByUserId: bigint("archived_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_projects_public_id").on(table.publicId),
    uniqueIndex("uq_projects_project_code").on(table.projectCode),
    index("idx_projects_client_archived").on(table.clientId, table.isArchived),
    index("idx_projects_archived_status_updated").on(
      table.isArchived,
      table.status,
      table.updatedAt,
    ),
    index("idx_projects_expected_delivery").on(
      table.isArchived,
      table.expectedDeliveryDate,
    ),
    index("idx_projects_type").on(table.projectType),
  ],
);

/**
 * 8. project_assignments
 * Operational ownership & workload roster for internal team members.
 * Never used as an access-control gate (all active FEDONIX users see all projects).
 */
export const projectAssignments = mysqlTable(
  "project_assignments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: bigint("user_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assignmentRole: varchar("assignment_role", { length: 80 }),
    assignedByUserId: bigint("assigned_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    assignedAt: timestamp("assigned_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_project_assignments_project_user").on(
      table.projectId,
      table.userId,
    ),
    index("idx_project_assignments_user").on(table.userId, table.projectId),
  ],
);

export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;
export type SessionRecord = typeof sessions.$inferSelect;
export type AuditLogRecord = typeof auditLogs.$inferSelect;
export type SystemSettingRecord = typeof systemSettings.$inferSelect;
export type CodeSequenceRecord = typeof codeSequences.$inferSelect;
export type ClientRecord = typeof clients.$inferSelect;
export type NewClientRecord = typeof clients.$inferInsert;
export type ProjectRecord = typeof projects.$inferSelect;
export type NewProjectRecord = typeof projects.$inferInsert;
export type ProjectAssignmentRecord = typeof projectAssignments.$inferSelect;
