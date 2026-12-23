import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");

describe("Phase 3 TiDB Migration Compatibility & Non-Destructive Safety", () => {
  const sqlFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  it("preserves Phase 1 and Phase 2 migrations untouched and adds 0002_phase3_credential_vault.sql", () => {
    expect(sqlFiles[0]).toBe("0000_spooky_bullseye.sql");
    expect(sqlFiles[1]).toBe("0001_phase2_clients_projects.sql");
    expect(sqlFiles).toContain("0002_phase3_credential_vault.sql");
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

  it("defines credentials, credential_fields, envelope columns, constraints, and additive audit_logs column", () => {
    const phase3Sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "0002_phase3_credential_vault.sql"),
      "utf8",
    );

    expect(phase3Sql).toContain("CREATE TABLE `credentials`");
    expect(phase3Sql).toContain("CREATE TABLE `credential_fields`");
    expect(phase3Sql).toContain(
      "ALTER TABLE `audit_logs` ADD `credential_public_id` char(26);",
    );

    // Envelope encryption & key-version columns
    expect(phase3Sql).toContain("`envelope_version` smallint unsigned NOT NULL DEFAULT 1");
    expect(phase3Sql).toContain("`kek_key_version` smallint unsigned NOT NULL");
    expect(phase3Sql).toContain("`dek_version` int unsigned NOT NULL DEFAULT 1");
    expect(phase3Sql).toContain("`encrypted_dek` varchar(128) NOT NULL");
    expect(phase3Sql).toContain("`dek_iv` varchar(32) NOT NULL");
    expect(phase3Sql).toContain("`dek_auth_tag` varchar(32) NOT NULL");
    expect(phase3Sql).toContain("`record_version` int unsigned NOT NULL DEFAULT 1");

    // Referential integrity: client NOT NULL RESTRICT, project NULL RESTRICT, fields CASCADE
    expect(phase3Sql).toContain("`client_id` bigint unsigned NOT NULL");
    expect(phase3Sql).toContain("`project_id` bigint unsigned,");
    expect(phase3Sql).toContain(
      "FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict",
    );
    expect(phase3Sql).toContain(
      "FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict",
    );
    expect(phase3Sql).toContain(
      "FOREIGN KEY (`credential_id`) REFERENCES `credentials`(`id`) ON DELETE cascade",
    );

    // Indexes for key rotation & credential audit trail
    expect(phase3Sql).toContain(
      "CREATE INDEX `idx_credentials_kek_version` ON `credentials` (`kek_key_version`);",
    );
    expect(phase3Sql).toContain(
      "CREATE INDEX `idx_audit_logs_credential_created` ON `audit_logs` (`credential_public_id`,`created_at`);",
    );
  });
});
