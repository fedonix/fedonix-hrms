import "@/db/load-env";
import path from "node:path";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { closeDbPool, getDb } from "@/db";

async function runMigrations() {
  const migrationsFolder = path.resolve(process.cwd(), "src/db/migrations");
  console.log(`[db:migrate] Applying TiDB/MySQL migrations from ${migrationsFolder}...`);
  const db = getDb();
  await migrate(db, { migrationsFolder });
  console.log("[db:migrate] Migrations applied successfully.");
}

runMigrations()
  .catch((error) => {
    const err = error as { code?: string; message?: string };
    console.error(
      `[db:migrate] Migration failed (${err.code ?? "UNKNOWN"}): ${err.message ?? "Unexpected error"}`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
