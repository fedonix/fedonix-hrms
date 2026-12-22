import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

/**
 * Loads environment variables for standalone CLI scripts (drizzle-kit, db:health,
 * db:migrate, db:bootstrap) matching Next.js precedence:
 * 1. Existing process.env values take highest priority.
 * 2. .env.local (Next.js local secrets file).
 * 3. .env (fallback).
 */
export function loadCliEnv(): void {
  const cwd = process.cwd();
  const envLocalPath = path.resolve(cwd, ".env.local");
  const envPath = path.resolve(cwd, ".env");

  if (fs.existsSync(envLocalPath)) {
    dotenv.config({ path: envLocalPath, override: false });
  }
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

loadCliEnv();
