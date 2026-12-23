import "@/db/load-env";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2";
import { closeDbPool, getPool } from "@/db";

/**
 * Read-only pre/post-migration tool for Phase 7.
 *   tsx src/db/phase7-preflight.ts backup      -> logical SQL dump + baseline JSON in ./backups
 *   tsx src/db/phase7-preflight.ts verify <baseline.json>
 * Only SELECT / SHOW statements are ever executed. Output files contain
 * sensitive data (encrypted vault ciphertext, password hashes): never commit.
 */
const PHASE7_TABLES = new Set([
  "portfolio_projects",
  "portfolio_images",
  "portfolio_shares",
  "portfolio_share_items",
  "project_handovers",
  "handover_items",
]);

interface Baseline {
  createdAt: string;
  counts: Record<string, number>;
  ledgerFingerprint: string;
  ledgerRows: number;
  migrationsApplied: number | null;
}

async function listTables(): Promise<string[]> {
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
  );
  return rows.map((r) => String(r.t));
}

async function collect(): Promise<Baseline> {
  const pool = getPool();
  const tables = (await listTables()).filter((t) => !PHASE7_TABLES.has(t));
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const [r] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS c FROM \`${t}\``);
    counts[t] = Number(r[0]!.c);
  }
  const [ledger] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM `company_ledger_entries` ORDER BY id",
  );
  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify(ledger))
    .digest("hex");
  let migrationsApplied: number | null = null;
  try {
    const [m] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS c FROM `__drizzle_migrations`",
    );
    migrationsApplied = Number(m[0]!.c);
  } catch {
    migrationsApplied = null;
  }
  return {
    createdAt: new Date().toISOString(),
    counts,
    ledgerFingerprint: fingerprint,
    ledgerRows: ledger.length,
    migrationsApplied,
  };
}

function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (v instanceof Date) return `'${v.toISOString().slice(0, 19).replace("T", " ")}'`;
  if (Buffer.isBuffer(v)) return `0x${v.toString("hex")}`;
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\r/g, "\\r").replace(/\n/g, "\\n")}'`;
}

async function backup() {
  const pool = getPool();
  const dir = path.resolve(process.cwd(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const baseline = await collect();
  const lines: string[] = [
    `-- FEDONIX pre-Phase-7 logical backup ${baseline.createdAt}`,
    "-- Contains sensitive data. Never commit. Restore manually if ever required.",
    "SET FOREIGN_KEY_CHECKS=0;",
  ];
  const tables = (await listTables()).filter((t) => !PHASE7_TABLES.has(t));
  for (const t of tables) {
    const [create] = await pool.query<RowDataPacket[]>(`SHOW CREATE TABLE \`${t}\``);
    lines.push(`-- ${t}`, `${String(create[0]!["Create Table"])};`);
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT * FROM \`${t}\``);
    for (const row of rows) {
      const cols = Object.keys(row).map((c) => `\`${c}\``).join(",");
      const vals = Object.values(row).map(sqlLiteral).join(",");
      lines.push(`INSERT INTO \`${t}\` (${cols}) VALUES (${vals});`);
    }
  }
  lines.push("SET FOREIGN_KEY_CHECKS=1;");
  const sqlPath = path.join(dir, `phase7-pre-migration-${stamp}.sql`);
  const jsonPath = path.join(dir, `phase7-baseline-${stamp}.json`);
  fs.writeFileSync(sqlPath, lines.join("\n"), { mode: 0o600 });
  fs.writeFileSync(jsonPath, JSON.stringify(baseline, null, 2));
  console.log(JSON.stringify({ sqlPath, jsonPath, tables: tables.length, counts: baseline.counts, ledgerRows: baseline.ledgerRows, ledgerFingerprint: baseline.ledgerFingerprint, migrationsApplied: baseline.migrationsApplied }, null, 2));
}

async function verify(file: string) {
  const before = JSON.parse(fs.readFileSync(file, "utf8")) as Baseline;
  const after = await collect();
  const diffs: string[] = [];
  for (const t of Object.keys(before.counts)) {
    if (t === "__drizzle_migrations") continue; // expected to grow by exactly 1\n    if (after.counts[t] !== before.counts[t]) diffs.push(`${t}: ${before.counts[t]} -> ${after.counts[t]}`);
  }
  if (after.ledgerFingerprint !== before.ledgerFingerprint) diffs.push("ledger fingerprint changed");
  const all = await listTables();
  const p7 = all.filter((t) => PHASE7_TABLES.has(t));
  console.log(JSON.stringify({ ok: diffs.length === 0, diffs, ledgerRows: after.ledgerRows, migrationsApplied: after.migrationsApplied, phase7TablesPresent: p7, totalTables: all.length }, null, 2));
  if (diffs.length) process.exitCode = 1;
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "backup") return backup();
  if (cmd === "verify" && arg) return verify(arg);
  console.error("Usage: backup | verify <baseline.json>");
  process.exitCode = 2;
}

main().finally(() => closeDbPool());
