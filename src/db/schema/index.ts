import { sql } from "drizzle-orm";
import {
  HANDOVER_ITEM_TYPES,
  HANDOVER_STATUSES,
  HANDOVER_TRAINING_STATUSES,
  PORTFOLIO_SHARE_TEMPLATES,
  PORTFOLIO_STATUSES,
} from "@/lib/constants/enums";
export {
  HANDOVER_ITEM_TYPES,
  HANDOVER_STATUSES,
  HANDOVER_TRAINING_STATUSES,
  PORTFOLIO_SHARE_TEMPLATES,
  PORTFOLIO_STATUSES,
  type HandoverItemType,
  type HandoverStatus,
  type HandoverTrainingStatus,
  type PortfolioShareTemplate,
  type PortfolioStatus,
} from "@/lib/constants/enums";
import {
  bigint,
  boolean,
  char,
  date,
  foreignKey,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  timestamp,
  tinyint,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";

import {
  ATTACHMENT_RESOURCE_TYPES,
  ATTACHMENT_STATUSES,
  ATTACHMENT_TRANSACTION_TYPES,
  CLIENT_STATUSES,
  CLIENT_TYPES,
  CREDENTIAL_FIELD_SCOPES,
  CREDENTIAL_FIELD_TYPES,
  CREDENTIAL_STATUSES,
  EMPLOYEE_STATUSES,
  FINANCIAL_ACCOUNT_STATUSES,
  FINANCIAL_ACCOUNT_TYPES,
  LEDGER_ENTRY_DIRECTIONS,
  LEDGER_ENTRY_ROLES,
  LEDGER_SOURCE_TYPES,
  OTHER_INCOME_TYPES,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  PROJECT_STATUSES,
  SALARY_PAYMENT_KINDS,
  USER_ROLES,
} from "@/lib/constants/enums";

export {
  ATTACHMENT_RESOURCE_TYPES,
  ATTACHMENT_STATUSES,
  ATTACHMENT_TRANSACTION_TYPES,
  CLIENT_STATUSES,
  CLIENT_TYPES,
  CREDENTIAL_FIELD_SCOPES,
  CREDENTIAL_FIELD_TYPES,
  CREDENTIAL_STATUSES,
  EMPLOYEE_STATUSES,
  FINANCIAL_ACCOUNT_STATUSES,
  FINANCIAL_ACCOUNT_TYPES,
  LEDGER_ENTRY_DIRECTIONS,
  LEDGER_ENTRY_ROLES,
  LEDGER_SOURCE_TYPES,
  OTHER_INCOME_TYPES,
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  PROJECT_STATUSES,
  SALARY_PAYMENT_KINDS,
  SALARY_PERIOD_STATUSES,
  USER_ROLES,
  type AttachmentResourceType,
  type AttachmentStatus,
  type AttachmentTransactionType,
  type ClientStatus,
  type ClientType,
  type CredentialFieldScope,
  type CredentialFieldType,
  type CredentialStatus,
  type EmployeeStatus,
  type FinancialAccountStatus,
  type FinancialAccountType,
  type LedgerEntryDirection,
  type LedgerEntryRole,
  type LedgerSourceType,
  type OtherIncomeType,
  type PaymentMethod,
  type PaymentType,
  type ProjectStatus,
  type SalaryPaymentKind,
  type SalaryPeriodStatus,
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
 * 11. financial_accounts
 * Company cash, bank, and UPI business accounts. Two default accounts
 * (Primary Bank Account + Company Cash Drawer) are bootstrapped idempotently.
 */
export const financialAccounts = mysqlTable(
  "financial_accounts",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    accountCode: varchar("account_code", { length: 24 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    accountType: mysqlEnum("account_type", FINANCIAL_ACCOUNT_TYPES).notNull(),
    institutionName: varchar("institution_name", { length: 120 }),
    accountMask: varchar("account_mask", { length: 32 }),
    isDefaultCash: boolean("is_default_cash").notNull().default(false),
    isDefaultBank: boolean("is_default_bank").notNull().default(false),
    status: mysqlEnum("status", FINANCIAL_ACCOUNT_STATUSES)
      .notNull()
      .default("ACTIVE"),
    notes: text("notes"),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_financial_accounts_public_id").on(table.publicId),
    uniqueIndex("uq_financial_accounts_code").on(table.accountCode),
    index("idx_financial_accounts_type_status").on(
      table.accountType,
      table.status,
    ),
  ],
);

/**
 * 12. project_payments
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
    accountId: bigint("account_id", {
      mode: "number",
      unsigned: true,
    }).references(() => financialAccounts.id, { onDelete: "restrict" }),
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
    index("idx_proj_payments_account_date").on(
      table.accountId,
      table.paymentDate,
    ),
  ],
);

/**
 * 13. project_expenses
 * Append-only direct project-specific expense ledger linked to projects.
 * Strictly isolated from company operating expenses and salaries.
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
    accountId: bigint("account_id", {
      mode: "number",
      unsigned: true,
    }).references(() => financialAccounts.id, { onDelete: "restrict" }),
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
    index("idx_proj_expenses_account_date").on(
      table.accountId,
      table.expenseDate,
    ),
  ],
);

/**
 * 14. project_payment_refunds
 * Append-only genuine client refund ledger linked to the original project_payments
 * row (Decision 4). Distinct from voiding an erroneous payment entry.
 */
export const projectPaymentRefunds = mysqlTable(
  "project_payment_refunds",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    refundCode: varchar("refund_code", { length: 24 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    projectPaymentId: bigint("project_payment_id", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    refundDate: date("refund_date", { mode: "string" }).notNull(),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    referenceNumber: varchar("reference_number", { length: 120 }),
    reason: varchar("reason", { length: 500 }).notNull(),
    notes: text("notes"),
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
    foreignKey({
      name: "fk_proj_refund_payment",
      columns: [table.projectPaymentId],
      foreignColumns: [projectPayments.id],
    }).onDelete("restrict"),
    uniqueIndex("uq_proj_pay_refunds_public_id").on(table.publicId),
    uniqueIndex("uq_proj_pay_refunds_code").on(table.refundCode),
    index("idx_proj_pay_refunds_project_void_date").on(
      table.projectId,
      table.voidedAt,
      table.refundDate,
    ),
    index("idx_proj_pay_refunds_payment_void").on(
      table.projectPaymentId,
      table.voidedAt,
    ),
    index("idx_proj_pay_refunds_date_void").on(
      table.refundDate,
      table.voidedAt,
    ),
  ],
);

/**
 * 15. company_ledger_entries
 * One authoritative, strictly append-only company cash & bank register.
 * Enforces database-level anti-double-counting via UNIQUE(source_type, source_id, entry_role).
 * `account_id` is nullable ONLY for pre-Phase-5 historical Phase 4 rows awaiting reconciliation;
 * all new transactions resolve to an active financial account.
 */
export const companyLedgerEntries = mysqlTable(
  "company_ledger_entries",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    entryCode: varchar("entry_code", { length: 24 }).notNull(),
    accountId: bigint("account_id", {
      mode: "number",
      unsigned: true,
    }).references(() => financialAccounts.id, { onDelete: "restrict" }),
    entryDate: date("entry_date", { mode: "string" }).notNull(),
    direction: mysqlEnum("direction", LEDGER_ENTRY_DIRECTIONS).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    signedAmountPaise: bigint("signed_amount_paise", {
      mode: "number",
    }).notNull(),
    sourceType: mysqlEnum("source_type", LEDGER_SOURCE_TYPES).notNull(),
    sourceId: bigint("source_id", { mode: "number", unsigned: true }),
    sourcePublicId: char("source_public_id", { length: 26 }),
    sourceCode: varchar("source_code", { length: 24 }),
    entryRole: mysqlEnum("entry_role", LEDGER_ENTRY_ROLES)
      .notNull()
      .default("PRIMARY"),
    reversesEntryId: bigint("reverses_entry_id", {
      mode: "number",
      unsigned: true,
    }),
    projectId: bigint("project_id", {
      mode: "number",
      unsigned: true,
    }).references(() => projects.id, { onDelete: "restrict" }),
    category: varchar("category", { length: 80 }),
    description: varchar("description", { length: 500 }).notNull(),
    counterpartyName: varchar("counterparty_name", { length: 160 }),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS),
    referenceNumber: varchar("reference_number", { length: 120 }),
    reason: varchar("reason", { length: 500 }),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    foreignKey({
      name: "fk_ledger_reverses_entry",
      columns: [table.reversesEntryId],
      foreignColumns: [table.id as AnyMySqlColumn],
    }).onDelete("restrict"),
    uniqueIndex("uq_company_ledger_public_id").on(table.publicId),
    uniqueIndex("uq_company_ledger_code").on(table.entryCode),
    uniqueIndex("uq_company_ledger_source_entry").on(
      table.sourceType,
      table.sourceId,
      table.entryRole,
    ),
    index("idx_company_ledger_account_date").on(
      table.accountId,
      table.entryDate,
      table.id,
    ),
    index("idx_company_ledger_date_source").on(
      table.entryDate,
      table.sourceType,
      table.entryRole,
    ),
    index("idx_company_ledger_reverses").on(table.reversesEntryId),
    index("idx_company_ledger_project").on(table.projectId, table.entryDate),
  ],
);

/**
 * 16. company_expenses
 * Append-only company operating expenses (rent, electricity, internet, software, etc.).
 * Strictly separate from project_expenses and salary_payments.
 */
export const companyExpenses = mysqlTable(
  "company_expenses",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    expenseCode: varchar("expense_code", { length: 24 }).notNull(),
    category: varchar("category", { length: 80 }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    vendorName: varchar("vendor_name", { length: 160 }),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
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
    uniqueIndex("uq_company_expenses_public_id").on(table.publicId),
    uniqueIndex("uq_company_expenses_code").on(table.expenseCode),
    index("idx_company_expenses_date_void").on(
      table.expenseDate,
      table.voidedAt,
    ),
    index("idx_company_expenses_cat_date").on(
      table.category,
      table.expenseDate,
      table.voidedAt,
    ),
    index("idx_company_expenses_account_date").on(
      table.accountId,
      table.expenseDate,
    ),
  ],
);

/**
 * 17. company_other_incomes
 * Append-only non-project company receipts (non-project services, vendor refunds,
 * bank interest, commissions). Client project receipts must NEVER be entered here.
 */
export const companyOtherIncomes = mysqlTable(
  "company_other_incomes",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    incomeCode: varchar("income_code", { length: 24 }).notNull(),
    incomeType: mysqlEnum("income_type", OTHER_INCOME_TYPES).notNull(),
    category: varchar("category", { length: 80 }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    receiptDate: date("receipt_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    payerName: varchar("payer_name", { length: 160 }),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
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
    uniqueIndex("uq_company_other_incomes_public_id").on(table.publicId),
    uniqueIndex("uq_company_other_incomes_code").on(table.incomeCode),
    index("idx_company_other_incomes_date_void").on(
      table.receiptDate,
      table.voidedAt,
    ),
    index("idx_company_other_incomes_type_date").on(
      table.incomeType,
      table.receiptDate,
      table.voidedAt,
    ),
    index("idx_company_other_incomes_account_date").on(
      table.accountId,
      table.receiptDate,
    ),
  ],
);

/**
 * 18. account_transfers
 * Internal cash/bank transfers creating two balanced company_ledger_entries legs
 * (TRANSFER_OUT + TRANSFER_IN) with zero net consolidated cash impact.
 */
export const accountTransfers = mysqlTable(
  "account_transfers",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    transferCode: varchar("transfer_code", { length: 24 }).notNull(),
    fromAccountId: bigint("from_account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    toAccountId: bigint("to_account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    transferDate: date("transfer_date", { mode: "string" }).notNull(),
    referenceNumber: varchar("reference_number", { length: 120 }),
    description: varchar("description", { length: 500 }).notNull(),
    notes: text("notes"),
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
    uniqueIndex("uq_account_transfers_public_id").on(table.publicId),
    uniqueIndex("uq_account_transfers_code").on(table.transferCode),
    index("idx_account_transfers_date_void").on(
      table.transferDate,
      table.voidedAt,
    ),
    index("idx_account_transfers_from").on(
      table.fromAccountId,
      table.transferDate,
    ),
    index("idx_account_transfers_to").on(table.toAccountId, table.transferDate),
  ],
);

/**
 * 19. employees
 * Decoupled staff directory supporting both linked login accounts and
 * staff without application logins. Salary history lives in employee_salary_revisions.
 */
export const employees = mysqlTable(
  "employees",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    employeeCode: varchar("employee_code", { length: 24 }).notNull(),
    linkedUserId: bigint("linked_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    designation: varchar("designation", { length: 100 }).notNull(),
    department: varchar("department", { length: 80 }),
    email: varchar("email", { length: 191 }),
    phone: varchar("phone", { length: 32 }),
    whatsappNumber: varchar("whatsapp_number", { length: 32 }),
    address: text("address"),
    employmentStatus: mysqlEnum("employment_status", EMPLOYEE_STATUSES)
      .notNull()
      .default("ACTIVE"),
    joiningDate: date("joining_date", { mode: "string" }).notNull(),
    exitDate: date("exit_date", { mode: "string" }),
    notes: text("notes"),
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
    uniqueIndex("uq_employees_public_id").on(table.publicId),
    uniqueIndex("uq_employees_code").on(table.employeeCode),
    uniqueIndex("uq_employees_linked_user").on(table.linkedUserId),
    index("idx_employees_status_name").on(
      table.employmentStatus,
      table.fullName,
    ),
  ],
);

/**
 * 20. employee_salary_revisions
 * Immutable effective-dated monthly salary history. Historical amounts are never overwritten.
 * Per Decision 5, salary revisions take effect from the 1st of a month (mid-month dates
 * take effect from the following month; no automatic pro-rata calculation).
 */
export const employeeSalaryRevisions = mysqlTable(
  "employee_salary_revisions",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    employeeId: bigint("employee_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    monthlySalaryPaise: bigint("monthly_salary_paise", {
      mode: "number",
    }).notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    revisionReason: varchar("revision_reason", { length: 300 }).notNull(),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_emp_sal_rev_public_id").on(table.publicId),
    uniqueIndex("uq_emp_sal_rev_emp_from").on(
      table.employeeId,
      table.effectiveFrom,
    ),
    index("idx_emp_sal_rev_emp_range").on(
      table.employeeId,
      table.effectiveFrom,
      table.effectiveTo,
    ),
  ],
);

/**
 * 21. salary_periods
 * Monthly salary accrual / payroll liability per employee.
 * Strictly accrual-only: creating or editing a period never creates a cash outflow.
 */
export const salaryPeriods = mysqlTable(
  "salary_periods",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    periodCode: varchar("period_code", { length: 24 }).notNull(),
    employeeId: bigint("employee_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    salaryYear: smallint("salary_year", { unsigned: true }).notNull(),
    salaryMonth: tinyint("salary_month", { unsigned: true }).notNull(),
    periodKey: char("period_key", { length: 7 }).notNull(),
    salaryRevisionId: bigint("salary_revision_id", {
      mode: "number",
      unsigned: true,
    }),
    baseRevisionSalaryPaise: bigint("base_revision_salary_paise", {
      mode: "number",
    }).notNull(),
    grossSalaryPaise: bigint("gross_salary_paise", {
      mode: "number",
    }).notNull(),
    grossAdjustmentReason: varchar("gross_adjustment_reason", { length: 300 }),
    deductionsPaise: bigint("deductions_paise", { mode: "number" })
      .notNull()
      .default(0),
    deductionReason: varchar("deduction_reason", { length: 300 }),
    netPayablePaise: bigint("net_payable_paise", { mode: "number" }).notNull(),
    notes: text("notes"),
    recordedByUserId: bigint("recorded_by_user_id", {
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
    foreignKey({
      name: "fk_salary_period_revision",
      columns: [table.salaryRevisionId],
      foreignColumns: [employeeSalaryRevisions.id],
    }).onDelete("restrict"),
    uniqueIndex("uq_salary_periods_public_id").on(table.publicId),
    uniqueIndex("uq_salary_periods_code").on(table.periodCode),
    uniqueIndex("uq_salary_periods_emp_period").on(
      table.employeeId,
      table.periodKey,
    ),
    index("idx_salary_periods_period_key").on(
      table.periodKey,
      table.employeeId,
    ),
  ],
);

/**
 * 22. salary_payments
 * Append-only actual salary cash disbursement ledger.
 * Synchronizes 1:1 with company_ledger_entries (never duplicated into company_expenses).
 */
export const salaryPayments = mysqlTable(
  "salary_payments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    paymentCode: varchar("payment_code", { length: 24 }).notNull(),
    employeeId: bigint("employee_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    salaryPeriodId: bigint("salary_period_id", {
      mode: "number",
      unsigned: true,
    }).references(() => salaryPeriods.id, { onDelete: "restrict" }),
    salaryYear: smallint("salary_year", { unsigned: true }).notNull(),
    salaryMonth: tinyint("salary_month", { unsigned: true }).notNull(),
    periodKey: char("period_key", { length: 7 }).notNull(),
    paymentKind: mysqlEnum("payment_kind", SALARY_PAYMENT_KINDS).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    paymentDate: date("payment_date", { mode: "string" }).notNull(),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    accountId: bigint("account_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    referenceNumber: varchar("reference_number", { length: 120 }),
    notes: text("notes"),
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
    uniqueIndex("uq_salary_payments_public_id").on(table.publicId),
    uniqueIndex("uq_salary_payments_code").on(table.paymentCode),
    index("idx_salary_payments_period_void").on(
      table.salaryPeriodId,
      table.voidedAt,
      table.paymentKind,
    ),
    index("idx_salary_payments_emp_period_void").on(
      table.employeeId,
      table.periodKey,
      table.voidedAt,
    ),
    index("idx_salary_payments_date_void").on(table.paymentDate, table.voidedAt),
    index("idx_salary_payments_account_date").on(
      table.accountId,
      table.paymentDate,
    ),
  ],
);

/**
 * 23. financial_attachments
 * Dedicated multi-attachment receipt & proof metadata table spanning all five
 * financial transaction types (PROJECT_PAYMENT, PROJECT_EXPENSE, COMPANY_EXPENSE,
 * OTHER_INCOME, SALARY_PAYMENT). Supports two-phase deletion reconciliation with
 * Cloudinary while preserving all historical Phase 4/5 single-column receipt fields.
 */
export const financialAttachments = mysqlTable(
  "financial_attachments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    transactionType: mysqlEnum(
      "transaction_type",
      ATTACHMENT_TRANSACTION_TYPES,
    ).notNull(),
    transactionId: bigint("transaction_id", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    transactionPublicId: char("transaction_public_id", { length: 26 }).notNull(),
    projectPublicId: char("project_public_id", { length: 26 }),
    originalFilename: varchar("original_filename", { length: 255 }).notNull(),
    cloudinaryPublicId: varchar("cloudinary_public_id", {
      length: 255,
    }).notNull(),
    secureUrl: varchar("secure_url", { length: 512 }).notNull(),
    resourceType: mysqlEnum(
      "resource_type",
      ATTACHMENT_RESOURCE_TYPES,
    ).notNull(),
    fileFormat: varchar("file_format", { length: 16 }).notNull(),
    mimeType: varchar("mime_type", { length: 64 }).notNull(),
    fileSizeBytes: int("file_size_bytes", { unsigned: true }).notNull(),
    uploadedByUserId: bigint("uploaded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    status: mysqlEnum("status", ATTACHMENT_STATUSES)
      .notNull()
      .default("ACTIVE"),
    deletedAt: timestamp("deleted_at", { mode: "date" }),
    deletedByUserId: bigint("deleted_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    deleteReason: varchar("delete_reason", { length: 500 }),
    deleteError: varchar("delete_error", { length: 500 }),
    deleteAttempts: smallint("delete_attempts", { unsigned: true })
      .notNull()
      .default(0),
    lastDeleteAttemptAt: timestamp("last_delete_attempt_at", { mode: "date" }),
  },
  (table) => [
    uniqueIndex("uq_fin_attachments_public_id").on(table.publicId),
    uniqueIndex("uq_fin_attachments_cloud_pid").on(table.cloudinaryPublicId),
    index("idx_fin_attachments_tx_status").on(
      table.transactionType,
      table.transactionId,
      table.status,
    ),
    index("idx_fin_attachments_tx_pub_status").on(
      table.transactionType,
      table.transactionPublicId,
      table.status,
    ),
    index("idx_fin_attachments_status_uploaded").on(
      table.status,
      table.uploadedAt,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Phase 7 — Website Portfolio, WhatsApp Sharing & Handovers (additive only)
// ---------------------------------------------------------------------------

/**
 * Approved-for-public portfolio snapshot. Intentionally has NO columns for
 * client identity, contacts, finance, internal notes, or credentials.
 * `project_id` is an optional internal convenience link (prefill only).
 */
export const portfolioProjects = mysqlTable(
  "portfolio_projects",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true }),
    slug: varchar("slug", { length: 120 }).notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    tagline: varchar("tagline", { length: 160 }),
    summary: text("summary").notNull(),
    industry: varchar("industry", { length: 100 }),
    publicClientLabel: varchar("public_client_label", { length: 160 }),
    services: json("services").$type<string[]>().notNull(),
    technologies: json("technologies").$type<string[]>().notNull(),
    projectUrl: varchar("project_url", { length: 512 }),
    completedOn: date("completed_on", { mode: "string" }),
    // Plain reference (no DB FK) to avoid a circular FK with portfolio_images.
    coverImageId: bigint("cover_image_id", { mode: "number", unsigned: true }),
    isFeatured: boolean("is_featured").notNull().default(false),
    displayOrder: int("display_order").notNull().default(0),
    status: mysqlEnum("status", PORTFOLIO_STATUSES).notNull().default("DRAFT"),
    clientApprovalConfirmed: boolean("client_approval_confirmed")
      .notNull()
      .default(false),
    approvalConfirmedByUserId: bigint("approval_confirmed_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    approvalConfirmedAt: timestamp("approval_confirmed_at", { mode: "date" }),
    publishedAt: timestamp("published_at", { mode: "date" }),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_portfolio_public_id").on(table.publicId),
    uniqueIndex("uq_portfolio_slug").on(table.slug),
    uniqueIndex("uq_portfolio_project_link").on(table.projectId),
    index("idx_portfolio_status_order").on(
      table.status,
      table.isFeatured,
      table.displayOrder,
    ),
    index("idx_portfolio_completed_on").on(table.completedOn),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: "fk_portfolio_project",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.approvalConfirmedByUserId],
      foreignColumns: [users.id],
      name: "fk_portfolio_approval_user",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdByUserId],
      foreignColumns: [users.id],
      name: "fk_portfolio_created_by",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.updatedByUserId],
      foreignColumns: [users.id],
      name: "fk_portfolio_updated_by",
    }).onDelete("set null"),
  ],
);

export const portfolioImages = mysqlTable(
  "portfolio_images",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    portfolioProjectId: bigint("portfolio_project_id", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    cloudinaryPublicId: varchar("cloudinary_public_id", {
      length: 255,
    }).notNull(),
    secureUrl: varchar("secure_url", { length: 512 }).notNull(),
    width: int("width", { unsigned: true }),
    height: int("height", { unsigned: true }),
    fileFormat: varchar("file_format", { length: 16 }).notNull(),
    fileSizeBytes: int("file_size_bytes", { unsigned: true }).notNull(),
    altText: varchar("alt_text", { length: 200 }),
    caption: varchar("caption", { length: 200 }),
    sortOrder: int("sort_order").notNull().default(0),
    status: mysqlEnum("status", ATTACHMENT_STATUSES).notNull().default("ACTIVE"),
    deleteError: varchar("delete_error", { length: 500 }),
    deleteAttempts: smallint("delete_attempts", { unsigned: true })
      .notNull()
      .default(0),
    lastDeleteAttemptAt: timestamp("last_delete_attempt_at", { mode: "date" }),
    uploadedByUserId: bigint("uploaded_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    uploadedAt: timestamp("uploaded_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    deletedAt: timestamp("deleted_at", { mode: "date" }),
  },
  (table) => [
    uniqueIndex("uq_pimg_public_id").on(table.publicId),
    uniqueIndex("uq_pimg_cloud_pid").on(table.cloudinaryPublicId),
    index("idx_pimg_entry_status_sort").on(
      table.portfolioProjectId,
      table.status,
      table.sortOrder,
    ),
    foreignKey({
      columns: [table.portfolioProjectId],
      foreignColumns: [portfolioProjects.id],
      name: "fk_pimg_portfolio",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.uploadedByUserId],
      foreignColumns: [users.id],
      name: "fk_pimg_uploaded_by",
    }).onDelete("set null"),
  ],
);

/**
 * Curated public share links. Only the SHA-256 hash of the token is stored;
 * the raw token/URL is shown once at creation or regeneration.
 */
export const portfolioShares = mysqlTable(
  "portfolio_shares",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    label: varchar("label", { length: 120 }),
    messageTemplate: mysqlEnum("message_template", PORTFOLIO_SHARE_TEMPLATES)
      .notNull()
      .default("SHORT"),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
    revokedByUserId: bigint("revoked_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    regeneratedCount: smallint("regenerated_count", { unsigned: true })
      .notNull()
      .default(0),
    tokenRotatedAt: timestamp("token_rotated_at", { mode: "date" }),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_pshare_public_id").on(table.publicId),
    uniqueIndex("uq_pshare_token_hash").on(table.tokenHash),
    index("idx_pshare_created").on(table.createdAt),
    foreignKey({
      columns: [table.revokedByUserId],
      foreignColumns: [users.id],
      name: "fk_pshare_revoked_by",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdByUserId],
      foreignColumns: [users.id],
      name: "fk_pshare_created_by",
    }).onDelete("set null"),
  ],
);

export const portfolioShareItems = mysqlTable(
  "portfolio_share_items",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    shareId: bigint("share_id", { mode: "number", unsigned: true }).notNull(),
    portfolioProjectId: bigint("portfolio_project_id", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    sortOrder: int("sort_order").notNull().default(0),
  },
  (table) => [
    uniqueIndex("uq_pshare_items_pair").on(
      table.shareId,
      table.portfolioProjectId,
    ),
    index("idx_pshare_items_portfolio").on(table.portfolioProjectId),
    foreignKey({
      columns: [table.shareId],
      foreignColumns: [portfolioShares.id],
      name: "fk_pshare_items_share",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.portfolioProjectId],
      foreignColumns: [portfolioProjects.id],
      name: "fk_pshare_items_portfolio",
    }).onDelete("restrict"),
  ],
);

/**
 * One internal handover record per project. Holds NO secrets: credentials are
 * referenced by id through handover_items only.
 */
export const projectHandovers = mysqlTable(
  "project_handovers",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true }).notNull(),
    status: mysqlEnum("status", HANDOVER_STATUSES)
      .notNull()
      .default("NOT_STARTED"),
    hostingProvider: varchar("hosting_provider", { length: 120 }),
    hostingNotes: text("hosting_notes"),
    domainName: varchar("domain_name", { length: 190 }),
    domainRegistrar: varchar("domain_registrar", { length: 120 }),
    domainExpiresOn: date("domain_expires_on", { mode: "string" }),
    dnsNotes: text("dns_notes"),
    trainingStatus: mysqlEnum("training_status", HANDOVER_TRAINING_STATUSES)
      .notNull()
      .default("PENDING"),
    trainingDate: date("training_date", { mode: "string" }),
    trainerName: varchar("trainer_name", { length: 120 }),
    trainingNotes: text("training_notes"),
    handoverNotes: text("handover_notes"),
    clientAcceptanceNote: varchar("client_acceptance_note", { length: 500 }),
    clientAcceptedOn: date("client_accepted_on", { mode: "string" }),
    completedAt: timestamp("completed_at", { mode: "date" }),
    completedByUserId: bigint("completed_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    reopenedCount: smallint("reopened_count", { unsigned: true })
      .notNull()
      .default(0),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    updatedByUserId: bigint("updated_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_handover_public_id").on(table.publicId),
    uniqueIndex("uq_handover_project").on(table.projectId),
    index("idx_handover_status_updated").on(table.status, table.updatedAt),
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: "fk_handover_project",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.completedByUserId],
      foreignColumns: [users.id],
      name: "fk_handover_completed_by",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdByUserId],
      foreignColumns: [users.id],
      name: "fk_handover_created_by",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.updatedByUserId],
      foreignColumns: [users.id],
      name: "fk_handover_updated_by",
    }).onDelete("set null"),
  ],
);

export const handoverItems = mysqlTable(
  "handover_items",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    handoverId: bigint("handover_id", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    itemType: mysqlEnum("item_type", HANDOVER_ITEM_TYPES).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: varchar("description", { length: 1000 }),
    linkUrl: varchar("link_url", { length: 512 }),
    // Reference only. Never join to credential_fields from handover code.
    credentialId: bigint("credential_id", { mode: "number", unsigned: true }),
    assignedUserId: bigint("assigned_user_id", {
      mode: "number",
      unsigned: true,
    }),
    dueDate: date("due_date", { mode: "string" }),
    isRequired: boolean("is_required").notNull().default(true),
    isDone: boolean("is_done").notNull().default(false),
    doneAt: timestamp("done_at", { mode: "date" }),
    doneByUserId: bigint("done_by_user_id", { mode: "number", unsigned: true }),
    deliveredToClient: boolean("delivered_to_client").notNull().default(false),
    deliveredOn: date("delivered_on", { mode: "string" }),
    sortOrder: int("sort_order").notNull().default(0),
    createdByUserId: bigint("created_by_user_id", {
      mode: "number",
      unsigned: true,
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_handover_items_public_id").on(table.publicId),
    index("idx_handover_items_list").on(
      table.handoverId,
      table.itemType,
      table.sortOrder,
    ),
    index("idx_handover_items_credential").on(table.credentialId),
    foreignKey({
      columns: [table.handoverId],
      foreignColumns: [projectHandovers.id],
      name: "fk_handover_items_handover",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.credentialId],
      foreignColumns: [credentials.id],
      name: "fk_handover_items_credential",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.assignedUserId],
      foreignColumns: [users.id],
      name: "fk_handover_items_assignee",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.doneByUserId],
      foreignColumns: [users.id],
      name: "fk_handover_items_done_by",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdByUserId],
      foreignColumns: [users.id],
      name: "fk_handover_items_created_by",
    }).onDelete("set null"),
  ],
);

export type PortfolioProjectRecord = typeof portfolioProjects.$inferSelect;
export type NewPortfolioProjectRecord = typeof portfolioProjects.$inferInsert;
export type PortfolioImageRecord = typeof portfolioImages.$inferSelect;
export type NewPortfolioImageRecord = typeof portfolioImages.$inferInsert;
export type PortfolioShareRecord = typeof portfolioShares.$inferSelect;
export type NewPortfolioShareRecord = typeof portfolioShares.$inferInsert;
export type PortfolioShareItemRecord = typeof portfolioShareItems.$inferSelect;
export type ProjectHandoverRecord = typeof projectHandovers.$inferSelect;
export type NewProjectHandoverRecord = typeof projectHandovers.$inferInsert;
export type HandoverItemRecord = typeof handoverItems.$inferSelect;
export type NewHandoverItemRecord = typeof handoverItems.$inferInsert;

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
export type FinancialAccountRecord = typeof financialAccounts.$inferSelect;
export type NewFinancialAccountRecord = typeof financialAccounts.$inferInsert;
export type ProjectPaymentRecord = typeof projectPayments.$inferSelect;
export type NewProjectPaymentRecord = typeof projectPayments.$inferInsert;
export type ProjectExpenseRecord = typeof projectExpenses.$inferSelect;
export type NewProjectExpenseRecord = typeof projectExpenses.$inferInsert;
export type ProjectPaymentRefundRecord =
  typeof projectPaymentRefunds.$inferSelect;
export type NewProjectPaymentRefundRecord =
  typeof projectPaymentRefunds.$inferInsert;
export type CompanyLedgerEntryRecord = typeof companyLedgerEntries.$inferSelect;
export type NewCompanyLedgerEntryRecord =
  typeof companyLedgerEntries.$inferInsert;
export type CompanyExpenseRecord = typeof companyExpenses.$inferSelect;
export type NewCompanyExpenseRecord = typeof companyExpenses.$inferInsert;
export type CompanyOtherIncomeRecord = typeof companyOtherIncomes.$inferSelect;
export type NewCompanyOtherIncomeRecord =
  typeof companyOtherIncomes.$inferInsert;
export type AccountTransferRecord = typeof accountTransfers.$inferSelect;
export type NewAccountTransferRecord = typeof accountTransfers.$inferInsert;
export type EmployeeRecord = typeof employees.$inferSelect;
export type NewEmployeeRecord = typeof employees.$inferInsert;
export type EmployeeSalaryRevisionRecord =
  typeof employeeSalaryRevisions.$inferSelect;
export type NewEmployeeSalaryRevisionRecord =
  typeof employeeSalaryRevisions.$inferInsert;
export type SalaryPeriodRecord = typeof salaryPeriods.$inferSelect;
export type NewSalaryPeriodRecord = typeof salaryPeriods.$inferInsert;
export type SalaryPaymentRecord = typeof salaryPayments.$inferSelect;
export type NewSalaryPaymentRecord = typeof salaryPayments.$inferInsert;
export type FinancialAttachmentRecord = typeof financialAttachments.$inferSelect;
export type NewFinancialAttachmentRecord =
  typeof financialAttachments.$inferInsert;
