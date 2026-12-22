import { count, eq } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { clients, projects, type UserRole } from "@/db/schema";
import {
  clientIdActionSchema,
  createClientSchema,
  updateClientSchema,
} from "@/lib/validators/clients";
import { AUDIT_ACTIONS, writeAuditLog } from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextClientCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";

export interface ServiceActor {
  id: number;
  publicId: string;
  username: string;
  role: UserRole;
}

export interface ServiceResult<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  data?: T;
}

function zodFieldErrors(issues: Array<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function createClientService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string; clientCode: string }>> {
  const parsed = createClientSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid client details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  const created = await runWithSequenceRetry(async () => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const clientCode = await allocateNextClientCode(tx);

      await tx.insert(clients).values({
        publicId,
        clientCode,
        clientType: data.clientType,
        displayName: data.displayName,
        contactPerson: data.contactPerson,
        businessName: data.businessName,
        businessType: data.businessType,
        email: data.email,
        phone: data.phone,
        whatsappNumber: data.whatsappNumber,
        address: data.address,
        notes: data.notes,
        status: "ACTIVE",
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
      });

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.CLIENT_CREATED,
          entityType: "CLIENT",
          entityId: publicId,
          projectPublicId: null,
          metadata: {
            clientCode,
            displayName: data.displayName,
            clientType: data.clientType,
            businessName: data.businessName,
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return { publicId, clientCode };
    });
  });

  return {
    ok: true,
    message: `Client "${data.displayName}" (${created.clientCode}) created.`,
    data: created,
  };
}

export async function updateClientService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string; clientCode: string }>> {
  const parsed = updateClientSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid client details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  const existingRows = await db
    .select()
    .from(clients)
    .where(eq(clients.publicId, data.clientPublicId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Client not found." };
  }

  const changedFields: string[] = [];
  if (existing.clientType !== data.clientType) changedFields.push("clientType");
  if (existing.displayName !== data.displayName) changedFields.push("displayName");
  if (existing.contactPerson !== data.contactPerson) changedFields.push("contactPerson");
  if (existing.businessName !== data.businessName) changedFields.push("businessName");
  if (existing.businessType !== data.businessType) changedFields.push("businessType");
  if (existing.email !== data.email) changedFields.push("email");
  if (existing.phone !== data.phone) changedFields.push("phone");
  if (existing.whatsappNumber !== data.whatsappNumber) changedFields.push("whatsappNumber");
  if (existing.address !== data.address) changedFields.push("address");
  if (existing.notes !== data.notes) changedFields.push("notes");

  if (changedFields.length === 0) {
    return {
      ok: true,
      message: "No changes detected.",
      data: { publicId: existing.publicId, clientCode: existing.clientCode },
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(clients)
      .set({
        clientType: data.clientType,
        displayName: data.displayName,
        contactPerson: data.contactPerson,
        businessName: data.businessName,
        businessType: data.businessType,
        email: data.email,
        phone: data.phone,
        whatsappNumber: data.whatsappNumber,
        address: data.address,
        notes: data.notes,
        updatedByUserId: actor.id,
      })
      .where(eq(clients.id, existing.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CLIENT_UPDATED,
        entityType: "CLIENT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: {
          clientCode: existing.clientCode,
          displayName: data.displayName,
          changedFields,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Client "${data.displayName}" updated.`,
    data: { publicId: existing.publicId, clientCode: existing.clientCode },
  };
}

export async function archiveClientService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string; linkedProjectCount: number }>> {
  const parsed = clientIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid client identifier." };
  }

  const db = getDb();
  const existingRows = await db
    .select({
      id: clients.id,
      publicId: clients.publicId,
      clientCode: clients.clientCode,
      displayName: clients.displayName,
      status: clients.status,
    })
    .from(clients)
    .where(eq(clients.publicId, parsed.data.clientPublicId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Client not found." };
  }
  if (existing.status === "ARCHIVED") {
    return { ok: false, error: "This client is already archived." };
  }

  const projectCountRows = await db
    .select({ total: count() })
    .from(projects)
    .where(eq(projects.clientId, existing.id));
  const linkedProjectCount = Number(projectCountRows[0]?.total ?? 0);

  await db.transaction(async (tx) => {
    await tx
      .update(clients)
      .set({
        status: "ARCHIVED",
        archivedAt: new Date(),
        archivedByUserId: actor.id,
        updatedByUserId: actor.id,
      })
      .where(eq(clients.id, existing.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CLIENT_ARCHIVED,
        entityType: "CLIENT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: {
          clientCode: existing.clientCode,
          displayName: existing.displayName,
          linkedProjectCount,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Client "${existing.displayName}" archived. All ${linkedProjectCount} associated project(s) remain preserved.`,
    data: { publicId: existing.publicId, linkedProjectCount },
  };
}

export async function restoreClientService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string }>> {
  const parsed = clientIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid client identifier." };
  }

  const db = getDb();
  const existingRows = await db
    .select({
      id: clients.id,
      publicId: clients.publicId,
      clientCode: clients.clientCode,
      displayName: clients.displayName,
      status: clients.status,
    })
    .from(clients)
    .where(eq(clients.publicId, parsed.data.clientPublicId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    return { ok: false, error: "Client not found." };
  }
  if (existing.status === "ACTIVE") {
    return { ok: false, error: "This client is already active." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(clients)
      .set({
        status: "ACTIVE",
        archivedAt: null,
        archivedByUserId: null,
        updatedByUserId: actor.id,
      })
      .where(eq(clients.id, existing.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.CLIENT_RESTORED,
        entityType: "CLIENT",
        entityId: existing.publicId,
        projectPublicId: null,
        metadata: {
          clientCode: existing.clientCode,
          displayName: existing.displayName,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Client "${existing.displayName}" restored to Active status.`,
    data: { publicId: existing.publicId },
  };
}
