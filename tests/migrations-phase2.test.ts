import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");

describe("Phase 2 TiDB Migration Compatibility & Non-Destructive Safety", () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  it("preserves Phase 1 migration untouched and adds 0001_phase2_clients_projects.sql", () => {
    expect(sqlFiles[0]).toBe("0000_spooky_bullseye.sql");
    expect(sqlFiles).toContain("0001_phase2_clients_projects.sql");
  });

  it("contains zero TiDB-incompatible DDL or destructive statements across all migrations", () => {
    for (const file of sqlFiles) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      // TiDB rejects DEFAULT (now()) on TIMESTAMP columns
      expect(sql, `${file} must not use DEFAULT (now())`).not.toContain(
        "DEFAULT (now())",
      );
      // TiDB does not support triggers, stored procedures, or FULLTEXT in Starter
      expect(sql, `${file} must not use triggers`).not.toMatch(
        /\bCREATE\s+TRIGGER\b/i,
      );
      expect(sql, `${file} must not use stored procedures`).not.toMatch(
        /\bCREATE\s+PROCEDURE\b/i,
      );
      expect(sql, `${file} must not use FULLTEXT`).not.toMatch(
        /\bFULLTEXT\b/i,
      );
      // Phase 1 & 2 migrations must be strictly additive (no DROP/TRUNCATE/DELETE)
      expect(sql, `${file} must not contain DROP`).not.toMatch(
        /\bDROP\s+(TABLE|COLUMN|INDEX|DATABASE)\b/i,
      );
      expect(sql, `${file} must not contain TRUNCATE`).not.toMatch(
        /\bTRUNCATE\b/i,
      );
    }
  });

  it("defines all approved Phase 2 tables, constraints, and additive audit_logs column", () => {
    const phase2Sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0001_phase2_clients_projects.sql"),
      "utf8",
    );

    expect(phase2Sql).toContain("CREATE TABLE `code_sequences`");
    expect(phase2Sql).toContain("CREATE TABLE `clients`");
    expect(phase2Sql).toContain("CREATE TABLE `projects`");
    expect(phase2Sql).toContain("CREATE TABLE `project_assignments`");
    expect(phase2Sql).toContain(
      "ALTER TABLE `audit_logs` ADD `project_public_id` char(26);",
    );

    // Mandatory uniqueness & referential integrity
    expect(phase2Sql).toContain("CONSTRAINT `uq_clients_public_id` UNIQUE(`public_id`)");
    expect(phase2Sql).toContain("CONSTRAINT `uq_clients_client_code` UNIQUE(`client_code`)");
    expect(phase2Sql).toContain("CONSTRAINT `uq_projects_public_id` UNIQUE(`public_id`)");
    expect(phase2Sql).toContain("CONSTRAINT `uq_projects_project_code` UNIQUE(`project_code`)");
    expect(phase2Sql).toContain(
      "CONSTRAINT `uq_project_assignments_project_user` UNIQUE(`project_id`,`user_id`)",
    );
    expect(phase2Sql).toContain(
      "FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict",
    );
    expect(phase2Sql).toContain(
      "FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict",
    );
    expect(phase2Sql).toContain(
      "FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade",
    );

    // Exact 7 project statuses
    expect(phase2Sql).toContain(
      "enum('INQUIRY','PLANNING','IN_PROGRESS','ON_HOLD','REVIEW','COMPLETED','CANCELLED')",
    );
    // Calendar date columns
    expect(phase2Sql).toContain("`start_date` date");
    expect(phase2Sql).toContain("`expected_delivery_date` date");
    expect(phase2Sql).toContain("`actual_completion_date` date");
    // Project-scoped audit log index
    expect(phase2Sql).toContain(
      "CREATE INDEX `idx_audit_logs_project_created` ON `audit_logs` (`project_public_id`,`created_at`);",
    );
  });
});
