import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");
const FILE = "0006_phase7_portfolio_handovers.sql";
const NEW_TABLES = [
  "portfolio_projects",
  "portfolio_images",
  "portfolio_shares",
  "portfolio_share_items",
  "project_handovers",
  "handover_items",
];

describe("Phase 7 migration 0006 — additive & TiDB-safe", () => {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, FILE), "utf8");

  it("keeps migrations 0000-0005 registered and adds 0006", () => {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    expect(files.slice(0, 6)).toEqual([
      "0000_spooky_bullseye.sql",
      "0001_phase2_clients_projects.sql",
      "0002_phase3_credential_vault.sql",
      "0003_phase4_project_finance.sql",
      "0004_phase5_company_finance_salaries.sql",
      "0005_phase6_receipt_attachments.sql",
    ]);
    expect(files).toContain(FILE);
    const journal = JSON.parse(
      fs.readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: Array<{ tag: string }> };
    expect(journal.entries[6]?.tag).toBe("0006_phase7_portfolio_handovers");
  });

  it("creates exactly the 6 planned tables and nothing else", () => {
    const created = Array.from(sql.matchAll(/CREATE TABLE `([^`]+)`/g), (m) => m[1]!).sort();
    expect(created).toEqual([...NEW_TABLES].sort());
  });

  it("contains no destructive or incompatible DDL and never alters existing tables", () => {
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX|DATABASE|CONSTRAINT)\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+`/i);
    expect(sql).not.toMatch(/\bCREATE\s+(TRIGGER|PROCEDURE|FUNCTION)\b/i);
    expect(sql).not.toMatch(/\bFULLTEXT\b|DEFAULT \(now\(\)\)|DEFAULT \(JSON|DEFAULT \('\[/i);
    const altered = Array.from(sql.matchAll(/ALTER TABLE `([^`]+)`/g), (m) => m[1]!);
    for (const t of altered) expect(NEW_TABLES).toContain(t);
    for (const ident of Array.from(sql.matchAll(/`([^`]+)`/g), (m) => m[1]!)) {
      expect(ident.length).toBeLessThanOrEqual(64);
    }
  });

  it("stores only a share token hash (never a raw token) and has no private columns on portfolio_projects", () => {
    expect(sql).toContain("`token_hash` char(64) NOT NULL");
    expect(sql).not.toMatch(/`token` /);
    const block = sql.split("CREATE TABLE `portfolio_projects`")[1]!.split(");")[0]!;
    for (const forbidden of ["client_id", "contract", "internal_notes", "email", "phone", "whatsapp", "credential", "payment"]) {
      expect(block).not.toContain(forbidden);
    }
  });

  it("references credentials by id only and enforces unique project handover", () => {
    expect(sql).toContain("`fk_handover_items_credential` FOREIGN KEY (`credential_id`) REFERENCES `credentials`(`id`)");
    expect(sql).toContain("CONSTRAINT `uq_handover_project` UNIQUE(`project_id`)");
    expect(sql).not.toMatch(/credential_fields/);
  });
});
