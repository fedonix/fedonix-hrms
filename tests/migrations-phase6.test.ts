import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");

describe("Phase 6 TiDB Migration Compatibility & Non-Destructive Safety", () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  it("preserves Phase 1-5 migrations untouched and registers 0005_phase6_receipt_attachments.sql", () => {
    expect(sqlFiles[0]).toBe("0000_spooky_bullseye.sql");
    expect(sqlFiles[1]).toBe("0001_phase2_clients_projects.sql");
    expect(sqlFiles[2]).toBe("0002_phase3_credential_vault.sql");
    expect(sqlFiles[3]).toBe("0003_phase4_project_finance.sql");
    expect(sqlFiles[4]).toBe("0004_phase5_company_finance_salaries.sql");
    expect(sqlFiles).toContain("0005_phase6_receipt_attachments.sql");

    const journal = JSON.parse(
      fs.readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: Array<{ tag: string }> };
    expect(
      journal.entries.some((e) => e.tag === "0005_phase6_receipt_attachments"),
    ).toBe(true);
  });

  it("contains zero TiDB-incompatible DDL or destructive statements in 0005", () => {
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0005_phase6_receipt_attachments.sql"),
      "utf8",
    );

    expect(sql).not.toContain("DEFAULT (now())");
    expect(sql).not.toMatch(/\bCREATE\s+TRIGGER\b/i);
    expect(sql).not.toMatch(/\bCREATE\s+PROCEDURE\b/i);
    expect(sql).not.toMatch(/\bFULLTEXT\b/i);
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX|DATABASE)\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+`project_payments`/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+`project_expenses`/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+`company_expenses`/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+`company_other_incomes`/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+`salary_payments`/i);

    // Every MySQL/TiDB identifier must be <= 64 characters
    const identifiers = Array.from(sql.matchAll(/`([^`]+)`/g), (m) => m[1]!);
    for (const ident of identifiers) {
      expect(
        ident.length,
        `Identifier "${ident}" exceeds 64-character MySQL/TiDB limit`,
      ).toBeLessThanOrEqual(64);
    }
  });

  it("defines financial_attachments with required columns, unique keys, and TiDB-safe timestamps", () => {
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0005_phase6_receipt_attachments.sql"),
      "utf8",
    );

    expect(sql).toContain("CREATE TABLE `financial_attachments`");
    expect(sql).toContain("CONSTRAINT `uq_fin_attachments_public_id` UNIQUE(`public_id`)");
    expect(sql).toContain(
      "CONSTRAINT `uq_fin_attachments_cloud_pid` UNIQUE(`cloudinary_public_id`)",
    );
    expect(sql).toContain(
      "`uploaded_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
    );
    expect(sql).toContain(
      "enum('PROJECT_PAYMENT','PROJECT_EXPENSE','COMPANY_EXPENSE','OTHER_INCOME','SALARY_PAYMENT')",
    );
    expect(sql).toContain("enum('ACTIVE','DELETING','DELETE_FAILED','DELETED')");
  });
});
