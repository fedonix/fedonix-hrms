import fs from "node:fs";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql, { type Pool, type PoolOptions, type RowDataPacket } from "mysql2/promise";

const EXPECTED_PROD_DB = "fedonix_hrms_prod";

function assertProductionUrl(): string {
  const prodUrl = (process.env.PRODUCTION_DATABASE_URL ?? "").trim();
  if (!prodUrl || !prodUrl.startsWith("mysql://")) {
    throw new Error(
      "PRODUCTION_DATABASE_URL is missing or invalid. Provide a valid mysql:// connection string via environment variable.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(prodUrl);
  } catch {
    throw new Error("PRODUCTION_DATABASE_URL is not a valid URL.");
  }

  const pathDb = parsed.pathname.replace(/^\//, "");
  if (pathDb !== EXPECTED_PROD_DB) {
    throw new Error(
      `SAFETY ABORT: PRODUCTION_DATABASE_URL must target '${EXPECTED_PROD_DB}'.`,
    );
  }

  return prodUrl;
}

/**
 * Mirrors resolveSslOption in src/db/index.ts with TLS unconditionally enforced.
 */
function buildProdSslOptions(customCa: string): NonNullable<PoolOptions["ssl"]> {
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

async function main() {
  const startedAt = Date.now();
  const prodUrl = assertProductionUrl();

  let pool: Pool | undefined;
  try {
    pool = mysql.createPool({
      uri: prodUrl,
      waitForConnections: true,
      connectionLimit: 1,
      maxIdle: 1,
      idleTimeout: 10_000,
      queueLimit: 1,
      connectTimeout: 10_000,
      enableKeepAlive: false,
      timezone: "Z",
      ssl: buildProdSslOptions(process.env.DATABASE_SSL_CA ?? ""),
    });

    const db = drizzle(pool);

    const [dbRows] = await db.execute(sql`SELECT DATABASE() AS database_name`);
    const dbPacket = Array.isArray(dbRows)
      ? (dbRows[0] as RowDataPacket | undefined)
      : undefined;
    const databaseName = String(dbPacket?.database_name ?? "");

    if (databaseName !== EXPECTED_PROD_DB) {
      throw new Error(
        `SAFETY ABORT: Expected '${EXPECTED_PROD_DB}', but connected to '${databaseName || "(none)"}'.`,
      );
    }

    const [versionRows] = await pool.query<RowDataPacket[]>(
      "SELECT VERSION() AS server_version",
    );
    const serverVersion = String(versionRows[0]?.server_version ?? "unknown");

    const [sslRows] = await pool.query<RowDataPacket[]>(
      "SHOW SESSION STATUS WHERE Variable_name IN ('Ssl_cipher', 'Ssl_version')",
    );
    const sslStatus: Record<string, string> = {};
    for (const row of sslRows) {
      const key = String(row.Variable_name ?? "");
      const val = String(row.Value ?? "");
      if (key) {
        sslStatus[key] = val;
      }
    }

    const tlsActive =
      Boolean(sslStatus.Ssl_cipher) && Boolean(sslStatus.Ssl_version);

    console.log(
      JSON.stringify(
        {
          ok: true,
          readOnly: true,
          databaseName,
          tlsActive,
          sslVersion: sslStatus.Ssl_version ?? null,
          sslCipher: sslStatus.Ssl_cipher ?? null,
          serverVersion,
          latencyMs: Date.now() - startedAt,
        },
        null,
        2,
      ),
    );
  } finally {
    if (pool) {
      await pool.end();
    }
  }
}

main().catch((error) => {
  const err = error as { code?: string; message?: string };
  // Never log raw error objects or connection strings.
  const safeMessage =
    err.message?.includes("mysql://")
      ? "Database connection failed (details redacted)."
      : (err.message ?? "Unexpected verification failure.");
  console.error(
    JSON.stringify(
      {
        ok: false,
        errorCode: err.code ?? "PROD_VERIFY_FAILED",
        message: safeMessage,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
