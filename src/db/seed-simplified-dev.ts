import "@/db/load-env";
import crypto from "node:crypto";
import { hash } from "@node-rs/argon2";
import type { RowDataPacket } from "mysql2";
import { drizzle } from "drizzle-orm/mysql2";
import { ulid } from "ulid";
import { closeDbPool, getPool } from "@/db";
import {
  companyExpenseCategories,
  users,
  type SimplifiedUserRole,
} from "@/db/schema/simplified";

const DEV_USER_IDENTITIES: ReadonlyArray<{
  publicId: string;
  username: string;
  displayName: string;
  role: SimplifiedUserRole;
}> = [
  {
    publicId: "01MAESP3PPZNZFCXT2RM3NB23B",
    username: "admin",
    displayName: "Super Admin",
    role: "SUPER_ADMIN",
  },
  {
    publicId: "01MAESP3PRYKY2EGTY3K151JGE",
    username: "unaiskuruniyan",
    displayName: "Unais Kuruniyan",
    role: "MEMBER",
  },
  {
    publicId: "01MAESP3PRW03G4B44VRFWKWJB",
    username: "mrithulm",
    displayName: "Mrithul M",
    role: "MEMBER",
  },
  {
    publicId: "01MAESP3PRKT4F9A5RBJZCJG34",
    username: "bijulalp",
    displayName: "Bijulal P",
    role: "MEMBER",
  },
  {
    publicId: "01MAESP3PR7V67HET8GWYEX8C3",
    username: "muhammedjaseemkc",
    displayName: "Jaseem KC",
    role: "MEMBER",
  },
  {
    publicId: "01MAESP3PRTAMGNHR3PWNY6W4P",
    username: "vyshnavmt",
    displayName: "Vyshnav MT",
    role: "MEMBER",
  },
];

const DEFAULT_COMPANY_EXPENSE_CATEGORIES = [
  "Salary",
  "Office rent",
  "Electricity",
  "Internet",
  "Travel",
  "Equipment",
  "Other",
] as const;

async function main() {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
  const currentDb = String(rows[0]?.db ?? "");

  if (currentDb !== "fedonix_hrms_dev") {
    throw new Error(
      `SAFETY ABORT: Expected 'fedonix_hrms_dev', got '${currentDb}'.`,
    );
  }

  const db = drizzle(pool);

  for (const identity of DEV_USER_IDENTITIES) {
    // Generate a unique per-user random secret in dev (never copying production password hashes)
    const devRandomSecret = crypto.randomBytes(24).toString("base64url");
    const passwordHash = await hash(devRandomSecret, {
      algorithm: 2, // Argon2id
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    await db
      .insert(users)
      .values({
        publicId: identity.publicId,
        username: identity.username,
        displayName: identity.displayName,
        passwordHash,
        role: identity.role,
        isActive: true,
      })
      .onDuplicateKeyUpdate({
        set: {
          displayName: identity.displayName,
          role: identity.role,
          isActive: true,
        },
      });
  }

  for (const categoryName of DEFAULT_COMPANY_EXPENSE_CATEGORIES) {
    await db
      .insert(companyExpenseCategories)
      .values({
        publicId: ulid(),
        name: categoryName,
        isSystem: true,
      })
      .onDuplicateKeyUpdate({
        set: { isSystem: true },
      });
  }

  console.log(
    `[db:seed:dev] Seeded ${DEV_USER_IDENTITIES.length} user identities and ${DEFAULT_COMPANY_EXPENSE_CATEGORIES.length} expense categories into '${currentDb}'.`,
  );
}

main()
  .catch((error) => {
    const err = error as { code?: string; message?: string };
    console.error(
      `[db:seed:dev] Failed (${err.code ?? "UNKNOWN"}): ${err.message ?? "Unexpected error"}`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
