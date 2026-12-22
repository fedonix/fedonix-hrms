import { count, eq } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb, type AppDatabase } from "@/db";
import { systemSettings, users, type UserRole } from "@/db/schema";
import { bootstrapUsersSchema } from "@/lib/validators/auth";
import { AUDIT_ACTIONS, writeAuditLog } from "@/server/audit";
import { hashPassword } from "@/server/auth/password";

export const SETTING_KEYS = {
  BOOTSTRAP_STATE: "bootstrap_state",
  COMPANY_OPENING_BALANCE: "company_opening_balance",
  SECURITY_POLICY: "security_policy",
} as const;

export interface BootstrapInputAccount {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
}

export interface BootstrapStore {
  runInTransaction<T>(fn: (tx: BootstrapTxStore) => Promise<T>): Promise<T>;
}

export interface BootstrapTxStore {
  getExistingUserCount(): Promise<number>;
  isBootstrapMarkedInitialized(): Promise<boolean>;
  insertUsers(
    records: Array<{
      publicId: string;
      username: string;
      displayName: string;
      passwordHash: string;
      role: UserRole;
      isActive: boolean;
    }>,
  ): Promise<Array<{ id: number; publicId: string; username: string; role: UserRole }>>;
  insertSystemSetting(record: {
    publicId: string;
    settingKey: string;
    settingValueJson: Record<string, unknown>;
    description: string;
    updatedByUserId: number | null;
  }): Promise<void>;
  writeBootstrapAudit(input: {
    actorUserId: number | null;
    actorUsername: string;
    actorRole: UserRole;
    usernames: string[];
  }): Promise<void>;
}

export function createDrizzleBootstrapStore(
  dbOverride?: AppDatabase,
): BootstrapStore {
  const db = dbOverride ?? getDb();

  return {
    async runInTransaction(fn) {
      return db.transaction(async (tx) => {
        const txStore: BootstrapTxStore = {
          async getExistingUserCount() {
            const rows = await tx.select({ total: count() }).from(users);
            return Number(rows[0]?.total ?? 0);
          },
          async isBootstrapMarkedInitialized() {
            const rows = await tx
              .select({ val: systemSettings.settingValueJson })
              .from(systemSettings)
              .where(eq(systemSettings.settingKey, SETTING_KEYS.BOOTSTRAP_STATE))
              .limit(1);
            return rows[0]?.val?.initialized === true;
          },
          async insertUsers(records) {
            const inserted: Array<{
              id: number;
              publicId: string;
              username: string;
              role: UserRole;
            }> = [];
            for (const rec of records) {
              const [result] = await tx.insert(users).values(rec);
              inserted.push({
                id: Number(result.insertId),
                publicId: rec.publicId,
                username: rec.username,
                role: rec.role,
              });
            }
            return inserted;
          },
          async insertSystemSetting(record) {
            await tx.insert(systemSettings).values(record);
          },
          async writeBootstrapAudit(input) {
            await writeAuditLog(
              {
                actorUserId: input.actorUserId,
                actorUsername: input.actorUsername,
                actorRole: input.actorRole,
                action: AUDIT_ACTIONS.SYSTEM_BOOTSTRAP_COMPLETED,
                entityType: "SYSTEM",
                entityId: "initial-bootstrap",
                metadata: {
                  accountCount: input.usernames.length,
                  usernames: input.usernames,
                },
                ipAddress: "cli-bootstrap",
                userAgent: "fedonix-bootstrap-cli",
              },
              tx,
            );
          },
        };
        return fn(txStore);
      });
    },
  };
}

export type BootstrapResult =
  | {
      ok: true;
      createdCount: number;
      superAdminUsername: string;
      memberUsernames: string[];
    }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "ALREADY_INITIALIZED";
      message: string;
    };

/**
 * Secure one-time 6-account bootstrap (1 SUPER_ADMIN + 5 MEMBER).
 * - Validates input strictly (6 accounts, 1 SUPER_ADMIN, 5 MEMBER, unique usernames, strong passwords).
 * - Rejects duplicate execution safely if any user exists or bootstrap_state is already initialized.
 * - Hashes every password with Argon2id (never persists plaintext).
 * - Creates all 6 accounts, default settings, and bootstrap audit event transactionally.
 */
export async function executeInitialBootstrap(
  rawAccounts: unknown,
  storeOverride?: BootstrapStore,
): Promise<BootstrapResult> {
  const parsed = bootstrapUsersSchema.safeParse(rawAccounts);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message).join(" ");
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: details,
    };
  }

  const validAccounts = parsed.data;

  // Pre-hash passwords with Argon2id before opening DB transaction so lock hold time stays minimal
  const preparedRecords = await Promise.all(
    validAccounts.map(async (account) => ({
      publicId: ulid(),
      username: account.username,
      displayName: account.displayName,
      passwordHash: await hashPassword(account.password),
      role: account.role,
      isActive: true,
    })),
  );

  const store = storeOverride ?? createDrizzleBootstrapStore();

  return store.runInTransaction(async (tx) => {
    const [existingUsers, alreadyMarked] = await Promise.all([
      tx.getExistingUserCount(),
      tx.isBootstrapMarkedInitialized(),
    ]);

    if (existingUsers > 0 || alreadyMarked) {
      return {
        ok: false,
        code: "ALREADY_INITIALIZED" as const,
        message:
          "Bootstrap rejected: application is already initialized. Use Super Admin user management inside /settings to manage accounts.",
      };
    }

    const created = await tx.insertUsers(preparedRecords);
    const superAdmin = created.find((u) => u.role === "SUPER_ADMIN");
    if (!superAdmin) {
      throw new Error("Bootstrap invariant failed: SUPER_ADMIN not created.");
    }

    const nowIso = new Date().toISOString();

    await tx.insertSystemSetting({
      publicId: ulid(),
      settingKey: SETTING_KEYS.BOOTSTRAP_STATE,
      settingValueJson: {
        initialized: true,
        initializedAt: nowIso,
        initialAccountCount: created.length,
      },
      description: "One-time 6-account bootstrap completion marker.",
      updatedByUserId: superAdmin.id,
    });

    await tx.insertSystemSetting({
      publicId: ulid(),
      settingKey: SETTING_KEYS.COMPANY_OPENING_BALANCE,
      settingValueJson: {
        amountPaise: 0,
        currency: "INR",
        effectiveDate: nowIso.slice(0, 10),
        description: "Initial company opening cash balance (configure before financial recording).",
        countsAsRevenue: false,
        countsAsProjectIncome: false,
      },
      description:
        "Opening company cash balance baseline. Excluded from revenue and project income.",
      updatedByUserId: superAdmin.id,
    });

    await tx.insertSystemSetting({
      publicId: ulid(),
      settingKey: SETTING_KEYS.SECURITY_POLICY,
      settingValueJson: {
        authMode: "username_password_only",
        passwordAlgorithm: "argon2id",
        minPasswordLength: 12,
        publicRegistrationEnabled: false,
        twoFactorEnabled: false,
      },
      description: "Approved FEDONIX authentication and security policy.",
      updatedByUserId: superAdmin.id,
    });

    await tx.writeBootstrapAudit({
      actorUserId: superAdmin.id,
      actorUsername: superAdmin.username,
      actorRole: superAdmin.role,
      usernames: created.map((u) => u.username),
    });

    return {
      ok: true as const,
      createdCount: created.length,
      superAdminUsername: superAdmin.username,
      memberUsernames: created
        .filter((u) => u.role === "MEMBER")
        .map((u) => u.username),
    };
  });
}
