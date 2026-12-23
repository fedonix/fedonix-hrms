import { and, eq, inArray, ne } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { credentialFields, credentials, projects } from "@/db/schema";
import {
  AUDIT_ACTIONS,
  buildSafeCredentialAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import {
  decryptFieldValue,
  encryptFieldValue,
  generateDataEncryptionKey,
  rewrapDekEnvelope,
  unwrapDek,
  wrapDek,
} from "@/server/crypto/envelope";
import type { VaultKeyring } from "@/server/crypto/keyring";

if (typeof window !== "undefined") {
  throw new Error(
    "src/server/crypto/rotation.ts must never be imported on the client.",
  );
}

export type KeyRotationMode = "KEK_REWRAP" | "DEK_ROTATE";

export interface RotationSummary {
  mode: KeyRotationMode;
  targetKekVersion: number;
  scanned: number;
  rotated: number;
  skipped: number;
  failed: Array<{ credentialCode: string; error: string }>;
}

export interface KeyVerificationSummary {
  totalCredentials: number;
  verified: number;
  versionDistribution: Record<number, number>;
  failures: Array<{
    credentialCode: string;
    kekKeyVersion: number;
    error: string;
  }>;
  olderVersionsStillInUse: number[];
}

/**
 * Re-wraps credential DEKs to keyring.activeVersion (KEK_REWRAP) without
 * decrypting individual credential fields, OR performs full DEK + field
 * re-encryption (DEK_ROTATE) for incident recovery.
 */
export async function rotateVaultCredentials(params: {
  keyring: VaultKeyring;
  mode: KeyRotationMode;
  credentialPublicIds?: string[];
  actorUsername?: string;
  dbOverride?: AppDatabase;
}): Promise<RotationSummary> {
  const db = params.dbOverride ?? getDb();
  const targetVersion = params.keyring.activeVersion;
  const actorUsername = params.actorUsername ?? "cli:vault-rotate";

  const conditions = [];
  if (params.mode === "KEK_REWRAP") {
    conditions.push(ne(credentials.kekKeyVersion, targetVersion));
  }
  if (params.credentialPublicIds && params.credentialPublicIds.length > 0) {
    conditions.push(inArray(credentials.publicId, params.credentialPublicIds));
  }

  const candidates = await db
    .select({
      id: credentials.id,
      publicId: credentials.publicId,
      credentialCode: credentials.credentialCode,
      projectId: credentials.projectId,
      kekKeyVersion: credentials.kekKeyVersion,
    })
    .from(credentials)
    .where(conditions.length > 0 ? and(...conditions) : undefined);

  const summary: RotationSummary = {
    mode: params.mode,
    targetKekVersion: targetVersion,
    scanned: candidates.length,
    rotated: 0,
    skipped: 0,
    failed: [],
  };

  for (const candidate of candidates) {
    try {
      const didRotate = await db.transaction(async (tx) => {
        const lockedRows = await tx
          .select()
          .from(credentials)
          .where(eq(credentials.id, candidate.id))
          .for("update");
        const cred = lockedRows[0];
        if (!cred) return false;

        if (
          params.mode === "KEK_REWRAP" &&
          cred.kekKeyVersion === targetVersion
        ) {
          return false;
        }

        const projectPublicId = cred.projectId
          ? ((
              await tx
                .select({ publicId: projects.publicId })
                .from(projects)
                .where(eq(projects.id, cred.projectId))
                .limit(1)
            )[0]?.publicId ?? null)
          : null;

        const previousKeyVersion = cred.kekKeyVersion;

        if (params.mode === "KEK_REWRAP") {
          const rewrapped = rewrapDekEnvelope({
            encryptedDek: cred.encryptedDek,
            dekIv: cred.dekIv,
            dekAuthTag: cred.dekAuthTag,
            keyring: params.keyring,
            credentialPublicId: cred.publicId,
            currentKekKeyVersion: cred.kekKeyVersion,
            dekVersion: cred.dekVersion,
            envelopeVersion: cred.envelopeVersion,
            targetKekKeyVersion: targetVersion,
          });

          await tx
            .update(credentials)
            .set({
              kekKeyVersion: rewrapped.kekKeyVersion,
              encryptedDek: rewrapped.encryptedDek,
              dekIv: rewrapped.dekIv,
              dekAuthTag: rewrapped.dekAuthTag,
            })
            .where(eq(credentials.id, cred.id));
        } else {
          // Emergency full DEK rotation + field re-encryption
          const oldDek = unwrapDek({
            encryptedDek: cred.encryptedDek,
            dekIv: cred.dekIv,
            dekAuthTag: cred.dekAuthTag,
            keyring: params.keyring,
            credentialPublicId: cred.publicId,
            kekKeyVersion: cred.kekKeyVersion,
            dekVersion: cred.dekVersion,
            envelopeVersion: cred.envelopeVersion,
          });
          const newDek = generateDataEncryptionKey();

          try {
            const encryptedFields = await tx
              .select()
              .from(credentialFields)
              .where(
                and(
                  eq(credentialFields.credentialId, cred.id),
                  eq(credentialFields.isEncrypted, true),
                ),
              );

            for (const field of encryptedFields) {
              if (!field.encryptedValue || !field.iv || !field.authTag) {
                throw new Error(
                  `Corrupt encrypted field ${field.publicId} missing envelope metadata.`,
                );
              }
              const plaintext = decryptFieldValue({
                encryptedValue: field.encryptedValue,
                iv: field.iv,
                authTag: field.authTag,
                dek: oldDek,
                credentialPublicId: cred.publicId,
                fieldPublicId: field.publicId,
                fieldScope: field.fieldScope,
                fieldType: field.fieldType,
                envelopeVersion: cred.envelopeVersion,
              });

              const reEncrypted = encryptFieldValue({
                plaintext,
                dek: newDek,
                credentialPublicId: cred.publicId,
                fieldPublicId: field.publicId,
                fieldScope: field.fieldScope,
                fieldType: field.fieldType,
                envelopeVersion: cred.envelopeVersion,
              });

              await tx
                .update(credentialFields)
                .set({
                  encryptedValue: reEncrypted.encryptedValue,
                  iv: reEncrypted.iv,
                  authTag: reEncrypted.authTag,
                })
                .where(eq(credentialFields.id, field.id));
            }

            const nextDekVersion = cred.dekVersion + 1;
            const wrapped = wrapDek({
              dek: newDek,
              keyring: params.keyring,
              credentialPublicId: cred.publicId,
              dekVersion: nextDekVersion,
              kekKeyVersion: targetVersion,
              envelopeVersion: cred.envelopeVersion,
            });

            await tx
              .update(credentials)
              .set({
                kekKeyVersion: wrapped.kekKeyVersion,
                dekVersion: nextDekVersion,
                encryptedDek: wrapped.encryptedDek,
                dekIv: wrapped.dekIv,
                dekAuthTag: wrapped.dekAuthTag,
              })
              .where(eq(credentials.id, cred.id));
          } finally {
            oldDek.fill(0);
            newDek.fill(0);
          }
        }

        await writeAuditLog(
          {
            actorUserId: null,
            actorUsername,
            actorRole: "SYSTEM",
            action: AUDIT_ACTIONS.CREDENTIAL_KEY_ROTATED,
            entityType: "CREDENTIAL",
            entityId: cred.publicId,
            projectPublicId,
            credentialPublicId: cred.publicId,
            metadata: buildSafeCredentialAuditMetadata({
              credentialCode: cred.credentialCode,
              previousKeyVersion,
              newKeyVersion: targetVersion,
              rotationMode: params.mode,
            }),
            ipAddress: "local-cli",
            userAgent: "vault-rotation-cli",
          },
          tx,
        );

        return true;
      });

      if (didRotate) summary.rotated += 1;
      else summary.skipped += 1;
    } catch (error) {
      summary.failed.push({
        credentialCode: candidate.credentialCode,
        error: error instanceof Error ? error.message : "Rotation failed.",
      });
    }
  }

  return summary;
}

/**
 * Verifies that every credential's wrapped DEK unwraps cleanly under the
 * configured keyring without ever outputting plaintext values.
 */
export async function verifyVaultKeyIntegrity(params: {
  keyring: VaultKeyring;
  dbOverride?: AppDatabase;
}): Promise<KeyVerificationSummary> {
  const db = params.dbOverride ?? getDb();
  const rows = await db
    .select({
      publicId: credentials.publicId,
      credentialCode: credentials.credentialCode,
      envelopeVersion: credentials.envelopeVersion,
      kekKeyVersion: credentials.kekKeyVersion,
      dekVersion: credentials.dekVersion,
      encryptedDek: credentials.encryptedDek,
      dekIv: credentials.dekIv,
      dekAuthTag: credentials.dekAuthTag,
    })
    .from(credentials);

  const versionDistribution: Record<number, number> = {};
  const failures: KeyVerificationSummary["failures"] = [];
  let verified = 0;

  for (const row of rows) {
    versionDistribution[row.kekKeyVersion] =
      (versionDistribution[row.kekKeyVersion] ?? 0) + 1;
    try {
      const dek = unwrapDek({
        encryptedDek: row.encryptedDek,
        dekIv: row.dekIv,
        dekAuthTag: row.dekAuthTag,
        keyring: params.keyring,
        credentialPublicId: row.publicId,
        kekKeyVersion: row.kekKeyVersion,
        dekVersion: row.dekVersion,
        envelopeVersion: row.envelopeVersion,
      });
      dek.fill(0);
      verified += 1;
    } catch (error) {
      failures.push({
        credentialCode: row.credentialCode,
        kekKeyVersion: row.kekKeyVersion,
        error: error instanceof Error ? error.message : "Unwrap failed.",
      });
    }
  }

  const olderVersionsStillInUse = Object.keys(versionDistribution)
    .map((v) => Number.parseInt(v, 10))
    .filter((v) => v !== params.keyring.activeVersion)
    .sort((a, b) => a - b);

  return {
    totalCredentials: rows.length,
    verified,
    versionDistribution,
    failures,
    olderVersionsStillInUse,
  };
}
