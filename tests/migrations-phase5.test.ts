import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");

describe("Phase 5 TiDB Migration Compatibility & Non-Destructive Safety", () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  it("preserves Phase 1-4 migrations untouched and registers 0004_phase5_company_finance_salaries.sql", () => {
    expect(sqlFiles[0]).toBe("0000_spooky_bullseye.sql");
    expect(sqlFiles[1]).toBe("0001_phase2_clients_projects.sql");
    expect(sqlFiles[2]).toBe("0002_phase3_credential_vault.sql");
    expect(sqlFiles[3]).toBe("0003_phase4_project_finance.sql");
    expect(sqlFiles).toContain("0004_phase5_company_finance_salaries.sql");

    const journal = JSON.parse(
      fs.readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: Array<{ tag: string }> };
    expect(
      journal.entries.some(
        (e) => e.tag === "0004_phase5_company_finance_salaries",
      ),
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

      // MySQL / TiDB identifier limit is 64 characters
      const identifiers = Array.from(sql.matchAll(/`([^`]+)`/g), (m) => m[1]!);
      for (const ident of identifiers) {
        expect(
          ident.length,
          `${file} identifier "${ident}" exceeds 64-character MySQL/TiDB limit`,
        ).toBeLessThanOrEqual(64);
      }
    }
  });

  it("defines all 10 Phase 5 tables, additive account_id columns, signed BIGINT paise, and critical unique constraints", () => {
    const phase5Sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0004_phase5_company_finance_salaries.sql"),
      "utf8",
    );

    const expectedTables = [
      "financial_accounts",
      "project_payment_refunds",
      "company_ledger_entries",
      "company_expenses",
      "company_other_incomes",
      "account_transfers",
      "employees",
      "employee_salary_revisions",
      "salary_periods",
      "salary_payments",
    ];
    for (const table of expectedTables) {
      expect(phase5Sql).toContain(`CREATE TABLE \`${table}\``);
    }

    // Additive nullable account_id on Phase 4 project finance tables
    expect(phase5Sql).toContain(
      "ALTER TABLE `project_payments` ADD `account_id` bigint unsigned;",
    );
    expect(phase5Sql).toContain(
      "ALTER TABLE `project_expenses` ADD `account_id` bigint unsigned;",
    );

    // Critical anti-double-counting & relational uniqueness constraints
    expect(phase5Sql).toContain(
      "CONSTRAINT `uq_company_ledger_source_entry` UNIQUE(`source_type`,`source_id`,`entry_role`)",
    );
    expect(phase5Sql).toContain(
      "CONSTRAINT `uq_salary_periods_emp_period` UNIQUE(`employee_id`,`period_key`)",
    );
    expect(phase5Sql).toContain(
      "CONSTRAINT `uq_employees_linked_user` UNIQUE(`linked_user_id`)",
    );
    expect(phase5Sql).toContain(
      "CONSTRAINT `uq_emp_sal_rev_emp_from` UNIQUE(`employee_id`,`effective_from`)",
    );

    // Signed BIGINT monetary columns
    expect(phase5Sql).toContain("`amount_paise` bigint NOT NULL");
    expect(phase5Sql).toContain("`signed_amount_paise` bigint NOT NULL");
    expect(phase5Sql).toContain("`monthly_salary_paise` bigint NOT NULL");
    expect(phase5Sql).toContain("`gross_salary_paise` bigint NOT NULL");
    expect(phase5Sql).toContain("`net_payable_paise` bigint NOT NULL");

    // TiDB-safe timestamp default
    expect(phase5Sql).toContain(
      "`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
    );
  });
});
