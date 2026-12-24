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

export const SIMPLIFIED_USER_ROLES = ["SUPER_ADMIN", "MEMBER"] as const;
export type SimplifiedUserRole = (typeof SIMPLIFIED_USER_ROLES)[number];

export const SIMPLIFIED_PROJECT_STATUSES = [
  "PLANNING",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
  "ARCHIVED",
] as const;
export type SimplifiedProjectStatus =
  (typeof SIMPLIFIED_PROJECT_STATUSES)[number];

/**
 * 1. users
 * Six internal accounts: 1 SUPER_ADMIN + 5 MEMBER.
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
    role: mysqlEnum("role", SIMPLIFIED_USER_ROLES).notNull().default("MEMBER"),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { mode: "date" }),
    deactivatedAt: timestamp("deactivated_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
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
 * Opaque HMAC-SHA256 session tokens stored hashed.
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
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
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
 * 3. projects
 * Direct projects without a separate Clients module.
 * All monetary amounts stored as integer paise.
 */
export const projects = mysqlTable(
  "projects",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    status: mysqlEnum("status", SIMPLIFIED_PROJECT_STATUSES)
      .notNull()
      .default("ACTIVE"),
    startDate: date("start_date", { mode: "string" }),
    completionDate: date("completion_date", { mode: "string" }),
    description: text("description"),
    websiteUrl: varchar("website_url", { length: 500 }),
    bdaExecutiveName: varchar("bda_executive_name", { length: 120 }),
    contractAmountPaise: bigint("contract_amount_paise", {
      mode: "number",
      unsigned: true,
    })
      .notNull()
      .default(0),
    createdByUserId: bigint("created_by_user_id", {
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
    index("idx_projects_status_created").on(table.status, table.createdAt),
  ],
);

/**
 * 4. project_custom_fields
 * Dynamic name/value fields attached directly to a project.
 */
export const projectCustomFields = mysqlTable(
  "project_custom_fields",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    fieldName: varchar("field_name", { length: 120 }).notNull(),
    fieldValue: text("field_value").notNull(),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_pcf_public_id").on(table.publicId),
    index("idx_pcf_project_sort").on(table.projectId, table.sortOrder),
  ],
);

/**
 * 5. credentials
 * Belongs directly to a project.
 */
export const credentials = mysqlTable(
  "credentials",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    loginUrl: varchar("login_url", { length: 500 }),
    createdByUserId: bigint("created_by_user_id", {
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
    index("idx_credentials_project").on(table.projectId),
  ],
);

/**
 * 6. credential_fields
 * Dynamic name/value fields. Sensitive values are AES-256-GCM encrypted
 * server-side using CREDENTIAL_ENCRYPTION_KEY.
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
    fieldName: varchar("field_name", { length: 120 }).notNull(),
    isSensitive: boolean("is_sensitive").notNull().default(false),
    plainValue: text("plain_value"),
    encryptedValue: text("encrypted_value"),
    iv: varchar("iv", { length: 32 }),
    authTag: varchar("auth_tag", { length: 32 }),
    keyVersion: smallint("key_version", { unsigned: true })
      .notNull()
      .default(1),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex("uq_cf_public_id").on(table.publicId),
    index("idx_cf_credential_sort").on(table.credentialId, table.sortOrder),
  ],
);

/**
 * 7. project_payments
 * Payments received for a project (integer paise).
 * Automatically aggregated into Company Finance without duplicate ledger entries.
 */
export const projectPayments = mysqlTable(
  "project_payments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    amountPaise: bigint("amount_paise", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    paymentDate: date("payment_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }),
    paymentMethod: varchar("payment_method", { length: 40 }),
    referenceNumber: varchar("reference_number", { length: 120 }),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    createdByUserId: bigint("created_by_user_id", {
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
    uniqueIndex("uq_pp_public_id").on(table.publicId),
    uniqueIndex("uq_pp_idempotency").on(table.projectId, table.idempotencyKey),
    index("idx_pp_project_date").on(table.projectId, table.paymentDate),
    index("idx_pp_date").on(table.paymentDate),
  ],
);

/**
 * 8. project_expenses
 * Expenses incurred for a project (integer paise), including Commission entries.
 */
export const projectExpenses = mysqlTable(
  "project_expenses",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 80 }).notNull(),
    amountPaise: bigint("amount_paise", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    recipient: varchar("recipient", { length: 160 }),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    createdByUserId: bigint("created_by_user_id", {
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
    uniqueIndex("uq_pe_public_id").on(table.publicId),
    uniqueIndex("uq_pe_idempotency").on(table.projectId, table.idempotencyKey),
    index("idx_pe_project_date").on(table.projectId, table.expenseDate),
    index("idx_pe_date_category").on(table.expenseDate, table.category),
  ],
);

/**
 * 9. company_expense_categories
 * Default + user-added categories for Company Finance expenses.
 */
export const companyExpenseCategories = mysqlTable(
  "company_expense_categories",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_cec_public_id").on(table.publicId),
    uniqueIndex("uq_cec_name").on(table.name),
  ],
);

/**
 * 10. company_expenses
 * Company-wide expenses (Salary, Office rent, Electricity, etc.) in integer paise.
 * No Cloudinary/file attachment columns.
 */
export const companyExpenses = mysqlTable(
  "company_expenses",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    categoryId: bigint("category_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => companyExpenseCategories.id, { onDelete: "restrict" }),
    amountPaise: bigint("amount_paise", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    employeeName: varchar("employee_name", { length: 120 }),
    salaryMonth: char("salary_month", { length: 7 }),
    notes: text("notes"),
    customFieldsJson: json("custom_fields_json").$type<
      Array<{ name: string; value: string }> | null
    >(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    createdByUserId: bigint("created_by_user_id", {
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
    uniqueIndex("uq_ce_public_id").on(table.publicId),
    uniqueIndex("uq_ce_idempotency").on(table.idempotencyKey),
    index("idx_ce_date_cat").on(table.expenseDate, table.categoryId),
  ],
);

/**
 * 10b. company_incomes
 * Non-project / general company income (consulting, grants, refunds, investments, etc.) in integer paise.
 */
export const companyIncomes = mysqlTable(
  "company_incomes",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    sourceName: varchar("source_name", { length: 120 }).notNull(),
    amountPaise: bigint("amount_paise", {
      mode: "number",
      unsigned: true,
    }).notNull(),
    incomeDate: date("income_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    createdByUserId: bigint("created_by_user_id", {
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
    uniqueIndex("uq_ci_public_id").on(table.publicId),
    uniqueIndex("uq_ci_idempotency").on(table.idempotencyKey),
    index("idx_ci_date").on(table.incomeDate),
  ],
);

/**
 * 11. audit_logs
 * Streamlined append-only audit trail.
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
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    metadataJson: json("metadata_json").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_audit_logs_public_id").on(table.publicId),
    index("idx_audit_created").on(table.createdAt),
    index("idx_audit_entity").on(table.entityType, table.entityId),
  ],
);

/**
 * 12. system_settings
 * Minimal key-value application configuration.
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
