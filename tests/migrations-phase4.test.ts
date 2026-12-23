import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");

describe("Phase 4 TiDB Migration Compatibility & Non-Destructive Safety", () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  it("preserves Phase 1-3 migrations untouched and registers 0003_phase4_project_finance.sql", () => {
    expect(sqlFiles[0]).toBe("0000_spooky_bullseye.sql");
    expect(sqlFiles[1]).toBe("0001_phase2_clients_projects.sql");
    expect(sqlFiles[2]).toBe("0002_phase3_credential_vault.sql");
    expect(sqlFiles).toContain("0003_phase4_project_finance.sql");

    const journal = JSON.parse(
      fs.readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: Array<{ tag: string }> };
    expect(
      journal.entries.some((e) => e.tag === "0003_phase4_project_finance"),
    ).toBe(true);
  });

  it("contains zero TiDB-incompatible DDL or destructive statements across all migrations", () => {
    for (const file of sqlFiles) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      expect(sql, `${file} must not use DEFAULT (now())`).not.toContain(
        "DEFAULT (now())",
      );
      expect(sql, `${file} must not use triggers`).not.toMatch(
        /\bCREATE\s+TRIGGER\b/i,
      );
      expect(sql, `${file} must not use stored procedures`).not.toMatch(
        /\bCREATE\s+PROCEDURE\b/i,
      );
      expect(sql, `${file} must not use FULLTEXT`).not.toMatch(
        /\bFULLTEXT\b/i,
      );
      expect(sql, `${file} must not contain DROP`).not.toMatch(
        /\bDROP\s+(TABLE|COLUMN|INDEX|DATABASE)\b/i,
      );
      expect(sql, `${file} must not contain TRUNCATE`).not.toMatch(
        /\bTRUNCATE\b/i,
      );
    }
  });

  it("defines projects.contract_amount_paise, project_payments, project_expenses, FKs, and indexes safely", () => {
    const phase4Sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0003_phase4_project_finance.sql"),
      "utf8",
    );

    expect(phase4Sql).toContain(
      "ALTER TABLE `projects` ADD `contract_amount_paise` bigint DEFAULT 0 NOT NULL;",
    );
    expect(phase4Sql).toContain("CREATE TABLE `project_payments`");
    expect(phase4Sql).toContain("CREATE TABLE `project_expenses`");

    // Signed BIGINT for monetary columns (avoids unsigned subtraction errors in SQL)
    expect(phase4Sql).toContain("`amount_paise` bigint NOT NULL");
    // Flexible VARCHAR(80) category for project_expenses
    expect(phase4Sql).toContain("`category` varchar(80) NOT NULL");
    // Optional receipt metadata columns
    expect(phase4Sql).toContain("`receipt_url` varchar(512)");
    expect(phase4Sql).toContain("`receipt_public_id` varchar(255)");
    // Void columns
    expect(phase4Sql).toContain("`voided_at` timestamp");
    expect(phase4Sql).toContain("`void_reason` varchar(500)");
    // TiDB-safe timestamp default
    expect(phase4Sql).toContain(
      "`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
    );

    // Referential integrity
    expect(phase4Sql).toContain(
      "FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict",
    );
    expect(phase4Sql).toContain(
      "FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null",
    );
    expect(phase4Sql).toContain(
      "FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null",
    );

    // Performance indexes
    expect(phase4Sql).toContain(
      "CREATE INDEX `idx_proj_payments_project_void_date` ON `project_payments` (`project_id`,`voided_at`,`payment_date`);",
    );
    expect(phase4Sql).toContain(
      "CREATE INDEX `idx_proj_expenses_project_void_date` ON `project_expenses` (`project_id`,`voided_at`,`expense_date`);",
    );
    expect(phase4Sql).toContain(
      "CREATE INDEX `idx_proj_expenses_project_category` ON `project_expenses` (`project_id`,`category`,`voided_at`);",
    );
  });
});
