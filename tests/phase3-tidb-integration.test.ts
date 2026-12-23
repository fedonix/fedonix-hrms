import "@/db/load-env";
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDbPool, getDb } from "@/db";
import {
  auditLogs,
  clients,
  codeSequences,
  credentialFields,
  credentials,
  projects,
  users,
} from "@/db/schema";
import { getCurrentBusinessYear } from "@/lib/dates";
import { assertMemberAccess } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";
import {
  CLIENT_SEQUENCE_KEY,
  CREDENTIAL_SEQUENCE_KEY,
  getProjectSequenceKey,
} from "@/server/codes/sequence";
import {
  loadVaultKeyring,
  zeroizeKeyring,
  type VaultKeyring,
} from "@/server/crypto/keyring";
import {
  rotateVaultCredentials,
  verifyVaultKeyIntegrity,
} from "@/server/crypto/rotation";
import {
  createClientService,
  type ServiceActor,
} from "@/server/services/clients";
import {
  accessCredentialFieldSecretService,
  archiveCredentialService,
  createCredentialService,
  restoreCredentialService,
  updateCredentialService,
} from "@/server/services/credentials";
import { createProjectService } from "@/server/services/projects";

const SHOULD_RUN = process.env.RUN_TIDB_INTEGRATION_TESTS === "true";

describe.skipIf(!SHOULD_RUN)(
  "Phase 3 Live TiDB Credential Vault Encryption, Rotation, Rate-Limit, Audit & Concurrency Integration",
  () => {
    const createdClientPublicIds: string[] = [];
    const createdProjectPublicIds: string[] = [];
    const createdCredentialPublicIds: string[] = [];
    let hadExistingClientSeq = false;
    let hadExistingProjectSeq = false;
    let hadExistingCredentialSeq = false;
    let allSixActors: ServiceActor[] = [];
    let superAdminActor: ServiceActor;
    let memberActor: ServiceActor;
    let keyV1Base64: string;
    let keyV2Base64: string;
    let keyringV1: VaultKeyring;
    let keyringDualV2: VaultKeyring;
    let keyringV2Only: VaultKeyring;

    const testCtx = { ipAddress: "127.0.0.1", userAgent: "vitest-phase3-qa" };

    beforeAll(async () => {
      keyV1Base64 = crypto.randomBytes(32).toString("base64");
      keyV2Base64 = crypto.randomBytes(32).toString("base64");
      keyringV1 = loadVaultKeyring({
        CREDENTIAL_ACTIVE_KEY_VERSION: "1",
        CREDENTIAL_MASTER_KEY_V1: keyV1Base64,
      });
      keyringDualV2 = loadVaultKeyring({
        CREDENTIAL_ACTIVE_KEY_VERSION: "2",
        CREDENTIAL_MASTER_KEY_V1: keyV1Base64,
        CREDENTIAL_MASTER_KEY_V2: keyV2Base64,
      });
      keyringV2Only = loadVaultKeyring({
        CREDENTIAL_ACTIVE_KEY_VERSION: "2",
        CREDENTIAL_MASTER_KEY_V2: keyV2Base64,
      });

      const db = getDb();
      const dbUsers = await db
        .select({
          id: users.id,
          publicId: users.publicId,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
        })
        .from(users);

      const activeUsers = dbUsers.filter((u) => u.isActive);
      expect(activeUsers.length).toBeGreaterThanOrEqual(6);

      // Verify all six active users pass operational vault guard
      for (const u of activeUsers) {
        const fakeAuthed: AuthenticatedUser = {
          id: u.id,
          publicId: u.publicId,
          username: u.username,
          displayName: u.displayName,
          role: u.role,
          isActive: u.isActive,
          lastLoginAt: new Date(),
          sessionId: 1,
          sessionPublicId: "01TESTSESSION0000000000001",
          sessionExpiresAt: new Date(Date.now() + 3600_000),
        };
        expect(assertMemberAccess(fakeAuthed).publicId).toBe(u.publicId);
      }

      allSixActors = activeUsers.map((u) => ({
        id: u.id,
        publicId: u.publicId,
        username: u.username,
        role: u.role,
      }));
      superAdminActor = allSixActors.find((a) => a.role === "SUPER_ADMIN")!;
      memberActor = allSixActors.find((a) => a.role === "MEMBER")!;

      const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
      const existingSeqs = await db
        .select()
        .from(codeSequences)
        .where(
          inArray(codeSequences.sequenceKey, [
            CLIENT_SEQUENCE_KEY,
            yearKey,
            CREDENTIAL_SEQUENCE_KEY,
          ]),
        );
      hadExistingClientSeq = existingSeqs.some(
        (s) => s.sequenceKey === CLIENT_SEQUENCE_KEY,
      );
      hadExistingProjectSeq = existingSeqs.some(
        (s) => s.sequenceKey === yearKey,
      );
      hadExistingCredentialSeq = existingSeqs.some(
        (s) => s.sequenceKey === CREDENTIAL_SEQUENCE_KEY,
      );
    }, 30_000);

    afterAll(async () => {
      const db = getDb();
      try {
        if (createdCredentialPublicIds.length > 0) {
          await db
            .delete(credentials)
            .where(inArray(credentials.publicId, createdCredentialPublicIds));
          await db
            .delete(auditLogs)
            .where(
              inArray(auditLogs.credentialPublicId, createdCredentialPublicIds),
            );
          await db
            .delete(auditLogs)
            .where(inArray(auditLogs.entityId, createdCredentialPublicIds));
        }

        if (createdProjectPublicIds.length > 0) {
          await db
            .delete(projects)
            .where(inArray(projects.publicId, createdProjectPublicIds));
          await db
            .delete(auditLogs)
            .where(
              inArray(auditLogs.projectPublicId, createdProjectPublicIds),
            );
          await db
            .delete(auditLogs)
            .where(inArray(auditLogs.entityId, createdProjectPublicIds));
        }

        if (createdClientPublicIds.length > 0) {
          await db
            .delete(clients)
            .where(inArray(clients.publicId, createdClientPublicIds));
          await db
            .delete(auditLogs)
            .where(inArray(auditLogs.entityId, createdClientPublicIds));
        }

        const yearKey = getProjectSequenceKey(getCurrentBusinessYear());
        if (!hadExistingCredentialSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, CREDENTIAL_SEQUENCE_KEY));
        }
        if (!hadExistingProjectSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, yearKey));
        }
        if (!hadExistingClientSeq) {
          await db
            .delete(codeSequences)
            .where(eq(codeSequences.sequenceKey, CLIENT_SEQUENCE_KEY));
        }
      } finally {
        zeroizeKeyring(keyringV1);
        zeroizeKeyring(keyringDualV2);
        zeroizeKeyring(keyringV2Only);
        await closeDbPool();
      }
    }, 30_000);

    it("enforces client/project ownership, encrypts all sensitive fields at rest, and handles concurrent code generation", async () => {
      const db = getDb();

      // Create 2 isolated clients + 1 project under client 1
      const c1 = await createClientService(
        superAdminActor,
        { displayName: "QA Vault Client A" },
        testCtx,
      );
      const c2 = await createClientService(
        memberActor,
        { displayName: "QA Vault Client B" },
        testCtx,
      );
      expect(c1.ok && c2.ok).toBe(true);
      createdClientPublicIds.push(c1.data!.publicId, c2.data!.publicId);

      const p1 = await createProjectService(
        memberActor,
        {
          name: "QA Vault Project A1",
          clientPublicId: c1.data!.publicId,
          status: "IN_PROGRESS",
        },
        testCtx,
      );
      expect(p1.ok).toBe(true);
      createdProjectPublicIds.push(p1.data!.publicId);

      // Mismatched project (belongs to Client A) under Client B MUST fail
      const mismatch = await createCredentialService(
        memberActor,
        {
          clientPublicId: c2.data!.publicId,
          projectPublicId: p1.data!.publicId,
          name: "Mismatched Project Cred",
          platform: "Hostinger",
        },
        testCtx,
        { keyringOverride: keyringV1 },
      );
      expect(mismatch.ok).toBe(false);
      expect(mismatch.error).toContain("does not belong");

      const secretSentinelPwd = "EPHEMERAL_SENTINEL_PWD_998811";
      const secretSentinelApi = "EPHEMERAL_SENTINEL_API_776655";
      const secretSentinelRecEmail = "sentinel-recovery@example.test";
      const secretSentinelNote = "EPHEMERAL_SENTINEL_NOTE_443322";

      // Concurrent creation: client-level credential + project-linked credential
      const [credRes1, credRes2] = await Promise.all([
        createCredentialService(
          superAdminActor,
          {
            clientPublicId: c1.data!.publicId,
            projectPublicId: p1.data!.publicId,
            name: "QA Production Hosting",
            platform: "Hostinger",
            category: "Hosting",
            loginUrl: "https://hpanel.hostinger.com",
            username: "qa_admin",
            password: secretSentinelPwd,
            recoveryEmail: secretSentinelRecEmail,
            recoveryPhone: "+91 98765 00001",
            notes: secretSentinelNote,
            customFields: [
              {
                label: "API Secret",
                fieldType: "SECRET",
                value: secretSentinelApi,
              },
              {
                label: "SSH Port",
                fieldType: "NUMBER",
                isEncrypted: false,
                value: "22",
              },
            ],
          },
          testCtx,
          { keyringOverride: keyringV1 },
        ),
        createCredentialService(
          memberActor,
          {
            clientPublicId: c1.data!.publicId,
            projectPublicId: null,
            name: "QA Client-Wide Registrar",
            platform: "GoDaddy",
            accountId: "ACC-9991",
          },
          testCtx,
          { keyringOverride: keyringV1 },
        ),
      ]);

      expect(credRes1.ok, credRes1.error).toBe(true);
      expect(credRes2.ok, credRes2.error).toBe(true);
      createdCredentialPublicIds.push(
        credRes1.data!.publicId,
        credRes2.data!.publicId,
      );
      expect(credRes1.data!.credentialCode).not.toBe(
        credRes2.data!.credentialCode,
      );
      expect(credRes1.data!.credentialCode).toMatch(/^CRD-\d{4,}$/);

      // Inspect RAW TiDB rows — zero sentinel plaintext anywhere in DB!
      const rawCredRows = await db
        .select()
        .from(credentials)
        .where(eq(credentials.publicId, credRes1.data!.publicId));
      const rawFields = await db
        .select()
        .from(credentialFields)
        .where(eq(credentialFields.credentialId, rawCredRows[0]!.id));

      const rawSerialized = JSON.stringify({ rawCredRows, rawFields });
      expect(rawSerialized).not.toContain(secretSentinelPwd);
      expect(rawSerialized).not.toContain(secretSentinelApi);
      expect(rawSerialized).not.toContain(secretSentinelRecEmail);
      expect(rawSerialized).not.toContain(secretSentinelNote);

      // Every encrypted row has plainValue=null and non-null encryptedValue/iv/authTag
      for (const f of rawFields) {
        if (f.isEncrypted) {
          expect(f.plainValue).toBeNull();
          expect(f.encryptedValue).toBeTruthy();
          expect(f.iv).toBeTruthy();
          expect(f.authTag).toBeTruthy();
        }
      }
    }, 35_000);

    it("enforces reveal/copy, archived access audit, fail-closed audit & rate limit, optimistic lock, and KEK rotation", async () => {
      const db = getDb();
      const credPublicId = createdCredentialPublicIds[0]!;
      const credRow = (
        await db
          .select()
          .from(credentials)
          .where(eq(credentials.publicId, credPublicId))
          .limit(1)
      )[0]!;
      const fields = await db
        .select()
        .from(credentialFields)
        .where(eq(credentialFields.credentialId, credRow.id));
      const passwordField = fields.find((f) => f.fieldKey === "password")!;

      // 1. Reveal by MEMBER succeeds & logs CREDENTIAL_REVEALED
      const revealRes = await accessCredentialFieldSecretService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "REVEAL",
        },
        testCtx,
        { keyringOverride: keyringV1 },
      );
      expect(revealRes.ok).toBe(true);
      expect(revealRes.data?.value).toBe("EPHEMERAL_SENTINEL_PWD_998811");
      expect(revealRes.data?.autoHideSeconds).toBe(30);

      // 2. Fail-closed audit failure MUST abort secret return!
      const auditFailRes = await accessCredentialFieldSecretService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "COPY",
        },
        testCtx,
        {
          keyringOverride: keyringV1,
          auditWriterOverride: async () => {
            throw new Error("Simulated audit storage failure");
          },
        },
      );
      expect(auditFailRes.ok).toBe(false);
      expect(auditFailRes.httpStatus).toBe(500);
      expect(auditFailRes.data).toBeUndefined();

      // 3. Rate-limit enforcement & fail-closed rate-limit DB failure
      const rateLimitedRes = await accessCredentialFieldSecretService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "REVEAL",
        },
        testCtx,
        {
          keyringOverride: keyringV1,
          maxRequests: 30,
          rateLimitCounterOverride: async () => 30,
        },
      );
      expect(rateLimitedRes.ok).toBe(false);
      expect(rateLimitedRes.httpStatus).toBe(429);

      const rateLimitErrorRes = await accessCredentialFieldSecretService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "REVEAL",
        },
        testCtx,
        {
          keyringOverride: keyringV1,
          rateLimitCounterOverride: async () => {
            throw new Error("Simulated rate-limit query outage");
          },
        },
      );
      expect(rateLimitErrorRes.ok).toBe(false);
      expect(rateLimitErrorRes.httpStatus).toBe(503);

      // 4. Optimistic concurrency control rejects stale recordVersion
      const staleEdit = await updateCredentialService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          expectedRecordVersion: 99,
          clientPublicId: createdClientPublicIds[0]!,
          projectPublicId: createdProjectPublicIds[0]!,
          name: "Stale Update",
          platform: "Hostinger",
        },
        testCtx,
        { keyringOverride: keyringV1 },
      );
      expect(staleEdit.ok).toBe(false);
      expect(staleEdit.error).toContain("modified by another team member");

      // 5. Archive credential: edit blocked, reveal/copy ALLOWED with archived status audit!
      const archRes = await archiveCredentialService(
        memberActor,
        { credentialPublicId: credPublicId },
        testCtx,
      );
      expect(archRes.ok).toBe(true);

      const archivedEdit = await updateCredentialService(
        superAdminActor,
        {
          credentialPublicId: credPublicId,
          expectedRecordVersion: credRow.recordVersion,
          clientPublicId: createdClientPublicIds[0]!,
          projectPublicId: createdProjectPublicIds[0]!,
          name: "Should Block",
          platform: "Hostinger",
        },
        testCtx,
        { keyringOverride: keyringV1 },
      );
      expect(archivedEdit.ok).toBe(false);
      expect(archivedEdit.error).toContain("Archived credentials cannot be edited");

      const archivedCopy = await accessCredentialFieldSecretService(
        superAdminActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "COPY",
        },
        testCtx,
        { keyringOverride: keyringV1 },
      );
      expect(archivedCopy.ok).toBe(true);
      expect(archivedCopy.data?.credentialStatus).toBe("ARCHIVED");
      expect(archivedCopy.data?.value).toBe("EPHEMERAL_SENTINEL_PWD_998811");

      // 6. Restore credential
      const restRes = await restoreCredentialService(
        superAdminActor,
        { credentialPublicId: credPublicId },
        testCtx,
      );
      expect(restRes.ok).toBe(true);

      // 7. Live KEK re-wrap rotation (V1 -> V2) + V2-only verification & decrypt!
      const rotationSummary = await rotateVaultCredentials({
        keyring: keyringDualV2,
        mode: "KEK_REWRAP",
        credentialPublicIds: createdCredentialPublicIds,
      });
      expect(rotationSummary.rotated).toBe(2);
      expect(rotationSummary.failed.length).toBe(0);

      const verifySummary = await verifyVaultKeyIntegrity({
        keyring: keyringV2Only,
      });
      expect(verifySummary.failures.length).toBe(0);
      expect(verifySummary.olderVersionsStillInUse).toEqual([]);

      const revealAfterRotate = await accessCredentialFieldSecretService(
        memberActor,
        {
          credentialPublicId: credPublicId,
          fieldPublicId: passwordField.publicId,
          mode: "REVEAL",
        },
        testCtx,
        { keyringOverride: keyringV2Only },
      );
      expect(revealAfterRotate.ok).toBe(true);
      expect(revealAfterRotate.data?.value).toBe("EPHEMERAL_SENTINEL_PWD_998811");

      // 8. Verify audit trail integrity & zero secret leakage
      const credAudits = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.credentialPublicId, credPublicId));
      const auditJson = JSON.stringify(credAudits);
      expect(auditJson).not.toContain("EPHEMERAL_SENTINEL_PWD_998811");
      expect(auditJson).not.toContain("EPHEMERAL_SENTINEL_API_776655");
      expect(auditJson).not.toContain("sentinel-recovery@example.test");
      expect(auditJson).not.toContain("EPHEMERAL_SENTINEL_NOTE_443322");

      expect(credAudits.some((a) => a.action === "CREDENTIAL_CREATED")).toBe(true);
      expect(credAudits.some((a) => a.action === "CREDENTIAL_REVEALED")).toBe(true);
      expect(
        credAudits.some(
          (a) =>
            a.action === "CREDENTIAL_COPIED" &&
            (a.metadataJson as Record<string, unknown> | null)
              ?.credentialStatus === "ARCHIVED",
        ),
      ).toBe(true);
      expect(credAudits.some((a) => a.action === "CREDENTIAL_ARCHIVED")).toBe(true);
      expect(credAudits.some((a) => a.action === "CREDENTIAL_RESTORED")).toBe(true);
      expect(credAudits.some((a) => a.action === "CREDENTIAL_KEY_ROTATED")).toBe(
        true,
      );
    }, 45_000);
  },
);
