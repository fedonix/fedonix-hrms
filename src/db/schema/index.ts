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
  smallint,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

import {
  CLIENT_STATUSES,
  CLIENT_TYPES,
  CREDENTIAL_FIELD_SCOPES,
  CREDENTIAL_FIELD_TYPES,
  CREDENTIAL_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  PROJECT_STATUSES,
  USER_ROLES,
} from "@/lib/constants/enums";

export {
  CLIENT_STATUSES,
  CLIENT_TYPES,
  CREDENTIAL_FIELD_SCOPES,
  CREDENTIAL_FIELD_TYPES,
  CREDENTIAL_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  PROJECT_STATUSES,
  USER_ROLES,
  type ClientStatus,
  type ClientType,
  type CredentialFieldScope,
  type CredentialFieldType,
  type CredentialStatus,
  type PaymentMethod,
  type PaymentType,
  type ProjectStatus,
  type UserRole,
} from "@/lib/constants/enums";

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
    credentialPublicId: char("credential_public_id", { length: 26 }),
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
    index("idx_audit_logs_credential_created").on(
      table.credentialPublicId,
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
    contractAmountPaise: bigint("contract_amount_paise", { mode: "number" })
      .notNull()
      .default(0),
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

/**
 * 9. credentials
 * Client-owned platform credential records with optional project linkage,
 * searchable non-secret metadata, optimistic concurrency (record_version),
 * and AES-256-GCM wrapped per-credential DEK envelope.
 */
export const credentials = mysqlTable(
  "credentials",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    credentialCode: varchar("credential_code", { length: 24 }).notNull(),
    clientId: bigint("client_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    projectId: bigint("project_id", { mode: "number", unsigned: true }).references(
      () => projects.id,
      { onDelete: "restrict" },
    ),
    name: varchar("name", { length: 160 }).notNull(),
    platform: varchar("platform", { length: 120 }).notNull(),
    category: varchar("category", { length: 80 }),
    loginUrl: varchar("login_url", { length: 512 }),
    username: varchar("username", { length: 191 }),
    email: varchar("email", { length: 191 }),
    accountId: varchar("account_id", { length: 160 }),
    envelopeVersion: smallint("envelope_version", { unsigned: true })
      .notNull()
      .default(1),
    kekKeyVersion: smallint("kek_key_version", { unsigned: true }).notNull(),
    dekVersion: int("dek_version", { unsigned: true }).notNull().default(1),
    encryptedDek: varchar("encrypted_dek", { length: 128 }).notNull(),
    dekIv: varchar("dek_iv", { length: 32 }).notNull(),
    dekAuthTag: varchar("dek_auth_tag", { length: 32 }).notNull(),
    handoverEligible: boolean("handover_eligible").notNull().default(false),
    recordVersion: int("record_version", { unsigned: true })
      .notNull()
      .default(1),
    status: mysqlEnum("status", CREDENTIAL_STATUSES)
      .notNull()
      .default("ACTIVE"),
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
    uniqueIndex("uq_credentials_public_id").on(table.publicId),
    uniqueIndex("uq_credentials_code").on(table.credentialCode),
    index("idx_credentials_status_updated").on(table.status, table.updatedAt),
    index("idx_credentials_client_status").on(table.clientId, table.status),
    index("idx_credentials_project_status").on(table.projectId, table.status),
    index("idx_credentials_platform").on(table.platform),
    index("idx_credentials_kek_version").on(table.kekKeyVersion),
  ],
);

/**
 * 10. credential_fields
 * Normalized secret and custom fields for each credential.
 * Standard sensitive fields (password, recovery_email, recovery_phone, notes)
 * and custom SECRET fields are ALWAYS AES-256-GCM encrypted with the parent
 * credential's DEK (plain_value strictly NULL whenever is_encrypted = true).
 */
export const credentialFields = mysqlTable(
  "credential_fields",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    credentialId: bigint("credential_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => credentials.id, { onDelete: "cascade" }),
    fieldScope: mysqlEnum("field_scope", CREDENTIAL_FIELD_SCOPES)
      .notNull()
      .default("CUSTOM"),
    fieldKey: varchar("field_key", { length: 64 }),
    label: varchar("label", { length: 120 }).notNull(),
    fieldType: mysqlEnum("field_type", CREDENTIAL_FIELD_TYPES)
      .notNull()
      .default("TEXT"),
    isEncrypted: boolean("is_encrypted").notNull().default(true),
    plainValue: text("plain_value"),
    encryptedValue: text("encrypted_value"),
    iv: varchar("iv", { length: 32 }),
    authTag: varchar("auth_tag", { length: 32 }),
    includeInHandover: boolean("include_in_handover").notNull().default(false),
    sortOrder: int("sort_order", { unsigned: true }).notNull().default(0),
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
    uniqueIndex("uq_credential_fields_public_id").on(table.publicId),
    uniqueIndex("uq_credential_fields_standard_slot").on(
      table.credentialId,
      table.fieldKey,
    ),
    index("idx_credential_fields_cred_order").on(
      table.credentialId,
      table.sortOrder,
    ),
  ],
);

/**
 * 11. project_payments
 * Append-only client payment receipt ledger linked to projects.
 * Amounts are stored in signed BIGINT integer paise (strictly > 0 server-enforced).
 * Permanent deletion is prohibited; corrections happen via transactional voiding.
 */
export const projectPayments = mysqlTable(
  "project_payments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    paymentCode: varchar("payment_code", { length: 24 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    paymentType: mysqlEnum("payment_type", PAYMENT_TYPES).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    paymentDate: date("payment_date", { mode: "string" }).notNull(),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    referenceNumber: varchar("reference_number", { length: 120 }),
    description: varchar("description", { length: 500 }),
    notes: text("notes"),
    receiptUrl: varchar("receipt_url", { length: 512 }),
    receiptPublicId: varchar("receipt_public_id", { length: 255 }),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { mode: "date" }),
    voidedByUserId: bigint("voided_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 500 }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_project_payments_public_id").on(table.publicId),
    uniqueIndex("uq_project_payments_code").on(table.paymentCode),
    index("idx_proj_payments_project_void_date").on(
      table.projectId,
      table.voidedAt,
      table.paymentDate,
    ),
    index("idx_proj_payments_date_void").on(table.paymentDate, table.voidedAt),
    index("idx_proj_payments_project_created").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

/**
 * 12. project_expenses
 * Append-only direct project-specific expense ledger linked to projects.
 * Strictly isolated from future Phase 5 company operating expenses and salaries.
 */
export const projectExpenses = mysqlTable(
  "project_expenses",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    expenseCode: varchar("expense_code", { length: 24 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    category: varchar("category", { length: 80 }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    vendorName: varchar("vendor_name", { length: 160 }),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS)
      .notNull()
      .default("UPI"),
    referenceNumber: varchar("reference_number", { length: 120 }),
    notes: text("notes"),
    receiptUrl: varchar("receipt_url", { length: 512 }),
    receiptPublicId: varchar("receipt_public_id", { length: 255 }),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { mode: "date" }),
    voidedByUserId: bigint("voided_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 500 }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_project_expenses_public_id").on(table.publicId),
    uniqueIndex("uq_project_expenses_code").on(table.expenseCode),
    index("idx_proj_expenses_project_void_date").on(
      table.projectId,
      table.voidedAt,
      table.expenseDate,
    ),
    index("idx_proj_expenses_date_void").on(table.expenseDate, table.voidedAt),
    index("idx_proj_expenses_project_category").on(
      table.projectId,
      table.category,
      table.voidedAt,
    ),
    index("idx_proj_expenses_project_created").on(
      table.projectId,
      table.createdAt,
    ),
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
export type CredentialRecord = typeof credentials.$inferSelect;
export type NewCredentialRecord = typeof credentials.$inferInsert;
export type CredentialFieldRecord = typeof credentialFields.$inferSelect;
export type NewCredentialFieldRecord = typeof credentialFields.$inferInsert;
export type ProjectPaymentRecord = typeof projectPayments.$inferSelect;
export type NewProjectPaymentRecord = typeof projectPayments.$inferInsert;
export type ProjectExpenseRecord = typeof projectExpenses.$inferSelect;
export type NewProjectExpenseRecord = typeof projectExpenses.$inferInsert;
