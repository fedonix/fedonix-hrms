import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  index,
  json,
  mysqlEnum,
  mysqlTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const USER_ROLES = ["SUPER_ADMIN", "MEMBER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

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

export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;
export type SessionRecord = typeof sessions.$inferSelect;
export type AuditLogRecord = typeof auditLogs.$inferSelect;
export type SystemSettingRecord = typeof systemSettings.$inferSelect;
