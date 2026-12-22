import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, systemSettings, users, type UserRole } from "@/db/schema";
import { getCloudinaryConfig, isDatabaseConfigured } from "@/lib/env";
import {
  requireMemberAccess,
  requireSuperAdmin,
} from "@/server/auth/guards";
import { SETTING_KEYS } from "@/server/bootstrap";

export interface OpeningBalanceSetting {
  amountPaise: number;
  currency: "INR";
  effectiveDate: string;
  description: string;
  countsAsRevenue: false;
  countsAsProjectIncome: false;
}

export const DEFAULT_OPENING_BALANCE: OpeningBalanceSetting = {
  amountPaise: 0,
  currency: "INR",
  effectiveDate: new Date().toISOString().slice(0, 10),
  description: "Opening cash balance not yet configured.",
  countsAsRevenue: false,
  countsAsProjectIncome: false,
};

export async function getOpeningBalanceSetting(): Promise<OpeningBalanceSetting> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) {
    return DEFAULT_OPENING_BALANCE;
  }

  const db = getDb();
  const rows = await db
    .select({ val: systemSettings.settingValueJson })
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, SETTING_KEYS.COMPANY_OPENING_BALANCE))
    .limit(1);

  const val = rows[0]?.val;
  if (!val) return DEFAULT_OPENING_BALANCE;

  return {
    amountPaise:
      typeof val.amountPaise === "number" && Number.isFinite(val.amountPaise)
        ? val.amountPaise
        : 0,
    currency: "INR",
    effectiveDate:
      typeof val.effectiveDate === "string"
        ? val.effectiveDate
        : DEFAULT_OPENING_BALANCE.effectiveDate,
    description:
      typeof val.description === "string"
        ? val.description
        : DEFAULT_OPENING_BALANCE.description,
    countsAsRevenue: false,
    countsAsProjectIncome: false,
  };
}

export interface ManagedUserDto {
  publicId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export async function listManagedUsers(): Promise<ManagedUserDto[]> {
  await requireSuperAdmin();
  if (!isDatabaseConfigured()) {
    return [];
  }

  const db = getDb();
  const rows = await db
    .select({
      publicId: users.publicId,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.role), users.username);

  return rows.map((row) => ({
    publicId: row.publicId,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export interface AuditLogDto {
  publicId: string;
  actorUsername: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export async function listRecentAuditLogs(limit = 50): Promise<AuditLogDto[]> {
  await requireMemberAccess();
  if (!isDatabaseConfigured()) {
    return [];
  }

  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const db = getDb();
  const rows = await db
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
    .orderBy(desc(auditLogs.createdAt))
    .limit(safeLimit);

  return rows.map((row) => ({
    publicId: row.publicId,
    actorUsername: row.actorUsername,
    actorRole: row.actorRole,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    metadata: row.metadataJson,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getFoundationSystemStatus() {
  await requireMemberAccess();
  return {
    databaseConfigured: isDatabaseConfigured(),
    cloudinaryConfigured: getCloudinaryConfig() !== null,
  };
}
