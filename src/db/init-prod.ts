import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { ulid } from "ulid";
import * as simplifiedSchema from "@/db/schema/simplified";
import { companyExpenseCategories } from "@/db/schema/simplified";
import {
  createProductionPool,
  EXPECTED_PROD_DB,
  sanitizeProdErrorMessage,
  verifyProductionDatabaseAndTls,
} from "@/db/prod-connection";

const DEFAULT_COMPANY_EXPENSE_CATEGORIES = [
  "Salary",
  "Office rent",
  "Electricity",
  "Internet",
  "Travel",
  "Equipment",
  "Other",
] as const;

const EXPECTED_APP_TABLES = [
  "audit_logs",
  "company_expense_categories",
  "company_expenses",
  "credential_fields",
  "credentials",
  "project_custom_fields",
  "project_expenses",
  "project_payments",
  "projects",
  "sessions",
  "system_settings",
  "users",
] as const;

async function main() {
  const pool = createProductionPool();

  try {
    const connInfo = await verifyProductionDatabaseAndTls(pool);

    // Phase C safety check: target database MUST be completely empty.
    const [existingTableRows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS table_name
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME`,
      [EXPECTED_PROD_DB],
    );

    if (existingTableRows.length > 0) {
      const names = existingTableRows.map((r) => String(r.table_name)).join(", ");
      throw new Error(
        `SAFETY ABORT: Target database '${EXPECTED_PROD_DB}' is not empty (${existingTableRows.length} existing tables: ${names}). Refusing to modify existing objects.`,
      );
    }

    const migrationsFolder = path.resolve(
      process.cwd(),
      "src/db/migrations_simplified",
    );

    const db = drizzle(pool, { schema: simplifiedSchema, mode: "default" });
    await migrate(db, { migrationsFolder });

    // Seed only the 7 default system expense categories (no dev users).
    for (const categoryName of DEFAULT_COMPANY_EXPENSE_CATEGORIES) {
      await db.insert(companyExpenseCategories).values({
        publicId: ulid(),
        name: categoryName,
        isSystem: true,
        isActive: true,
      });
    }

    // Post-initialization verification
    const [tableRows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS table_name
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME`,
      [EXPECTED_PROD_DB],
    );
    const createdTables = tableRows.map((r) => String(r.table_name));
    const expectedPhysical = ["__drizzle_migrations", ...EXPECTED_APP_TABLES].sort();
    if (
      createdTables.length !== expectedPhysical.length ||
      createdTables.some((t, idx) => t !== expectedPhysical[idx])
    ) {
      throw new Error(
        `POST-CHECK FAILED: Expected tables [${expectedPhysical.join(", ")}], got [${createdTables.join(", ")}].`,
      );
    }

    const [migrationRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM `__drizzle_migrations`",
    );
    const migrationCount = Number(migrationRows[0]?.cnt ?? 0);

    const [fkRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = ?`,
      [EXPECTED_PROD_DB],
    );
    const foreignKeyCount = Number(fkRows[0]?.cnt ?? 0);

    const [catRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM company_expense_categories WHERE is_system = 1 AND is_active = 1",
    );
    const categoryCount = Number(catRows[0]?.cnt ?? 0);

    const [userRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM users",
    );
    const userCount = Number(userRows[0]?.cnt ?? 0);

    console.log(
      JSON.stringify(
        {
          ok: true,
          databaseName: connInfo.databaseName,
          sslVersion: connInfo.sslVersion,
          sslCipher: connInfo.sslCipher,
          tablesCreated: createdTables.length,
          migrationsApplied: migrationCount,
          foreignKeys: foreignKeyCount,
          systemCategoriesSeeded: categoryCount,
          usersCount: userCount,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  const err = error as { code?: string };
  console.error(
    JSON.stringify(
      {
        ok: false,
        errorCode: err.code ?? "PROD_INIT_FAILED",
        message: sanitizeProdErrorMessage(error),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
