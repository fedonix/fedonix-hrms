import { and, count, eq, gte, inArray, sql } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb, type AppDatabase } from "@/db";
import {
  auditLogs,
  clients,
  credentialFields,
  credentials,
  projects,
  type CredentialFieldScope,
  type CredentialFieldType,
  type CredentialStatus,
} from "@/db/schema";
import {
  createCredentialSchema,
  credentialIdActionSchema,
  STANDARD_FIELD_KEYS,
  updateCredentialSchema,
} from "@/lib/validators/credentials";
import {
  AUDIT_ACTIONS,
  buildSafeCredentialAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextCredentialCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import {
  decryptFieldValue,
  encryptFieldValue,
  ENVELOPE_VERSION_V1,
  generateDataEncryptionKey,
  withUnwrappedDek,
  wrapDek,
} from "@/server/crypto/envelope";
import {
  loadVaultKeyring,
  VaultCryptoError,
  zeroizeKeyring,
  type VaultKeyring,
} from "@/server/crypto/keyring";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

if (typeof window !== "undefined") {
  throw new Error(
    "src/server/services/credentials.ts must never be imported on the client.",
  );
}

export const CREDENTIAL_ACCESS_RATE_LIMIT_MAX = 30;
export const CREDENTIAL_ACCESS_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const REVEAL_AUTO_HIDE_SECONDS = 30;

function zodFieldErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

function acquireKeyring(override?: VaultKeyring): {
  keyring: VaultKeyring;
  shouldZeroize: boolean;
} {
  if (override) {
    return { keyring: override, shouldZeroize: false };
  }
  return { keyring: loadVaultKeyring(), shouldZeroize: true };
}

export interface SecretAccessResult {
  ok: boolean;
  httpStatus: 200 | 400 | 404 | 429 | 500 | 503;
  code?: string;
  error?: string;
  data?: {
    fieldPublicId: string;
    credentialPublicId: string;
    label: string;
    credentialStatus: CredentialStatus;
    value: string;
    autoHideSeconds: number;
  };
}

/**
 * Fail-closed per-user rate limit check backed by TiDB audit_logs.
 * If the rate-limit query fails, throws so secret access is denied.
 */
export async function checkCredentialAccessRateLimit(params: {
  actorUserId: number;
  maxRequests?: number;
  windowMs?: number;
  dbOverride?: AppDatabase;
  rateLimitCounterOverride?: (userId: number, since: Date) => Promise<number>;
}): Promise<{ allowed: boolean; recentCount: number; limit: number }> {
  const limit = params.maxRequests ?? CREDENTIAL_ACCESS_RATE_LIMIT_MAX;
  const windowMs = params.windowMs ?? CREDENTIAL_ACCESS_RATE_LIMIT_WINDOW_MS;
  const since = new Date(Date.now() - windowMs);

  let recentCount: number;
  if (params.rateLimitCounterOverride) {
    recentCount = await params.rateLimitCounterOverride(
      params.actorUserId,
      since,
    );
  } else {
    const db = params.dbOverride ?? getDb();
    const rows = await db
      .select({ total: count() })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.actorUserId, params.actorUserId),
          inArray(auditLogs.action, [
            AUDIT_ACTIONS.CREDENTIAL_REVEALED,
            AUDIT_ACTIONS.CREDENTIAL_COPIED,
          ]),
          gte(auditLogs.createdAt, since),
        ),
      );
    recentCount = Number(rows[0]?.total ?? 0);
  }

  return {
    allowed: recentCount < limit,
    recentCount,
    limit,
  };
}

export async function createCredentialService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: { keyringOverride?: VaultKeyring },
): Promise<
  ServiceResult<{
    publicId: string;
    credentialCode: string;
    clientPublicId: string;
    projectPublicId: string | null;
    recordVersion: number;
  }>
> {
  const parsed = createCredentialSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid credential details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  let ringHandle: { keyring: VaultKeyring; shouldZeroize: boolean };
  try {
    ringHandle = acquireKeyring(options?.keyringOverride);
  } catch (error) {
    if (error instanceof VaultCryptoError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "Vault encryption is not available." };
  }

  const db = getDb();
  const data = parsed.data;

  try {
    // 1. Client is strictly required and must be ACTIVE on create
    const clientRows = await db
      .select({
        id: clients.id,
        publicId: clients.publicId,
        clientCode: clients.clientCode,
        status: clients.status,
      })
      .from(clients)
      .where(eq(clients.publicId, data.clientPublicId))
      .limit(1);

    const client = clientRows[0];
    if (!client) {
      return {
        ok: false,
        error: "Selected client was not found.",
        fieldErrors: { clientPublicId: "Selected client was not found." },
      };
    }
    if (client.status !== "ACTIVE") {
      return {
        ok: false,
        error:
          "Archived clients cannot receive new credentials. Restore the client first.",
        fieldErrors: {
          clientPublicId: "Archived clients cannot receive new credentials.",
        },
      };
    }

    // 2. Project is optional; if supplied, MUST exist and belong to the selected client
    let resolvedProject: { id: number; publicId: string } | null = null;
    if (data.projectPublicId) {
      const projectRows = await db
        .select({
          id: projects.id,
          publicId: projects.publicId,
          clientId: projects.clientId,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .limit(1);

      const proj = projectRows[0];
      if (!proj) {
        return {
          ok: false,
          error: "Selected project was not found.",
          fieldErrors: { projectPublicId: "Selected project was not found." },
        };
      }
      if (proj.clientId !== client.id) {
        return {
          ok: false,
          error:
            "Selected project does not belong to the selected client. Choose a matching project or leave project unassigned.",
          fieldErrors: {
            projectPublicId:
              "Project does not belong to the selected client.",
          },
        };
      }
      resolvedProject = { id: proj.id, publicId: proj.publicId };
    }

    const created = await runWithSequenceRetry(async () => {
      const credentialPublicId = ulid();
      const dek = generateDataEncryptionKey();

      try {
        const wrappedDek = wrapDek({
          dek,
          keyring: ringHandle.keyring,
          credentialPublicId,
          dekVersion: 1,
          envelopeVersion: ENVELOPE_VERSION_V1,
        });

        // Prepare field inserts (standard protected + dynamic custom fields)
        interface PendingFieldInsert {
          publicId: string;
          fieldScope: CredentialFieldScope;
          fieldKey: string | null;
          label: string;
          fieldType: CredentialFieldType;
          isEncrypted: boolean;
          plainValue: string | null;
          encryptedValue: string | null;
          iv: string | null;
          authTag: string | null;
          includeInHandover: boolean;
          sortOrder: number;
        }

        const pendingFields: PendingFieldInsert[] = [];
        let sortOrder = 0;

        const addStandardEncrypted = (params: {
          fieldScope: CredentialFieldScope;
          fieldKey: string;
          label: string;
          fieldType: CredentialFieldType;
          plaintext: string | null;
          includeInHandover: boolean;
        }) => {
          if (!params.plaintext) return;
          const fieldPublicId = ulid();
          const enc = encryptFieldValue({
            plaintext: params.plaintext,
            dek,
            credentialPublicId,
            fieldPublicId,
            fieldScope: params.fieldScope,
            fieldType: params.fieldType,
            envelopeVersion: ENVELOPE_VERSION_V1,
          });
          pendingFields.push({
            publicId: fieldPublicId,
            fieldScope: params.fieldScope,
            fieldKey: params.fieldKey,
            label: params.label,
            fieldType: params.fieldType,
            isEncrypted: true,
            plainValue: null,
            encryptedValue: enc.encryptedValue,
            iv: enc.iv,
            authTag: enc.authTag,
            includeInHandover: params.includeInHandover,
            sortOrder: sortOrder++,
          });
        };

        addStandardEncrypted({
          fieldScope: "STANDARD_PASSWORD",
          fieldKey: STANDARD_FIELD_KEYS.PASSWORD,
          label: "Password",
          fieldType: "SECRET",
          plaintext: data.password,
          includeInHandover: data.passwordIncludeInHandover,
        });
        addStandardEncrypted({
          fieldScope: "RECOVERY",
          fieldKey: STANDARD_FIELD_KEYS.RECOVERY_EMAIL,
          label: "Recovery Email",
          fieldType: "EMAIL",
          plaintext: data.recoveryEmail,
          includeInHandover: false,
        });
        addStandardEncrypted({
          fieldScope: "RECOVERY",
          fieldKey: STANDARD_FIELD_KEYS.RECOVERY_PHONE,
          label: "Recovery Phone",
          fieldType: "TEXT",
          plaintext: data.recoveryPhone,
          includeInHandover: false,
        });
        addStandardEncrypted({
          fieldScope: "INTERNAL_NOTE",
          fieldKey: STANDARD_FIELD_KEYS.NOTES,
          label: "Internal Notes",
          fieldType: "TEXT",
          plaintext: data.notes,
          includeInHandover: false,
        });

        for (const cf of data.customFields) {
          const fieldPublicId = ulid();
          const mustEncrypt = cf.fieldType === "SECRET" || cf.isEncrypted;
          if (mustEncrypt) {
            const enc = encryptFieldValue({
              plaintext: cf.value,
              dek,
              credentialPublicId,
              fieldPublicId,
              fieldScope: "CUSTOM",
              fieldType: cf.fieldType,
              envelopeVersion: ENVELOPE_VERSION_V1,
            });
            pendingFields.push({
              publicId: fieldPublicId,
              fieldScope: "CUSTOM",
              fieldKey: null,
              label: cf.label,
              fieldType: cf.fieldType,
              isEncrypted: true,
              plainValue: null,
              encryptedValue: enc.encryptedValue,
              iv: enc.iv,
              authTag: enc.authTag,
              includeInHandover: cf.includeInHandover,
              sortOrder: sortOrder++,
            });
          } else {
            pendingFields.push({
              publicId: fieldPublicId,
              fieldScope: "CUSTOM",
              fieldKey: null,
              label: cf.label,
              fieldType: cf.fieldType,
              isEncrypted: false,
              plainValue: cf.value,
              encryptedValue: null,
              iv: null,
              authTag: null,
              includeInHandover: cf.includeInHandover,
              sortOrder: sortOrder++,
            });
          }
        }

        const secretFieldCount = pendingFields.filter(
          (f) => f.isEncrypted,
        ).length;

        return await db.transaction(async (tx) => {
          const credentialCode = await allocateNextCredentialCode(tx);

          await tx.insert(credentials).values({
            publicId: credentialPublicId,
            credentialCode,
            clientId: client.id,
            projectId: resolvedProject ? resolvedProject.id : null,
            name: data.name,
            platform: data.platform,
            category: data.category,
            loginUrl: data.loginUrl,
            username: data.username,
            email: data.email,
            accountId: data.accountId,
            envelopeVersion: wrappedDek.envelopeVersion,
            kekKeyVersion: wrappedDek.kekKeyVersion,
            dekVersion: wrappedDek.dekVersion,
            encryptedDek: wrappedDek.encryptedDek,
            dekIv: wrappedDek.dekIv,
            dekAuthTag: wrappedDek.dekAuthTag,
            handoverEligible: data.handoverEligible,
            recordVersion: 1,
            status: "ACTIVE",
            createdByUserId: actor.id,
            updatedByUserId: actor.id,
          });

          if (pendingFields.length > 0) {
            const insertedRows = await tx
              .select({ id: credentials.id })
              .from(credentials)
              .where(eq(credentials.publicId, credentialPublicId))
              .limit(1);
            const inserted = insertedRows[0];
            if (!inserted) {
              throw new Error("Failed to resolve inserted credential.");
            }

            await tx.insert(credentialFields).values(
              pendingFields.map((f) => ({
                ...f,
                credentialId: inserted.id,
                updatedByUserId: actor.id,
              })),
            );
          }

          await writeAuditLog(
            {
              actorUserId: actor.id,
              actorUsername: actor.username,
              actorRole: actor.role,
              action: AUDIT_ACTIONS.CREDENTIAL_CREATED,
              entityType: "CREDENTIAL",
              entityId: credentialPublicId,
              projectPublicId: resolvedProject?.publicId ?? null,
              credentialPublicId,
              metadata: buildSafeCredentialAuditMetadata({
                credentialCode,
                credentialName: data.name,
                platform: data.platform,
                category: data.category,
                clientPublicId: client.publicId,
                clientCode: client.clientCode,
                projectPublicId: resolvedProject?.publicId ?? null,
                credentialStatus: "ACTIVE",
                hasPassword: Boolean(data.password),
                customFieldCount: data.customFields.length,
                secretFieldCount,
                kekKeyVersion: wrappedDek.kekKeyVersion,
                handoverEligible: data.handoverEligible,
              }),
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
            },
            tx,
          );

          return {
            publicId: credentialPublicId,
            credentialCode,
            clientPublicId: client.publicId,
            projectPublicId: resolvedProject?.publicId ?? null,
            recordVersion: 1,
          };
        });
      } finally {
        dek.fill(0);
      }
    });

    return {
      ok: true,
      message: `Credential "${data.name}" (${created.credentialCode}) saved securely.`,
      data: created,
    };
  } finally {
    if (ringHandle.shouldZeroize) {
      zeroizeKeyring(ringHandle.keyring);
    }
  }
}

export async function updateCredentialService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: { keyringOverride?: VaultKeyring },
): Promise<
  ServiceResult<{
    publicId: string;
    credentialCode: string;
    recordVersion: number;
    previousProjectPublicId: string | null;
    newProjectPublicId: string | null;
  }>
> {
  const parsed = updateCredentialSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid credential update.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  let ringHandle: { keyring: VaultKeyring; shouldZeroize: boolean };
  try {
    ringHandle = acquireKeyring(options?.keyringOverride);
  } catch (error) {
    if (error instanceof VaultCryptoError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "Vault encryption is not available." };
  }

  const db = getDb();
  const data = parsed.data;

  try {
    const existingRows = await db
      .select({
        credential: credentials,
        clientPublicId: clients.publicId,
        projectPublicId: projects.publicId,
      })
      .from(credentials)
      .innerJoin(clients, eq(credentials.clientId, clients.id))
      .leftJoin(projects, eq(credentials.projectId, projects.id))
      .where(eq(credentials.publicId, data.credentialPublicId))
      .limit(1);

    const existingRow = existingRows[0];
    if (!existingRow) {
      return { ok: false, error: "Credential not found." };
    }

    const existing = existingRow.credential;
    if (existing.status === "ARCHIVED") {
      return {
        ok: false,
        error:
          "Archived credentials cannot be edited directly. Restore the credential first.",
      };
    }

    if (existing.recordVersion !== data.expectedRecordVersion) {
      return {
        ok: false,
        error:
          "This credential was modified by another team member while you were editing. Refresh the page and retry your changes.",
      };
    }

    // Validate client (if changed, target client must be ACTIVE)
    let targetClientId = existing.clientId;
    let targetClientPublicId = existingRow.clientPublicId;
    if (data.clientPublicId !== existingRow.clientPublicId) {
      const nextClientRows = await db
        .select({
          id: clients.id,
          publicId: clients.publicId,
          status: clients.status,
        })
        .from(clients)
        .where(eq(clients.publicId, data.clientPublicId))
        .limit(1);
      const nextClient = nextClientRows[0];
      if (!nextClient) {
        return {
          ok: false,
          error: "Selected client was not found.",
          fieldErrors: { clientPublicId: "Selected client was not found." },
        };
      }
      if (nextClient.status !== "ACTIVE") {
        return {
          ok: false,
          error: "Cannot move a credential to an archived client.",
          fieldErrors: {
            clientPublicId: "Cannot move a credential to an archived client.",
          },
        };
      }
      targetClientId = nextClient.id;
      targetClientPublicId = nextClient.publicId;
    }

    // Validate optional project ownership against targetClientId
    let targetProjectId: number | null = null;
    let targetProjectPublicId: string | null = null;
    if (data.projectPublicId) {
      const projRows = await db
        .select({
          id: projects.id,
          publicId: projects.publicId,
          clientId: projects.clientId,
        })
        .from(projects)
        .where(eq(projects.publicId, data.projectPublicId))
        .limit(1);
      const proj = projRows[0];
      if (!proj) {
        return {
          ok: false,
          error: "Selected project was not found.",
          fieldErrors: { projectPublicId: "Selected project was not found." },
        };
      }
      if (proj.clientId !== targetClientId) {
        return {
          ok: false,
          error: "Selected project does not belong to the selected client.",
          fieldErrors: {
            projectPublicId:
              "Project must belong to the selected client.",
          },
        };
      }
      targetProjectId = proj.id;
      targetProjectPublicId = proj.publicId;
    }

    const existingFields = await db
      .select()
      .from(credentialFields)
      .where(eq(credentialFields.credentialId, existing.id));

    const existingByKey = new Map(
      existingFields
        .filter((f) => f.fieldKey !== null)
        .map((f) => [f.fieldKey!, f]),
    );
    const existingCustomByPublicId = new Map(
      existingFields
        .filter((f) => f.fieldScope === "CUSTOM")
        .map((f) => [f.publicId, f]),
    );

    const changedMetadataFields: string[] = [];
    if (existing.clientId !== targetClientId) changedMetadataFields.push("client");
    if (existing.projectId !== targetProjectId) changedMetadataFields.push("project");
    if (existing.name !== data.name) changedMetadataFields.push("name");
    if (existing.platform !== data.platform) changedMetadataFields.push("platform");
    if (existing.category !== data.category) changedMetadataFields.push("category");
    if (existing.loginUrl !== data.loginUrl) changedMetadataFields.push("loginUrl");
    if (existing.username !== data.username) changedMetadataFields.push("username");
    if (existing.email !== data.email) changedMetadataFields.push("email");
    if (existing.accountId !== data.accountId) changedMetadataFields.push("accountId");
    if (existing.handoverEligible !== data.handoverEligible) {
      changedMetadataFields.push("handoverEligible");
    }

    const addedFieldLabels: string[] = [];
    const updatedFieldLabels: string[] = [];
    const removedFieldLabels: string[] = [];

    const nextRecordVersion = existing.recordVersion + 1;

    try {
      await withUnwrappedDek(
        {
          encryptedDek: existing.encryptedDek,
          dekIv: existing.dekIv,
          dekAuthTag: existing.dekAuthTag,
          keyring: ringHandle.keyring,
          credentialPublicId: existing.publicId,
          kekKeyVersion: existing.kekKeyVersion,
          dekVersion: existing.dekVersion,
          envelopeVersion: existing.envelopeVersion,
        },
        async (dek) => {
          await db.transaction(async (tx) => {
            // Atomic optimistic concurrency guard
            const [updateHeader] = await tx
              .update(credentials)
              .set({
                clientId: targetClientId,
                projectId: targetProjectId,
                name: data.name,
                platform: data.platform,
                category: data.category,
                loginUrl: data.loginUrl,
                username: data.username,
                email: data.email,
                accountId: data.accountId,
                handoverEligible: data.handoverEligible,
                recordVersion: sql`${credentials.recordVersion} + 1`,
                updatedByUserId: actor.id,
              })
              .where(
                and(
                  eq(credentials.id, existing.id),
                  eq(credentials.recordVersion, data.expectedRecordVersion),
                  eq(credentials.status, "ACTIVE"),
                ),
              );

            if ((updateHeader?.affectedRows ?? 0) === 0) {
              throw new Error("CONCURRENT_MODIFICATION");
            }

            // Reconcile standard encrypted slots
            const standardOps: Array<{
              key: string;
              scope: CredentialFieldScope;
              label: string;
              type: CredentialFieldType;
              edit: { mode: "KEEP_EXISTING" | "REPLACE" | "CLEAR"; value?: string | null };
              includeInHandover: boolean;
              sortOrder: number;
            }> = [
              {
                key: STANDARD_FIELD_KEYS.PASSWORD,
                scope: "STANDARD_PASSWORD",
                label: "Password",
                type: "SECRET",
                edit: data.password,
                includeInHandover: data.passwordIncludeInHandover,
                sortOrder: 0,
              },
              {
                key: STANDARD_FIELD_KEYS.RECOVERY_EMAIL,
                scope: "RECOVERY",
                label: "Recovery Email",
                type: "EMAIL",
                edit: data.recoveryEmail,
                includeInHandover: false,
                sortOrder: 1,
              },
              {
                key: STANDARD_FIELD_KEYS.RECOVERY_PHONE,
                scope: "RECOVERY",
                label: "Recovery Phone",
                type: "TEXT",
                edit: data.recoveryPhone,
                includeInHandover: false,
                sortOrder: 2,
              },
              {
                key: STANDARD_FIELD_KEYS.NOTES,
                scope: "INTERNAL_NOTE",
                label: "Internal Notes",
                type: "TEXT",
                edit: data.notes,
                includeInHandover: false,
                sortOrder: 3,
              },
            ];

            for (const op of standardOps) {
              const cur = existingByKey.get(op.key);
              if (op.edit.mode === "CLEAR") {
                if (cur) {
                  await tx
                    .delete(credentialFields)
                    .where(eq(credentialFields.id, cur.id));
                  removedFieldLabels.push(op.label);
                }
              } else if (op.edit.mode === "REPLACE" && op.edit.value) {
                const targetPublicId = cur?.publicId ?? ulid();
                const enc = encryptFieldValue({
                  plaintext: op.edit.value,
                  dek,
                  credentialPublicId: existing.publicId,
                  fieldPublicId: targetPublicId,
                  fieldScope: op.scope,
                  fieldType: op.type,
                  envelopeVersion: existing.envelopeVersion,
                });

                if (cur) {
                  await tx
                    .update(credentialFields)
                    .set({
                      encryptedValue: enc.encryptedValue,
                      iv: enc.iv,
                      authTag: enc.authTag,
                      plainValue: null,
                      isEncrypted: true,
                      includeInHandover: op.includeInHandover,
                      updatedByUserId: actor.id,
                    })
                    .where(eq(credentialFields.id, cur.id));
                  updatedFieldLabels.push(op.label);
                } else {
                  await tx.insert(credentialFields).values({
                    publicId: targetPublicId,
                    credentialId: existing.id,
                    fieldScope: op.scope,
                    fieldKey: op.key,
                    label: op.label,
                    fieldType: op.type,
                    isEncrypted: true,
                    plainValue: null,
                    encryptedValue: enc.encryptedValue,
                    iv: enc.iv,
                    authTag: enc.authTag,
                    includeInHandover: op.includeInHandover,
                    sortOrder: op.sortOrder,
                    updatedByUserId: actor.id,
                  });
                  addedFieldLabels.push(op.label);
                }
              } else if (
                op.edit.mode === "KEEP_EXISTING" &&
                cur &&
                cur.includeInHandover !== op.includeInHandover
              ) {
                await tx
                  .update(credentialFields)
                  .set({
                    includeInHandover: op.includeInHandover,
                    updatedByUserId: actor.id,
                  })
                  .where(eq(credentialFields.id, cur.id));
                updatedFieldLabels.push(op.label);
              }
            }

            // Reconcile custom fields
            const retainedCustomIds = new Set<string>();
            let customSortOrder = 10;

            for (const cf of data.customFields) {
              const mustEncrypt = cf.fieldType === "SECRET" || cf.isEncrypted;
              const existingCustom = cf.publicId
                ? existingCustomByPublicId.get(cf.publicId)
                : undefined;

              if (existingCustom) {
                retainedCustomIds.add(existingCustom.publicId);
                const needsRecomputeValue =
                  cf.valueMode === "REPLACE" ||
                  existingCustom.fieldType !== cf.fieldType ||
                  existingCustom.isEncrypted !== mustEncrypt;

                if (needsRecomputeValue) {
                  let plaintextToUse: string;
                  if (cf.valueMode === "REPLACE" && cf.value) {
                    plaintextToUse = cf.value;
                  } else if (existingCustom.isEncrypted) {
                    if (
                      !existingCustom.encryptedValue ||
                      !existingCustom.iv ||
                      !existingCustom.authTag
                    ) {
                      throw new VaultCryptoError(
                        "VAULT_DECRYPT_FAILED",
                        "Existing encrypted field metadata is incomplete.",
                      );
                    }
                    plaintextToUse = decryptFieldValue({
                      encryptedValue: existingCustom.encryptedValue,
                      iv: existingCustom.iv,
                      authTag: existingCustom.authTag,
                      dek,
                      credentialPublicId: existing.publicId,
                      fieldPublicId: existingCustom.publicId,
                      fieldScope: "CUSTOM",
                      fieldType: existingCustom.fieldType,
                      envelopeVersion: existing.envelopeVersion,
                    });
                  } else {
                    plaintextToUse = existingCustom.plainValue ?? "";
                  }

                  if (mustEncrypt) {
                    const enc = encryptFieldValue({
                      plaintext: plaintextToUse,
                      dek,
                      credentialPublicId: existing.publicId,
                      fieldPublicId: existingCustom.publicId,
                      fieldScope: "CUSTOM",
                      fieldType: cf.fieldType,
                      envelopeVersion: existing.envelopeVersion,
                    });
                    await tx
                      .update(credentialFields)
                      .set({
                        label: cf.label,
                        fieldType: cf.fieldType,
                        isEncrypted: true,
                        plainValue: null,
                        encryptedValue: enc.encryptedValue,
                        iv: enc.iv,
                        authTag: enc.authTag,
                        includeInHandover: cf.includeInHandover,
                        sortOrder: customSortOrder++,
                        updatedByUserId: actor.id,
                      })
                      .where(eq(credentialFields.id, existingCustom.id));
                  } else {
                    await tx
                      .update(credentialFields)
                      .set({
                        label: cf.label,
                        fieldType: cf.fieldType,
                        isEncrypted: false,
                        plainValue: plaintextToUse,
                        encryptedValue: null,
                        iv: null,
                        authTag: null,
                        includeInHandover: cf.includeInHandover,
                        sortOrder: customSortOrder++,
                        updatedByUserId: actor.id,
                      })
                      .where(eq(credentialFields.id, existingCustom.id));
                  }
                  updatedFieldLabels.push(cf.label);
                } else {
                  const metaChanged =
                    existingCustom.label !== cf.label ||
                    existingCustom.includeInHandover !== cf.includeInHandover ||
                    existingCustom.sortOrder !== customSortOrder;
                  if (metaChanged) {
                    await tx
                      .update(credentialFields)
                      .set({
                        label: cf.label,
                        includeInHandover: cf.includeInHandover,
                        sortOrder: customSortOrder,
                        updatedByUserId: actor.id,
                      })
                      .where(eq(credentialFields.id, existingCustom.id));
                    updatedFieldLabels.push(cf.label);
                  }
                  customSortOrder += 1;
                }
              } else {
                // Newly added custom field
                const newFieldPublicId = ulid();
                const valueStr = cf.value ?? "";
                if (mustEncrypt) {
                  const enc = encryptFieldValue({
                    plaintext: valueStr,
                    dek,
                    credentialPublicId: existing.publicId,
                    fieldPublicId: newFieldPublicId,
                    fieldScope: "CUSTOM",
                    fieldType: cf.fieldType,
                    envelopeVersion: existing.envelopeVersion,
                  });
                  await tx.insert(credentialFields).values({
                    publicId: newFieldPublicId,
                    credentialId: existing.id,
                    fieldScope: "CUSTOM",
                    fieldKey: null,
                    label: cf.label,
                    fieldType: cf.fieldType,
                    isEncrypted: true,
                    plainValue: null,
                    encryptedValue: enc.encryptedValue,
                    iv: enc.iv,
                    authTag: enc.authTag,
                    includeInHandover: cf.includeInHandover,
                    sortOrder: customSortOrder++,
                    updatedByUserId: actor.id,
                  });
                } else {
                  await tx.insert(credentialFields).values({
                    publicId: newFieldPublicId,
                    credentialId: existing.id,
                    fieldScope: "CUSTOM",
                    fieldKey: null,
                    label: cf.label,
                    fieldType: cf.fieldType,
                    isEncrypted: false,
                    plainValue: valueStr,
                    encryptedValue: null,
                    iv: null,
                    authTag: null,
                    includeInHandover: cf.includeInHandover,
                    sortOrder: customSortOrder++,
                    updatedByUserId: actor.id,
                  });
                }
                addedFieldLabels.push(cf.label);
              }
            }

            // Delete removed custom fields
            for (const [pubId, fieldRow] of existingCustomByPublicId.entries()) {
              if (!retainedCustomIds.has(pubId)) {
                await tx
                  .delete(credentialFields)
                  .where(eq(credentialFields.id, fieldRow.id));
                removedFieldLabels.push(fieldRow.label);
              }
            }

            await writeAuditLog(
              {
                actorUserId: actor.id,
                actorUsername: actor.username,
                actorRole: actor.role,
                action: AUDIT_ACTIONS.CREDENTIAL_UPDATED,
                entityType: "CREDENTIAL",
                entityId: existing.publicId,
                projectPublicId: targetProjectPublicId,
                credentialPublicId: existing.publicId,
                metadata: buildSafeCredentialAuditMetadata({
                  credentialCode: existing.credentialCode,
                  credentialName: data.name,
                  platform: data.platform,
                  clientPublicId: targetClientPublicId,
                  projectPublicId: targetProjectPublicId,
                  credentialStatus: existing.status,
                  recordVersion: nextRecordVersion,
                  changedMetadataFields,
                  addedFieldLabels,
                  updatedFieldLabels,
                  removedFieldLabels,
                }),
                ipAddress: ctx.ipAddress,
                userAgent: ctx.userAgent,
              },
              tx,
            );
          });
        },
      );
    } catch (error) {
      if (error instanceof Error && error.message === "CONCURRENT_MODIFICATION") {
        return {
          ok: false,
          error:
            "This credential was modified by another team member while you were editing. Refresh the page and retry your changes.",
        };
      }
      if (error instanceof VaultCryptoError) {
        return { ok: false, error: error.message };
      }
      throw error;
    }

    return {
      ok: true,
      message: `Credential "${data.name}" updated.`,
      data: {
        publicId: existing.publicId,
        credentialCode: existing.credentialCode,
        recordVersion: nextRecordVersion,
        previousProjectPublicId: existingRow.projectPublicId,
        newProjectPublicId: targetProjectPublicId,
      },
    };
  } finally {
    if (ringHandle.shouldZeroize) {
      zeroizeKeyring(ringHandle.keyring);
    }
  }
}

export async function archiveCredentialService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<
  ServiceResult<{
    publicId: string;
    projectPublicId: string | null;
  }>
> {
  const parsed = credentialIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid credential identifier." };
  }

  const db = getDb();
  const rows = await db
    .select({
      credential: credentials,
      clientPublicId: clients.publicId,
      projectPublicId: projects.publicId,
    })
    .from(credentials)
    .innerJoin(clients, eq(credentials.clientId, clients.id))
    .leftJoin(projects, eq(credentials.projectId, projects.id))
    .where(eq(credentials.publicId, parsed.data.credentialPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Credential not found." };
  }
  if (row.credential.status === "ARCHIVED") {
    return { ok: false, error: "This credential is already archived." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(credentials)
      .set({
        status: "ARCHIVED",
        archivedAt: new Date(),
        archivedByUserId: actor.id,
        updatedByUserId: actor.id,
      })
      .where(eq(credentials.id, row.credential.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CREDENTIAL_ARCHIVED,
        entityType: "CREDENTIAL",
        entityId: row.credential.publicId,
        projectPublicId: row.projectPublicId,
        credentialPublicId: row.credential.publicId,
        metadata: buildSafeCredentialAuditMetadata({
          credentialCode: row.credential.credentialCode,
          credentialName: row.credential.name,
          platform: row.credential.platform,
          clientPublicId: row.clientPublicId,
          projectPublicId: row.projectPublicId,
          credentialStatus: "ARCHIVED",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Credential "${row.credential.name}" (${row.credential.credentialCode}) archived. Encrypted data and client/project links remain preserved.`,
    data: {
      publicId: row.credential.publicId,
      projectPublicId: row.projectPublicId,
    },
  };
}

export async function restoreCredentialService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<
  ServiceResult<{
    publicId: string;
    projectPublicId: string | null;
  }>
> {
  const parsed = credentialIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid credential identifier." };
  }

  const db = getDb();
  const rows = await db
    .select({
      credential: credentials,
      clientPublicId: clients.publicId,
      projectPublicId: projects.publicId,
    })
    .from(credentials)
    .innerJoin(clients, eq(credentials.clientId, clients.id))
    .leftJoin(projects, eq(credentials.projectId, projects.id))
    .where(eq(credentials.publicId, parsed.data.credentialPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Credential not found." };
  }
  if (row.credential.status === "ACTIVE") {
    return { ok: false, error: "This credential is already active." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(credentials)
      .set({
        status: "ACTIVE",
        archivedAt: null,
        archivedByUserId: null,
        updatedByUserId: actor.id,
      })
      .where(eq(credentials.id, row.credential.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CREDENTIAL_RESTORED,
        entityType: "CREDENTIAL",
        entityId: row.credential.publicId,
        projectPublicId: row.projectPublicId,
        credentialPublicId: row.credential.publicId,
        metadata: buildSafeCredentialAuditMetadata({
          credentialCode: row.credential.credentialCode,
          credentialName: row.credential.name,
          platform: row.credential.platform,
          clientPublicId: row.clientPublicId,
          projectPublicId: row.projectPublicId,
          credentialStatus: "ACTIVE",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Credential "${row.credential.name}" restored to Active status.`,
    data: {
      publicId: row.credential.publicId,
      projectPublicId: row.projectPublicId,
    },
  };
}

/**
 * Fail-closed single-field secret retrieval for explicit Reveal & Copy endpoints.
 * Enforces:
 * 1. Rate limit (30 / 5 min per user; fails closed if rate limit DB check fails)
 * 2. Single-field decryption with AAD verification and DEK memory zeroization
 * 3. Mandatory fail-closed audit logging BEFORE returning any decrypted plaintext
 * 4. Supports archived credentials while tagging credentialStatus="ARCHIVED" in audit log
 */
export async function accessCredentialFieldSecretService(
  actor: ServiceActor,
  params: {
    credentialPublicId: string;
    fieldPublicId: string;
    mode: "REVEAL" | "COPY";
  },
  ctx: RequestContext,
  options?: {
    keyringOverride?: VaultKeyring;
    maxRequests?: number;
    windowMs?: number;
    rateLimitCounterOverride?: (userId: number, since: Date) => Promise<number>;
    auditWriterOverride?: typeof writeAuditLog;
  },
): Promise<SecretAccessResult> {
  if (
    params.credentialPublicId.length !== 26 ||
    params.fieldPublicId.length !== 26
  ) {
    return {
      ok: false,
      httpStatus: 400,
      code: "INVALID_IDENTIFIER",
      error: "Invalid credential or field identifier.",
    };
  }

  const auditWriter = options?.auditWriterOverride ?? writeAuditLog;

  // 1. Fail-closed rate limit check
  let rateCheck: { allowed: boolean; recentCount: number; limit: number };
  try {
    rateCheck = await checkCredentialAccessRateLimit({
      actorUserId: actor.id,
      maxRequests: options?.maxRequests,
      windowMs: options?.windowMs,
      rateLimitCounterOverride: options?.rateLimitCounterOverride,
    });
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      code: "RATE_LIMIT_UNAVAILABLE",
      error:
        "Unable to verify credential access rate limits right now. Access denied for security.",
    };
  }

  if (!rateCheck.allowed) {
    try {
      await auditWriter({
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CREDENTIAL_ACCESS_RATE_LIMITED,
        entityType: "CREDENTIAL_FIELD",
        entityId: params.fieldPublicId,
        credentialPublicId: params.credentialPublicId,
        metadata: buildSafeCredentialAuditMetadata({
          fieldPublicId: params.fieldPublicId,
          recentCount: rateCheck.recentCount,
          limit: rateCheck.limit,
          windowMinutes: Math.round(
            (options?.windowMs ?? CREDENTIAL_ACCESS_RATE_LIMIT_WINDOW_MS) /
              60_000,
          ),
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });
    } catch {
      // Rate limit denial still holds
    }

    return {
      ok: false,
      httpStatus: 429,
      code: "RATE_LIMITED",
      error:
        "Too many secret reveal/copy requests. Please wait a few minutes before accessing additional secrets.",
    };
  }

  // 2. Fetch ONLY the target credential envelope and single target field row
  const db = getDb();
  const rows = await db
    .select({
      credential: {
        id: credentials.id,
        publicId: credentials.publicId,
        credentialCode: credentials.credentialCode,
        name: credentials.name,
        platform: credentials.platform,
        status: credentials.status,
        envelopeVersion: credentials.envelopeVersion,
        kekKeyVersion: credentials.kekKeyVersion,
        dekVersion: credentials.dekVersion,
        encryptedDek: credentials.encryptedDek,
        dekIv: credentials.dekIv,
        dekAuthTag: credentials.dekAuthTag,
      },
      field: {
        publicId: credentialFields.publicId,
        fieldScope: credentialFields.fieldScope,
        label: credentialFields.label,
        fieldType: credentialFields.fieldType,
        isEncrypted: credentialFields.isEncrypted,
        plainValue: credentialFields.plainValue,
        encryptedValue: credentialFields.encryptedValue,
        iv: credentialFields.iv,
        authTag: credentialFields.authTag,
      },
      projectPublicId: projects.publicId,
    })
    .from(credentials)
    .innerJoin(
      credentialFields,
      and(
        eq(credentialFields.credentialId, credentials.id),
        eq(credentialFields.publicId, params.fieldPublicId),
      ),
    )
    .leftJoin(projects, eq(credentials.projectId, projects.id))
    .where(eq(credentials.publicId, params.credentialPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      ok: false,
      httpStatus: 404,
      code: "NOT_FOUND",
      error: "Requested credential field was not found.",
    };
  }

  // 3. Decrypt single field value on server
  let decryptedValue: string;
  if (row.field.isEncrypted) {
    if (!row.field.encryptedValue || !row.field.iv || !row.field.authTag) {
      return {
        ok: false,
        httpStatus: 500,
        code: "VAULT_DECRYPT_FAILED",
        error: "Encrypted field envelope is incomplete.",
      };
    }

    let ringHandle: { keyring: VaultKeyring; shouldZeroize: boolean };
    try {
      ringHandle = acquireKeyring(options?.keyringOverride);
    } catch (error) {
      const code =
        error instanceof VaultCryptoError ? error.code : "VAULT_UNCONFIGURED";
      return {
        ok: false,
        httpStatus: 503,
        code,
        error:
          error instanceof VaultCryptoError
            ? error.message
            : "Vault encryption keys are not configured.",
      };
    }

    try {
      decryptedValue = await withUnwrappedDek(
        {
          encryptedDek: row.credential.encryptedDek,
          dekIv: row.credential.dekIv,
          dekAuthTag: row.credential.dekAuthTag,
          keyring: ringHandle.keyring,
          credentialPublicId: row.credential.publicId,
          kekKeyVersion: row.credential.kekKeyVersion,
          dekVersion: row.credential.dekVersion,
          envelopeVersion: row.credential.envelopeVersion,
        },
        (dek) =>
          decryptFieldValue({
            encryptedValue: row.field.encryptedValue!,
            iv: row.field.iv!,
            authTag: row.field.authTag!,
            dek,
            credentialPublicId: row.credential.publicId,
            fieldPublicId: row.field.publicId,
            fieldScope: row.field.fieldScope,
            fieldType: row.field.fieldType,
            envelopeVersion: row.credential.envelopeVersion,
          }),
      );
    } catch (error) {
      const failureCode =
        error instanceof VaultCryptoError ? error.code : "VAULT_DECRYPT_FAILED";
      const httpStatus =
        error instanceof VaultCryptoError ? error.httpStatus : 500;
      try {
        await auditWriter({
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.CREDENTIAL_ACCESS_FAILED,
          entityType: "CREDENTIAL_FIELD",
          entityId: row.field.publicId,
          projectPublicId: row.projectPublicId,
          credentialPublicId: row.credential.publicId,
          metadata: buildSafeCredentialAuditMetadata({
            credentialCode: row.credential.credentialCode,
            fieldPublicId: row.field.publicId,
            fieldLabel: row.field.label,
            credentialStatus: row.credential.status,
            failureCode,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        });
      } catch {
        // Ignore secondary audit failure on already-failed decrypt
      }

      return {
        ok: false,
        httpStatus,
        code: failureCode,
        error:
          error instanceof VaultCryptoError
            ? error.message
            : "Unable to decrypt credential field.",
      };
    } finally {
      if (ringHandle.shouldZeroize) {
        zeroizeKeyring(ringHandle.keyring);
      }
    }
  } else {
    decryptedValue = row.field.plainValue ?? "";
  }

  // 4. FAIL-CLOSED MANDATORY AUDIT WRITE BEFORE RETURNING ANY SECRET
  try {
    await auditWriter({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action:
        params.mode === "REVEAL"
          ? AUDIT_ACTIONS.CREDENTIAL_REVEALED
          : AUDIT_ACTIONS.CREDENTIAL_COPIED,
      entityType: "CREDENTIAL_FIELD",
      entityId: row.field.publicId,
      projectPublicId: row.projectPublicId,
      credentialPublicId: row.credential.publicId,
      metadata: buildSafeCredentialAuditMetadata({
        credentialCode: row.credential.credentialCode,
        credentialName: row.credential.name,
        platform: row.credential.platform,
        fieldPublicId: row.field.publicId,
        fieldLabel: row.field.label,
        fieldScope: row.field.fieldScope,
        fieldType: row.field.fieldType,
        credentialStatus: row.credential.status,
      }),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  } catch {
    // Discard plaintext immediately — NEVER return a secret if audit failed
    return {
      ok: false,
      httpStatus: 500,
      code: "AUDIT_LOG_FAILED",
      error:
        "Audit trail could not be recorded. Secret access was aborted for security.",
    };
  }

  return {
    ok: true,
    httpStatus: 200,
    data: {
      fieldPublicId: row.field.publicId,
      credentialPublicId: row.credential.publicId,
      label: row.field.label,
      credentialStatus: row.credential.status,
      value: decryptedValue,
      autoHideSeconds: REVEAL_AUTO_HIDE_SECONDS,
    },
  };
}
