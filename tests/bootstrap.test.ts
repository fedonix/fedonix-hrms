import { describe, expect, it } from "vitest";
import {
  executeInitialBootstrap,
  SETTING_KEYS,
  type BootstrapStore,
} from "@/server/bootstrap";
import type { UserRole } from "@/db/schema";

function buildValidSixAccounts() {
  return [
    {
      username: "admin.primary",
      displayName: "Primary Super Admin",
      password: "SuperAdmin#2026Secure!",
      role: "SUPER_ADMIN" as UserRole,
    },
    {
      username: "member.one",
      displayName: "Member One",
      password: "MemberOne#2026Secure!",
      role: "MEMBER" as UserRole,
    },
    {
      username: "member.two",
      displayName: "Member Two",
      password: "MemberTwo#2026Secure!",
      role: "MEMBER" as UserRole,
    },
    {
      username: "member.three",
      displayName: "Member Three",
      password: "MemberThree#2026Secure!",
      role: "MEMBER" as UserRole,
    },
    {
      username: "member.four",
      displayName: "Member Four",
      password: "MemberFour#2026Secure!",
      role: "MEMBER" as UserRole,
    },
    {
      username: "member.five",
      displayName: "Member Five",
      password: "MemberFive#2026Secure!",
      role: "MEMBER" as UserRole,
    },
  ];
}

function createInMemoryBootstrapStore() {
  const persistedUsers: Array<{
    id: number;
    publicId: string;
    username: string;
    displayName: string;
    passwordHash: string;
    role: UserRole;
    isActive: boolean;
  }> = [];
  const persistedSettings = new Map<string, Record<string, unknown>>();
  const audits: Array<{ actorUsername: string; usernames: string[] }> = [];

  const store: BootstrapStore = {
    async runInTransaction(fn) {
      return fn({
        async getExistingUserCount() {
          return persistedUsers.length;
        },
        async isBootstrapMarkedInitialized() {
          return persistedSettings.get(SETTING_KEYS.BOOTSTRAP_STATE)?.initialized === true;
        },
        async insertUsers(records) {
          return records.map((rec) => {
            const id = persistedUsers.length + 1;
            persistedUsers.push({ id, ...rec });
            return {
              id,
              publicId: rec.publicId,
              username: rec.username,
              role: rec.role,
            };
          });
        },
        async insertSystemSetting(record) {
          persistedSettings.set(record.settingKey, record.settingValueJson);
        },
        async writeBootstrapAudit(input) {
          audits.push({
            actorUsername: input.actorUsername,
            usernames: input.usernames,
          });
        },
      });
    },
  };

  return { store, persistedUsers, persistedSettings, audits };
}

describe("One-Time Six-Account Bootstrap", () => {
  it("succeeds on first execution, hashes all passwords with Argon2id, initializes settings, and rejects second execution", async () => {
    const accounts = buildValidSixAccounts();
    const { store, persistedUsers, persistedSettings, audits } =
      createInMemoryBootstrapStore();

    const first = await executeInitialBootstrap(accounts, store);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(first.createdCount).toBe(6);
    expect(first.superAdminUsername).toBe("admin.primary");
    expect(first.memberUsernames).toHaveLength(5);

    // Verify no plaintext passwords stored
    for (const [idx, saved] of persistedUsers.entries()) {
      expect(saved.passwordHash).not.toBe(accounts[idx]?.password);
      expect(saved.passwordHash.startsWith("$argon2id$")).toBe(true);
      expect(saved.publicId).toHaveLength(26);
    }

    // Verify opening balance baseline is initialized and excluded from revenue/project income
    const opening = persistedSettings.get(SETTING_KEYS.COMPANY_OPENING_BALANCE);
    expect(opening?.amountPaise).toBe(0);
    expect(opening?.countsAsRevenue).toBe(false);
    expect(opening?.countsAsProjectIncome).toBe(false);

    // Verify audit log captured bootstrap event
    expect(audits).toHaveLength(1);
    expect(audits[0]?.usernames).toHaveLength(6);

    // Second execution MUST be rejected safely (idempotency)
    const second = await executeInitialBootstrap(accounts, store);
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe("ALREADY_INITIALIZED");
    }
    expect(persistedUsers).toHaveLength(6);
  });

  it("rejects duplicate usernames (case-insensitive) and invalid role counts", async () => {
    const { store } = createInMemoryBootstrapStore();

    const duplicateAccounts = buildValidSixAccounts();
    duplicateAccounts[2]!.username = "MEMBER.ONE";
    const dupRes = await executeInitialBootstrap(duplicateAccounts, store);
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.code).toBe("VALIDATION_ERROR");
      expect(dupRes.message).toMatch(/Duplicate username/i);
    }

    const twoAdmins = buildValidSixAccounts();
    twoAdmins[1]!.role = "SUPER_ADMIN";
    const roleRes = await executeInitialBootstrap(twoAdmins, store);
    expect(roleRes.ok).toBe(false);
    if (!roleRes.ok) {
      expect(roleRes.code).toBe("VALIDATION_ERROR");
      expect(roleRes.message).toMatch(/1 SUPER_ADMIN and 5 MEMBER/i);
    }
  });
});
