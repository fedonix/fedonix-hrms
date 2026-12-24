import fs from "node:fs";
import mysql, {
  type Pool,
  type PoolOptions,
  type RowDataPacket,
} from "mysql2/promise";

export const EXPECTED_PROD_DB = "fedonix_hrms_prod";

/**
 * Validates PRODUCTION_DATABASE_URL without ever loading .env.local or falling
 * back to DATABASE_URL.
 */
export function assertProductionDatabaseUrl(): string {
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
      `SAFETY ABORT: PRODUCTION_DATABASE_URL must target '${EXPECTED_PROD_DB}', got '${pathDb || "(none)"}'.`,
    );
  }

  return prodUrl;
}

/**
 * Enforces TLS 1.2+ with certificate verification enabled.
 */
export function buildProductionSslOptions(
  customCa: string,
): NonNullable<PoolOptions["ssl"]> {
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

export function createProductionPool(): Pool {
  const prodUrl = assertProductionDatabaseUrl();
  return mysql.createPool({
    uri: prodUrl,
    waitForConnections: true,
    connectionLimit: 1,
    maxIdle: 1,
    idleTimeout: 10_000,
    queueLimit: 1,
    connectTimeout: 10_000,
    enableKeepAlive: false,
    timezone: "Z",
    ssl: buildProductionSslOptions(process.env.DATABASE_SSL_CA ?? ""),
  });
}

export interface ProdConnectionVerification {
  databaseName: string;
  sslVersion: string;
  sslCipher: string;
}

/**
 * Verifies SELECT DATABASE() === 'fedonix_hrms_prod' and that TLS is active.
 */
export async function verifyProductionDatabaseAndTls(
  pool: Pool,
): Promise<ProdConnectionVerification> {
  const [dbRows] = await pool.query<RowDataPacket[]>(
    "SELECT DATABASE() AS database_name",
  );
  const databaseName = String(dbRows[0]?.database_name ?? "");

  if (databaseName !== EXPECTED_PROD_DB) {
    throw new Error(
      `SAFETY ABORT: Expected '${EXPECTED_PROD_DB}', but connected to '${databaseName || "(none)"}'.`,
    );
  }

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

  const sslVersion = sslStatus.Ssl_version ?? "";
  const sslCipher = sslStatus.Ssl_cipher ?? "";
  if (!sslVersion || !sslCipher) {
    throw new Error(
      "SAFETY ABORT: TLS session is not active on production database connection.",
    );
  }

  return { databaseName, sslVersion, sslCipher };
}

export function sanitizeProdErrorMessage(error: unknown): string {
  const err = error as { message?: string };
  if (!err?.message) return "Unexpected production database error.";
  return err.message.includes("mysql://")
    ? "Database connection failed (connection string redacted)."
    : err.message;
}
