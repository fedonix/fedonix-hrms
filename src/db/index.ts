import fs from "node:fs";
import mysql, { type Pool, type PoolOptions } from "mysql2/promise";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/db/schema";
import { getServerEnv, requireDatabaseUrl } from "@/lib/env";

if (typeof window !== "undefined") {
  throw new Error("src/db/index.ts must never be imported on the client.");
}

export type AppDatabase = MySql2Database<typeof schema>;

declare global {
  var __fedonixMysqlPool: Pool | undefined;
  var __fedonixDrizzleDb: AppDatabase | undefined;
}

function resolveSslOption(useSsl: boolean, customCa: string): PoolOptions["ssl"] {
  if (!useSsl) {
    return undefined;
  }

  const ssl: NonNullable<PoolOptions["ssl"]> = {
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
  };

  if (customCa.trim().length > 0) {
    if (customCa.includes("BEGIN CERTIFICATE")) {
      ssl.ca = customCa;
    } else if (fs.existsSync(customCa)) {
      ssl.ca = fs.readFileSync(customCa, "utf8");
    } else {
      ssl.ca = Buffer.from(customCa, "base64").toString("utf8");
    }
  }

  return ssl;
}

function createMysqlPool(): Pool {
  const env = getServerEnv();
  const databaseUrl = requireDatabaseUrl();

  const poolOptions: PoolOptions = {
    uri: databaseUrl,
    waitForConnections: true,
    connectionLimit: env.DATABASE_POOL_LIMIT,
    maxIdle: Math.min(2, env.DATABASE_POOL_LIMIT),
    idleTimeout: 30_000,
    queueLimit: 20,
    connectTimeout: env.DATABASE_QUERY_TIMEOUT_MS,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    timezone: "Z",
    ssl: resolveSslOption(env.DATABASE_SSL, env.DATABASE_SSL_CA),
  };

  return mysql.createPool(poolOptions);
}

export function getPool(): Pool {
  if (!globalThis.__fedonixMysqlPool) {
    globalThis.__fedonixMysqlPool = createMysqlPool();
  }
  return globalThis.__fedonixMysqlPool;
}

export function getDb(): AppDatabase {
  if (!globalThis.__fedonixDrizzleDb) {
    globalThis.__fedonixDrizzleDb = drizzle(getPool(), {
      schema,
      mode: "default",
    });
  }
  return globalThis.__fedonixDrizzleDb;
}

export async function closeDbPool(): Promise<void> {
  if (globalThis.__fedonixMysqlPool) {
    await globalThis.__fedonixMysqlPool.end();
    globalThis.__fedonixMysqlPool = undefined;
    globalThis.__fedonixDrizzleDb = undefined;
  }
}

export interface DatabaseHealthResult {
  ok: boolean;
  latencyMs: number;
  foreignKeyChecksEnabled?: boolean;
  errorCode?: string;
  message: string;
}

/**
 * Safe database connectivity check. Never exposes connection strings,
 * credentials, or raw driver stack traces.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealthResult> {
  const startedAt = Date.now();
  try {
    const env = getServerEnv();
    const pool = getPool();
    const [rows] = await pool.query({
      sql: "SELECT 1 AS ok, @@foreign_key_checks AS fk_checks",
      timeout: env.DATABASE_QUERY_TIMEOUT_MS,
    });
    const first = Array.isArray(rows)
      ? (rows[0] as { ok?: number; fk_checks?: number } | undefined)
      : undefined;
    return {
      ok: first?.ok === 1,
      latencyMs: Date.now() - startedAt,
      foreignKeyChecksEnabled: Number(first?.fk_checks) === 1,
      message: "Database connection verified.",
    };
  } catch (error) {
    const err = error as { code?: string };
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      errorCode: err.code ?? "DB_CONNECTION_ERROR",
      message: "Database connectivity check failed.",
    };
  }
}
