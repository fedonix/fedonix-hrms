import "@/db/load-env";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { RowDataPacket } from "mysql2";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getPool } from "@/db";
import {
  credentialFields,
  credentials,
  projects,
} from "@/db/schema/simplified";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
} from "@/server/crypto/simplified-aes";
import {
  loadMaskedCredentialsForProject,
  MASKED_SECRET_VALUE,
} from "@/server/queries/simplified-credentials";

const runDevDbTests = process.env.RUN_STAGE4_DEV_DB_TESTS === "1";

describe.skipIf(!runDevDbTests)(
  "Stage 4 — Development DB Integration (fedonix_hrms_dev only)",
  () => {
    let testProjectId = 0;

    beforeAll(async () => {
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>("SELECT DATABASE() AS db");
      const currentDb = String(rows[0]?.db ?? "");
      if (currentDb !== "fedonix_hrms_dev") {
        throw new Error(
          `SAFETY ABORT: Stage 4 dev DB tests must only run on 'fedonix_hrms_dev', got '${currentDb}'.`,
        );
      }
    });

    afterAll(async () => {
      if (testProjectId > 0) {
        const db = drizzle(getPool());
        await db.delete(projects).where(eq(projects.id, testProjectId));
      }
      await closeDbPool();
    });

    it("stores encrypted secrets (never plaintext), masks them in project queries, and decrypts on demand", async () => {
      const db = drizzle(getPool());
      const projPublicId = ulid();

      const [projInsert] = await db.insert(projects).values({
        publicId: projPublicId,
        name: "Stage 4 Cred Test Project",
        status: "ACTIVE",
      });
      testProjectId = Number(projInsert.insertId);

      const credPublicId = ulid();
      const [credInsert] = await db.insert(credentials).values({
        publicId: credPublicId,
        projectId: testProjectId,
        name: "Hostinger",
        loginUrl: "https://hpanel.hostinger.com",
      });
      const credId = Number(credInsert.insertId);

      const secretFieldPublicId = ulid();
      const rawPassword = "Hostinger!Secret#2026";
      const enc = encryptCredentialSecret({
        plaintext: rawPassword,
        credentialPublicId: credPublicId,
        fieldPublicId: secretFieldPublicId,
      });

      await db.insert(credentialFields).values([
        {
          publicId: ulid(),
          credentialId: credId,
          fieldName: "Username",
          isSensitive: false,
          plainValue: "admin@fedonix.com",
          sortOrder: 0,
        },
        {
          publicId: secretFieldPublicId,
          credentialId: credId,
          fieldName: "Password",
          isSensitive: true,
          plainValue: null,
          encryptedValue: enc.encryptedValue,
          iv: enc.iv,
          authTag: enc.authTag,
          keyVersion: 1,
          sortOrder: 1,
        },
      ]);

      // 1. Verify DB row never stores plaintext for sensitive field
      const dbRows = await db
        .select()
        .from(credentialFields)
        .where(eq(credentialFields.publicId, secretFieldPublicId));
      expect(dbRows[0]?.plainValue).toBeNull();
      expect(dbRows[0]?.encryptedValue).not.toContain(rawPassword);

      // 2. Verify masked project query never exposes secret
      const maskedCreds = await loadMaskedCredentialsForProject(testProjectId);
      expect(maskedCreds).toHaveLength(1);
      const pwField = maskedCreds[0]!.fields.find(
        (f) => f.fieldName === "Password",
      );
      expect(pwField?.plainValue).toBeNull();
      expect(pwField?.maskedDisplay).toBe(MASKED_SECRET_VALUE);

      // 3. Verify explicit reveal decryption recovers exact plaintext
      const decrypted = decryptCredentialSecret({
        encryptedValue: dbRows[0]!.encryptedValue!,
        iv: dbRows[0]!.iv!,
        authTag: dbRows[0]!.authTag!,
        credentialPublicId: credPublicId,
        fieldPublicId: secretFieldPublicId,
      });
      expect(decrypted).toBe(rawPassword);
    });
  },
);
