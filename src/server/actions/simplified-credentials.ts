"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  credentialFields,
  credentials,
  projects,
} from "@/db/schema/simplified";
import {
  createSimplifiedCredentialSchema,
  updateSimplifiedCredentialSchema,
} from "@/lib/validators/simplified-credentials";
import {
  AUDIT_ACTIONS,
  buildSafeCredentialAuditMetadata,
  writeSimplifiedAuditLog,
} from "@/server/audit";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
  SimplifiedCryptoError,
} from "@/server/crypto/simplified-aes";
import {
  MASKED_SECRET_VALUE,
  type SimplifiedCredentialDto,
  type SimplifiedCredentialFieldDto,
} from "@/server/queries/simplified-credentials";

export interface CredentialActionResult<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  data?: T;
}

function handleCredentialError<T = undefined>(
  error: unknown,
): CredentialActionResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  if (error instanceof SimplifiedCryptoError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Credential action failed. Please try again.",
  };
}

export async function createSimplifiedCredentialAction(
  input: unknown,
): Promise<CredentialActionResult<{ credential: SimplifiedCredentialDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = createSimplifiedCredentialSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid credential data.",
      };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const projRows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.publicId, parsed.data.projectPublicId))
      .limit(1);

    const proj = projRows[0];
    if (!proj) {
      return { ok: false, error: "Project not found." };
    }

    const credentialPublicId = ulid();
    const now = new Date();
    const fieldDtos: SimplifiedCredentialFieldDto[] = [];

    const fieldInserts = parsed.data.fields.map((f, idx) => {
      const fieldPublicId = ulid();
      if (f.isSensitive) {
        const enc = encryptCredentialSecret({
          plaintext: f.fieldValue,
          credentialPublicId,
          fieldPublicId,
        });
        fieldDtos.push({
          publicId: fieldPublicId,
          fieldName: f.fieldName,
          isSensitive: true,
          plainValue: null,
          maskedDisplay: MASKED_SECRET_VALUE,
          sortOrder: idx,
        });
        return {
          publicId: fieldPublicId,
          fieldName: f.fieldName,
          isSensitive: true,
          plainValue: null,
          encryptedValue: enc.encryptedValue,
          iv: enc.iv,
          authTag: enc.authTag,
          keyVersion: enc.keyVersion,
          sortOrder: idx,
        };
      }

      fieldDtos.push({
        publicId: fieldPublicId,
        fieldName: f.fieldName,
        isSensitive: false,
        plainValue: f.fieldValue,
        maskedDisplay: null,
        sortOrder: idx,
      });
      return {
        publicId: fieldPublicId,
        fieldName: f.fieldName,
        isSensitive: false,
        plainValue: f.fieldValue,
        encryptedValue: null,
        iv: null,
        authTag: null,
        keyVersion: 1,
        sortOrder: idx,
      };
    });

    await db.transaction(async (tx) => {
      const [insertRes] = await tx.insert(credentials).values({
        publicId: credentialPublicId,
        projectId: proj.id,
        name: parsed.data.name,
        loginUrl: parsed.data.loginUrl,
        createdByUserId: actor.id,
      });

      const credentialId = Number(insertRes.insertId);
      await tx.insert(credentialFields).values(
        fieldInserts.map((fi) => ({
          ...fi,
          credentialId,
        })),
      );

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.CREDENTIAL_CREATED,
          entityType: "CREDENTIAL",
          entityId: credentialPublicId,
          metadata: buildSafeCredentialAuditMetadata({
            credentialName: parsed.data.name,
            projectPublicId: parsed.data.projectPublicId,
            secretFieldCount: fieldInserts.filter((f) => f.isSensitive).length,
            customFieldCount: fieldInserts.length,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath(`/projects/${parsed.data.projectPublicId}`);
    revalidatePath("/credentials");

    return {
      ok: true,
      message: `Credential "${parsed.data.name}" saved.`,
      data: {
        credential: {
          publicId: credentialPublicId,
          name: parsed.data.name,
          loginUrl: parsed.data.loginUrl,
          fields: fieldDtos,
          createdAt: now.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleCredentialError<{ credential: SimplifiedCredentialDto }>(
      error,
    );
  }
}

export async function updateSimplifiedCredentialAction(
  input: unknown,
): Promise<CredentialActionResult<{ credential: SimplifiedCredentialDto }>> {
  try {
    const actor = await requireMemberAccess();
    const parsed = updateSimplifiedCredentialSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid credential data.",
      };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const credRows = await db
      .select({
        id: credentials.id,
        publicId: credentials.publicId,
        projectId: credentials.projectId,
        createdAt: credentials.createdAt,
      })
      .from(credentials)
      .where(eq(credentials.publicId, parsed.data.credentialPublicId))
      .limit(1);

    const existingCred = credRows[0];
    if (!existingCred) {
      return { ok: false, error: "Credential not found." };
    }

    const existingFields = await db
      .select()
      .from(credentialFields)
      .where(eq(credentialFields.credentialId, existingCred.id));

    const existingFieldByPublicId = new Map(
      existingFields.map((f) => [f.publicId, f]),
    );

    const fieldDtos: SimplifiedCredentialFieldDto[] = [];
    const newFieldRows: Array<typeof credentialFields.$inferInsert> = [];

    for (const [idx, f] of parsed.data.fields.entries()) {
      const prior = f.publicId ? existingFieldByPublicId.get(f.publicId) : null;
      const fieldPublicId = prior?.publicId ?? ulid();

      if (f.isSensitive) {
        if (
          f.keepExistingSecret &&
          prior &&
          prior.isSensitive &&
          prior.encryptedValue &&
          prior.iv &&
          prior.authTag
        ) {
          newFieldRows.push({
            publicId: fieldPublicId,
            credentialId: existingCred.id,
            fieldName: f.fieldName,
            isSensitive: true,
            plainValue: null,
            encryptedValue: prior.encryptedValue,
            iv: prior.iv,
            authTag: prior.authTag,
            keyVersion: prior.keyVersion,
            sortOrder: idx,
          });
        } else {
          const enc = encryptCredentialSecret({
            plaintext: f.fieldValue,
            credentialPublicId: existingCred.publicId,
            fieldPublicId,
          });
          newFieldRows.push({
            publicId: fieldPublicId,
            credentialId: existingCred.id,
            fieldName: f.fieldName,
            isSensitive: true,
            plainValue: null,
            encryptedValue: enc.encryptedValue,
            iv: enc.iv,
            authTag: enc.authTag,
            keyVersion: enc.keyVersion,
            sortOrder: idx,
          });
        }
        fieldDtos.push({
          publicId: fieldPublicId,
          fieldName: f.fieldName,
          isSensitive: true,
          plainValue: null,
          maskedDisplay: MASKED_SECRET_VALUE,
          sortOrder: idx,
        });
      } else {
        newFieldRows.push({
          publicId: fieldPublicId,
          credentialId: existingCred.id,
          fieldName: f.fieldName,
          isSensitive: false,
          plainValue: f.fieldValue,
          encryptedValue: null,
          iv: null,
          authTag: null,
          keyVersion: 1,
          sortOrder: idx,
        });
        fieldDtos.push({
          publicId: fieldPublicId,
          fieldName: f.fieldName,
          isSensitive: false,
          plainValue: f.fieldValue,
          maskedDisplay: null,
          sortOrder: idx,
        });
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .update(credentials)
        .set({
          name: parsed.data.name,
          loginUrl: parsed.data.loginUrl,
        })
        .where(eq(credentials.id, existingCred.id));

      await tx
        .delete(credentialFields)
        .where(eq(credentialFields.credentialId, existingCred.id));

      await tx.insert(credentialFields).values(newFieldRows);

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.CREDENTIAL_UPDATED,
          entityType: "CREDENTIAL",
          entityId: existingCred.publicId,
          metadata: buildSafeCredentialAuditMetadata({
            credentialName: parsed.data.name,
            customFieldCount: newFieldRows.length,
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/credentials");

    return {
      ok: true,
      message: `Credential "${parsed.data.name}" updated.`,
      data: {
        credential: {
          publicId: existingCred.publicId,
          name: parsed.data.name,
          loginUrl: parsed.data.loginUrl,
          fields: fieldDtos,
          createdAt: existingCred.createdAt.toISOString(),
        },
      },
    };
  } catch (error) {
    return handleCredentialError<{ credential: SimplifiedCredentialDto }>(
      error,
    );
  }
}

export async function deleteSimplifiedCredentialAction(
  credentialPublicId: string,
): Promise<CredentialActionResult> {
  try {
    const actor = await requireMemberAccess();
    if (!credentialPublicId || credentialPublicId.length !== 26) {
      return { ok: false, error: "Invalid credential identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    await db.transaction(async (tx) => {
      await tx
        .delete(credentials)
        .where(eq(credentials.publicId, credentialPublicId));

      await writeSimplifiedAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.CREDENTIAL_DELETED,
          entityType: "CREDENTIAL",
          entityId: credentialPublicId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    });

    revalidatePath("/credentials");

    return { ok: true, message: "Credential deleted." };
  } catch (error) {
    return handleCredentialError(error);
  }
}

export async function revealCredentialFieldSecretAction(
  fieldPublicId: string,
): Promise<CredentialActionResult<{ value: string }>> {
  try {
    const actor = await requireMemberAccess();
    if (!fieldPublicId || fieldPublicId.length !== 26) {
      return { ok: false, error: "Invalid field identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const rows = await db
      .select({
        fieldPublicId: credentialFields.publicId,
        fieldName: credentialFields.fieldName,
        isSensitive: credentialFields.isSensitive,
        plainValue: credentialFields.plainValue,
        encryptedValue: credentialFields.encryptedValue,
        iv: credentialFields.iv,
        authTag: credentialFields.authTag,
        credentialPublicId: credentials.publicId,
      })
      .from(credentialFields)
      .innerJoin(
        credentials,
        eq(credentialFields.credentialId, credentials.id),
      )
      .where(eq(credentialFields.publicId, fieldPublicId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return { ok: false, error: "Credential field not found." };
    }

    const value = row.isSensitive
      ? decryptCredentialSecret({
          encryptedValue: row.encryptedValue ?? "",
          iv: row.iv ?? "",
          authTag: row.authTag ?? "",
          credentialPublicId: row.credentialPublicId,
          fieldPublicId: row.fieldPublicId,
        })
      : (row.plainValue ?? "");

    await writeSimplifiedAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.CREDENTIAL_REVEALED,
      entityType: "CREDENTIAL_FIELD",
      entityId: row.fieldPublicId,
      metadata: buildSafeCredentialAuditMetadata({
        fieldPublicId: row.fieldPublicId,
        fieldLabel: row.fieldName,
      }),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return { ok: true, data: { value } };
  } catch (error) {
    return handleCredentialError<{ value: string }>(error);
  }
}

export async function copyAllCredentialDetailsAction(
  credentialPublicId: string,
): Promise<CredentialActionResult<{ formattedText: string }>> {
  try {
    const actor = await requireMemberAccess();
    if (!credentialPublicId || credentialPublicId.length !== 26) {
      return { ok: false, error: "Invalid credential identifier." };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const credRows = await db
      .select({
        id: credentials.id,
        publicId: credentials.publicId,
        name: credentials.name,
        loginUrl: credentials.loginUrl,
      })
      .from(credentials)
      .where(eq(credentials.publicId, credentialPublicId))
      .limit(1);

    const cred = credRows[0];
    if (!cred) {
      return { ok: false, error: "Credential not found." };
    }

    const fields = await db
      .select()
      .from(credentialFields)
      .where(eq(credentialFields.credentialId, cred.id))
      .orderBy(asc(credentialFields.sortOrder), asc(credentialFields.id));

    const lines: string[] = [cred.name];
    if (cred.loginUrl) {
      lines.push(`Login URL: ${cred.loginUrl}`);
    }

    for (const f of fields) {
      const val = f.isSensitive
        ? decryptCredentialSecret({
            encryptedValue: f.encryptedValue ?? "",
            iv: f.iv ?? "",
            authTag: f.authTag ?? "",
            credentialPublicId: cred.publicId,
            fieldPublicId: f.publicId,
          })
        : (f.plainValue ?? "");
      lines.push(`${f.fieldName}: ${val}`);
    }

    await writeSimplifiedAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.CREDENTIAL_COPIED,
      entityType: "CREDENTIAL",
      entityId: cred.publicId,
      metadata: buildSafeCredentialAuditMetadata({
        credentialName: cred.name,
        customFieldCount: fields.length,
      }),
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return { ok: true, data: { formattedText: lines.join("\n") } };
  } catch (error) {
    return handleCredentialError<{ formattedText: string }>(error);
  }
}

export async function decryptHandoverSecretsAction(input: {
  projectPublicId: string;
  fieldPublicIds: string[];
}): Promise<CredentialActionResult<{ valuesByFieldId: Record<string, string> }>> {
  try {
    const actor = await requireMemberAccess();
    if (!input.projectPublicId || input.projectPublicId.length !== 26) {
      return { ok: false, error: "Invalid project identifier." };
    }
    if (input.fieldPublicIds.length === 0) {
      return { ok: true, data: { valuesByFieldId: {} } };
    }

    const db = getDb();
    const ctx = await getRequestContextFromHeaders();

    const rows = await db
      .select({
        fieldPublicId: credentialFields.publicId,
        isSensitive: credentialFields.isSensitive,
        plainValue: credentialFields.plainValue,
        encryptedValue: credentialFields.encryptedValue,
        iv: credentialFields.iv,
        authTag: credentialFields.authTag,
        credentialPublicId: credentials.publicId,
      })
      .from(credentialFields)
      .innerJoin(
        credentials,
        eq(credentialFields.credentialId, credentials.id),
      )
      .innerJoin(projects, eq(credentials.projectId, projects.id))
      .where(
        and(
          eq(projects.publicId, input.projectPublicId),
          inArray(credentialFields.publicId, input.fieldPublicIds),
        ),
      );

    const valuesByFieldId: Record<string, string> = {};
    for (const r of rows) {
      valuesByFieldId[r.fieldPublicId] = r.isSensitive
        ? decryptCredentialSecret({
            encryptedValue: r.encryptedValue ?? "",
            iv: r.iv ?? "",
            authTag: r.authTag ?? "",
            credentialPublicId: r.credentialPublicId,
            fieldPublicId: r.fieldPublicId,
          })
        : (r.plainValue ?? "");
    }

    await writeSimplifiedAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.HANDOVER_GENERATED,
      entityType: "PROJECT",
      entityId: input.projectPublicId,
      metadata: {
        decryptedSecretFieldCount: Object.keys(valuesByFieldId).length,
      },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return { ok: true, data: { valuesByFieldId } };
  } catch (error) {
    return handleCredentialError<{ valuesByFieldId: Record<string, string> }>(
      error,
    );
  }
}
