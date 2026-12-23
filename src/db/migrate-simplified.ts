import "@/db/load-env";
import path from "node:path";
import type { RowDataPacket } from "mysql2";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { closeDbPool, getPool } from "@/db";
import * as simplifiedSchema from "@/db/schema/simplified";

async function runSimplifiedDevMigrations() {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
  const currentDb = String(rows[0]?.db ?? "");

  if (currentDb !== "fedonix_hrms_dev") {
    throw new Error(
      `SAFETY ABORT: Expected development database 'fedonix_hrms_dev', but connected to '${currentDb}'.`,
    );
  }

  const migrationsFolder = path.resolve(
    process.cwd(),
    "src/db/migrations_simplified",
  );
  console.log(
    `[db:migrate:simplified] Verified target DB '${currentDb}'. Applying migrations from ${migrationsFolder}...`,
  );

  const db = drizzle(pool, { schema: simplifiedSchema, mode: "default" });
  await migrate(db, { migrationsFolder });
  console.log("[db:migrate:simplified] Simplified migrations applied successfully.");
}

runSimplifiedDevMigrations()
  .catch((error) => {
    const err = error as { code?: string; message?: string };
    console.error(
      `[db:migrate:simplified] Failed (${err.code ?? "UNKNOWN"}): ${err.message ?? "Unexpected error"}`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
