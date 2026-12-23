import { ulid } from "ulid";
import { getDb, type AppDatabase } from "@/db";
import { auditLogs, type UserRole } from "@/db/schema";

export const AUDIT_ACTIONS = {
  // Phase 1 – Authentication, Users, Bootstrap & Settings
  AUTH_LOGIN_SUCCESS: "AUTH_LOGIN_SUCCESS",
  AUTH_LOGIN_FAILED: "AUTH_LOGIN_FAILED",
  AUTH_LOGIN_RATE_LIMITED: "AUTH_LOGIN_RATE_LIMITED",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  USER_CREATED: "USER_CREATED",
  USER_DEACTIVATED: "USER_DEACTIVATED",
  USER_REACTIVATED: "USER_REACTIVATED",
  USER_ROLE_CHANGED: "USER_ROLE_CHANGED",
  USER_PASSWORD_CHANGED: "USER_PASSWORD_CHANGED",
  SYSTEM_BOOTSTRAP_COMPLETED: "SYSTEM_BOOTSTRAP_COMPLETED",
  SYSTEM_SETTING_UPDATED: "SYSTEM_SETTING_UPDATED",
  CLOUDINARY_UPLOAD_SIGNED: "CLOUDINARY_UPLOAD_SIGNED",

  // Phase 2 – Clients, Projects & Team Assignments
  CLIENT_CREATED: "CLIENT_CREATED",
  CLIENT_UPDATED: "CLIENT_UPDATED",
  CLIENT_ARCHIVED: "CLIENT_ARCHIVED",
  CLIENT_RESTORED: "CLIENT_RESTORED",
  PROJECT_CREATED: "PROJECT_CREATED",
  PROJECT_UPDATED: "PROJECT_UPDATED",
  PROJECT_STATUS_CHANGED: "PROJECT_STATUS_CHANGED",
  PROJECT_TEAM_UPDATED: "PROJECT_TEAM_UPDATED",
  PROJECT_NOTES_UPDATED: "PROJECT_NOTES_UPDATED",
  PROJECT_ARCHIVED: "PROJECT_ARCHIVED",
  PROJECT_RESTORED: "PROJECT_RESTORED",

  // Phase 3 – Credential Vault
  CREDENTIAL_CREATED: "CREDENTIAL_CREATED",
  CREDENTIAL_UPDATED: "CREDENTIAL_UPDATED",
  CREDENTIAL_REVEALED: "CREDENTIAL_REVEALED",
  CREDENTIAL_COPIED: "CREDENTIAL_COPIED",
  CREDENTIAL_ARCHIVED: "CREDENTIAL_ARCHIVED",
  CREDENTIAL_RESTORED: "CREDENTIAL_RESTORED",
  CREDENTIAL_KEY_ROTATED: "CREDENTIAL_KEY_ROTATED",
  CREDENTIAL_ACCESS_RATE_LIMITED: "CREDENTIAL_ACCESS_RATE_LIMITED",
  CREDENTIAL_ACCESS_FAILED: "CREDENTIAL_ACCESS_FAILED",

  // Phase 4 – Project Finance
  PROJECT_CONTRACT_UPDATED: "PROJECT_CONTRACT_UPDATED",
  PAYMENT_CREATED: "PAYMENT_CREATED",
  PAYMENT_VOIDED: "PAYMENT_VOIDED",
  EXPENSE_CREATED: "EXPENSE_CREATED",
  EXPENSE_VOIDED: "EXPENSE_VOIDED",

  // Future Phases – Reserved canonical event types
  CREDENTIAL_DELETED: "CREDENTIAL_DELETED",
  SALARY_PAYMENT_CREATED: "SALARY_PAYMENT_CREATED",
  SALARY_PAYMENT_VOIDED: "SALARY_PAYMENT_VOIDED",
  PROJECT_DELETED: "PROJECT_DELETED",
  HANDOVER_GENERATED: "HANDOVER_GENERATED",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|apikey|api_key|cipher|encrypted|plain_?value|authorization|cookie|private_?key|pdf_?password|hash|recovery_?(?:code|email|phone|value)|passphrase|license_?key|access_?key|ssh_?key|(^|_)otp($|_)|totp|(^|_)pin($|_)|(^|_)dek($|_)|(^|_)kek($|_)|master_?key|nonce|auth_?tag|field_?value|custom_?value|credential_?value|^notes$|internal_?notes|note_?(?:text|body|value)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[REDACTED_DEPTH]";
  if (value === null || value === undefined) return null;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        clean[key] = "[REDACTED]";
      } else {
        clean[key] = sanitizeValue(val, depth + 1);
      }
    }
    return clean;
  }
  return String(value);
}

/**
 * Strips any secret-like keys recursively before persisting audit metadata.
 */
export function scrubAuditMetadata(
  metadata?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!metadata) return null;
  return sanitizeValue(metadata, 0) as Record<string, unknown>;
}

export interface AuditLogInput {
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: UserRole | string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  projectPublicId?: string | null;
  credentialPublicId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const ALLOWED_CREDENTIAL_AUDIT_KEYS = new Set([
  "credentialCode",
  "credentialName",
  "platform",
  "category",
  "clientPublicId",
  "clientCode",
  "projectPublicId",
  "credentialStatus",
  "fieldPublicId",
  "fieldLabel",
  "fieldScope",
  "fieldType",
  "hasPassword",
  "customFieldCount",
  "secretFieldCount",
  "kekKeyVersion",
  "previousKeyVersion",
  "newKeyVersion",
  "rotationMode",
  "recordVersion",
  "handoverEligible",
  "changedMetadataFields",
  "addedFieldLabels",
  "updatedFieldLabels",
  "removedFieldLabels",
  "recentCount",
  "limit",
  "windowMinutes",
  "failureCode",
]);

/**
 * Strict allowlist filter for credential audit metadata.
 * Ensures only safe structural metadata is ever accepted, in addition to
 * recursive sensitive-key scrubbing.
 */
export function buildSafeCredentialAuditMetadata(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (ALLOWED_CREDENTIAL_AUDIT_KEYS.has(key) && value !== undefined) {
      filtered[key] = value;
    }
  }
  return scrubAuditMetadata(filtered) ?? {};
}

const ALLOWED_FINANCE_AUDIT_KEYS = new Set([
  "projectCode",
  "paymentCode",
  "expenseCode",
  "paymentType",
  "paymentMethod",
  "category",
  "amountPaise",
  "previousContractAmountPaise",
  "newContractAmountPaise",
  "deltaPaise",
  "paymentDate",
  "expenseDate",
  "vendorName",
  "hasReference",
  "hasDescription",
  "hasReceipt",
  "hasNotes",
  "voidReason",
]);

/**
 * Strict allowlist filter for Project Finance audit metadata.
 * Ensures only safe structural financial metadata is persisted, while
 * recursively scrubbing any secret-like keys.
 */
export function buildSafeFinanceAuditMetadata(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (ALLOWED_FINANCE_AUDIT_KEYS.has(key) && value !== undefined) {
      filtered[key] = value;
    }
  }
  return scrubAuditMetadata(filtered) ?? {};
}

export type AuditDbExecutor = Pick<AppDatabase, "insert">;

/**
 * Append-only audit writer. No update or delete helpers exist by design.
 */
export async function writeAuditLog(
  input: AuditLogInput,
  dbExecutor?: AuditDbExecutor,
): Promise<string> {
  const executor = dbExecutor ?? getDb();
  const publicId = ulid();

  await executor.insert(auditLogs).values({
    publicId,
    actorUserId: input.actorUserId ?? null,
    actorUsername: input.actorUsername
      ? input.actorUsername.slice(0, 64)
      : null,
    actorRole: input.actorRole ? String(input.actorRole).slice(0, 32) : null,
    action: input.action,
    entityType: input.entityType.slice(0, 64),
    entityId: input.entityId ? input.entityId.slice(0, 64) : null,
    projectPublicId: input.projectPublicId
      ? input.projectPublicId.slice(0, 26)
      : null,
    credentialPublicId: input.credentialPublicId
      ? input.credentialPublicId.slice(0, 26)
      : null,
    metadataJson: scrubAuditMetadata(input.metadata),
    ipAddress: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
    userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
  });

  return publicId;
}
