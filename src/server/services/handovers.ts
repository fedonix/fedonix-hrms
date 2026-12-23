import { and, asc, eq, max } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import {
  credentials,
  handoverItems,
  projectHandovers,
  projects,
  users,
} from "@/db/schema";
import {
  addHandoverItemSchema,
  completeHandoverActionSchema,
  createHandoverSchema,
  DEFAULT_HANDOVER_CHECKLIST,
  deleteHandoverItemSchema,
  getHandoverCompletionBlockers,
  reorderHandoverItemsSchema,
  reopenHandoverActionSchema,
  toggleHandoverItemSchema,
  updateHandoverDetailsSchema,
  updateHandoverItemSchema,
} from "@/lib/validators/handovers";
import {
  AUDIT_ACTIONS,
  buildSafePhase7AuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

export interface HandoverServiceHooks {
  failAuditForTest?: boolean;
}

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

async function loadMutableHandover(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  handoverPublicId: string,
) {
  const [handover] = await tx
    .select()
    .from(projectHandovers)
    .where(eq(projectHandovers.publicId, handoverPublicId))
    .for("update");

  if (!handover) {
    return { error: "Handover record not found." as const };
  }

  const [proj] = await tx
    .select({
      id: projects.id,
      publicId: projects.publicId,
      clientId: projects.clientId,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .where(eq(projects.id, handover.projectId))
    .limit(1);

  if (!proj) {
    return { error: "Linked project not found." as const };
  }
  if (proj.isArchived) {
    return {
      error: "Archived projects are read-only and cannot be modified." as const,
    };
  }
  if (handover.status === "COMPLETED") {
    return {
      error:
        "Completed handovers are read-only. Reopen with a reason to make changes." as const,
    };
  }

  return { handover, proj };
}

export async function createHandoverService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  const parsed = createHandoverSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid project identifier." };
  }

  const db = getDb();
  const [proj] = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  if (!proj) {
    return { ok: false, error: "Project not found." };
  }
  if (proj.isArchived) {
    return {
      ok: false,
      error: "Cannot initialize a handover for an archived project.",
    };
  }

  const [existing] = await db
    .select({ publicId: projectHandovers.publicId })
    .from(projectHandovers)
    .where(eq(projectHandovers.projectId, proj.id))
    .limit(1);

  if (existing) {
    return {
      ok: false,
      error: "A handover record already exists for this project.",
    };
  }

  const handoverPublicId = ulid();

  await db.transaction(async (tx) => {
    const ins = await tx.insert(projectHandovers).values({
      publicId: handoverPublicId,
      projectId: proj.id,
      status: "NOT_STARTED",
      trainingStatus: "PENDING",
      createdByUserId: actor.id,
      updatedByUserId: actor.id,
    });
    const handoverId = Number(ins[0].insertId);

    if (DEFAULT_HANDOVER_CHECKLIST.length > 0) {
      await tx.insert(handoverItems).values(
        DEFAULT_HANDOVER_CHECKLIST.map((title, idx) => ({
          publicId: ulid(),
          handoverId,
          itemType: "CHECKLIST" as const,
          title,
          isRequired: true,
          isDone: false,
          sortOrder: idx,
          createdByUserId: actor.id,
        })),
      );
    }

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_CREATED,
        entityType: "HANDOVER",
        entityId: handoverPublicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId,
          projectPublicId: proj.publicId,
          itemCount: DEFAULT_HANDOVER_CHECKLIST.length,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: "Handover checklist initialized.",
    data: { publicId: handoverPublicId, projectPublicId: proj.publicId },
  };
}

export async function updateHandoverDetailsService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  const parsed = updateHandoverDetailsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid handover details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  const result = await db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false as const, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const nextStatus =
      data.status ??
      (handover.status === "NOT_STARTED" ? "IN_PROGRESS" : handover.status);

    await tx
      .update(projectHandovers)
      .set({
        status: nextStatus,
        hostingProvider: data.hostingProvider,
        hostingNotes: data.hostingNotes,
        domainName: data.domainName,
        domainRegistrar: data.domainRegistrar,
        domainExpiresOn: data.domainExpiresOn,
        dnsNotes: data.dnsNotes,
        trainingStatus: data.trainingStatus,
        trainingDate: data.trainingDate,
        trainerName: data.trainerName,
        trainingNotes: data.trainingNotes,
        handoverNotes: data.handoverNotes,
        updatedByUserId: actor.id,
      })
      .where(eq(projectHandovers.id, handover.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_UPDATED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          projectPublicId: proj.publicId,
          fromStatus: handover.status,
          toStatus: nextStatus,
          noteLength: data.handoverNotes?.length ?? 0,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true as const,
      message: "Handover details saved.",
      data: { publicId: handover.publicId, projectPublicId: proj.publicId },
    };
  });

  return result;
}

export async function addHandoverItemService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<
  ServiceResult<{ itemPublicId: string; projectPublicId: string }>
> {
  const parsed = addHandoverItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid handover item.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const { handoverPublicId, item } = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    let credentialId: number | null = null;
    let credentialPublicId: string | null = null;

    if (item.itemType === "CREDENTIAL_REFERENCE" && item.credentialPublicId) {
      const [cred] = await tx
        .select({
          id: credentials.id,
          publicId: credentials.publicId,
          clientId: credentials.clientId,
          projectId: credentials.projectId,
          status: credentials.status,
        })
        .from(credentials)
        .where(eq(credentials.publicId, item.credentialPublicId))
        .limit(1);

      if (!cred) {
        return { ok: false, error: "Referenced credential was not found." };
      }
      if (cred.status !== "ACTIVE") {
        return {
          ok: false,
          error: "Archived credentials cannot be newly referenced in a handover.",
        };
      }
      const sameProject = cred.projectId === proj.id;
      const clientLevel =
        cred.clientId === proj.clientId && cred.projectId === null;
      if (!sameProject && !clientLevel) {
        return {
          ok: false,
          error:
            "Credential does not belong to this project or its client.",
        };
      }
      credentialId = cred.id;
      credentialPublicId = cred.publicId;
    }

    let assignedUserId: number | null = null;
    if (item.assignedUserPublicId) {
      const [assignee] = await tx
        .select({ id: users.id, isActive: users.isActive })
        .from(users)
        .where(eq(users.publicId, item.assignedUserPublicId))
        .limit(1);
      if (!assignee || !assignee.isActive) {
        return { ok: false, error: "Selected assignee is invalid or inactive." };
      }
      assignedUserId = assignee.id;
    }

    const [maxRow] = await tx
      .select({ maxSort: max(handoverItems.sortOrder) })
      .from(handoverItems)
      .where(
        and(
          eq(handoverItems.handoverId, handover.id),
          eq(handoverItems.itemType, item.itemType),
        ),
      );
    const nextSort =
      maxRow?.maxSort !== null && maxRow?.maxSort !== undefined
        ? Number(maxRow.maxSort) + 1
        : 0;

    const itemPublicId = ulid();
    await tx.insert(handoverItems).values({
      publicId: itemPublicId,
      handoverId: handover.id,
      itemType: item.itemType,
      title: item.title,
      description: item.description,
      linkUrl: item.linkUrl,
      credentialId,
      assignedUserId,
      dueDate: item.dueDate,
      isRequired: item.isRequired,
      isDone: false,
      sortOrder: nextSort,
      createdByUserId: actor.id,
    });

    if (handover.status === "NOT_STARTED") {
      await tx
        .update(projectHandovers)
        .set({ status: "IN_PROGRESS", updatedByUserId: actor.id })
        .where(eq(projectHandovers.id, handover.id));
    }

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: credentialPublicId
          ? AUDIT_ACTIONS.HANDOVER_CREDENTIAL_REFERENCED
          : AUDIT_ACTIONS.HANDOVER_ITEM_ADDED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        credentialPublicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          handoverItemPublicId: itemPublicId,
          itemType: item.itemType,
          title: item.title,
          credentialPublicId,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      message: "Item added to handover.",
      data: { itemPublicId, projectPublicId: proj.publicId },
    };
  });
}

export async function updateHandoverItemService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ itemPublicId: string; projectPublicId: string }>> {
  const parsed = updateHandoverItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid item update.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const [item] = await tx
      .select()
      .from(handoverItems)
      .where(
        and(
          eq(handoverItems.publicId, data.itemPublicId),
          eq(handoverItems.handoverId, handover.id),
        ),
      )
      .limit(1);

    if (!item) {
      return { ok: false, error: "Handover item not found." };
    }
    if (data.linkUrl && item.itemType !== "DELIVERABLE") {
      return { ok: false, error: "Links are only allowed on deliverables." };
    }

    let assignedUserId = item.assignedUserId;
    if (data.assignedUserPublicId !== undefined) {
      if (!data.assignedUserPublicId) {
        assignedUserId = null;
      } else {
        const [u] = await tx
          .select({ id: users.id, isActive: users.isActive })
          .from(users)
          .where(eq(users.publicId, data.assignedUserPublicId))
          .limit(1);
        if (!u || !u.isActive) {
          return { ok: false, error: "Invalid assignee." };
        }
        assignedUserId = u.id;
      }
    }

    await tx
      .update(handoverItems)
      .set({
        title: data.title,
        description: data.description,
        linkUrl: data.linkUrl,
        assignedUserId,
        dueDate: data.dueDate,
        isRequired: data.isRequired,
        ...(data.deliveredToClient !== undefined
          ? { deliveredToClient: data.deliveredToClient }
          : {}),
        ...(data.deliveredOn !== undefined
          ? { deliveredOn: data.deliveredOn }
          : {}),
      })
      .where(eq(handoverItems.id, item.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_ITEM_UPDATED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          handoverItemPublicId: item.publicId,
          itemType: item.itemType,
          title: data.title,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      message: "Item updated.",
      data: { itemPublicId: item.publicId, projectPublicId: proj.publicId },
    };
  });
}

export async function toggleHandoverItemService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ itemPublicId: string; projectPublicId: string }>> {
  const parsed = toggleHandoverItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid toggle request." };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const [item] = await tx
      .select()
      .from(handoverItems)
      .where(
        and(
          eq(handoverItems.publicId, data.itemPublicId),
          eq(handoverItems.handoverId, handover.id),
        ),
      )
      .limit(1);
    if (!item) {
      return { ok: false, error: "Handover item not found." };
    }

    await tx
      .update(handoverItems)
      .set({
        isDone: data.isDone,
        doneAt: data.isDone ? new Date() : null,
        doneByUserId: data.isDone ? actor.id : null,
      })
      .where(eq(handoverItems.id, item.id));

    if (handover.status === "NOT_STARTED" && data.isDone) {
      await tx
        .update(projectHandovers)
        .set({ status: "IN_PROGRESS", updatedByUserId: actor.id })
        .where(eq(projectHandovers.id, handover.id));
    }

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_ITEM_TOGGLED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          handoverItemPublicId: item.publicId,
          itemType: item.itemType,
          title: item.title,
          status: data.isDone ? "DONE" : "OPEN",
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      data: { itemPublicId: item.publicId, projectPublicId: proj.publicId },
    };
  });
}

export async function reorderHandoverItemsService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ projectPublicId: string }>> {
  const parsed = reorderHandoverItemsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid item order request." };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const existing = await tx
      .select({ id: handoverItems.id, publicId: handoverItems.publicId })
      .from(handoverItems)
      .where(
        and(
          eq(handoverItems.handoverId, handover.id),
          eq(handoverItems.itemType, data.itemType),
        ),
      )
      .orderBy(asc(handoverItems.sortOrder));

    const map = new Map(existing.map((r) => [r.publicId, r.id]));
    if (
      data.orderedItemPublicIds.length !== map.size ||
      data.orderedItemPublicIds.some((id) => !map.has(id))
    ) {
      return {
        ok: false,
        error: "Order list must match all items in this section.",
      };
    }

    for (let i = 0; i < data.orderedItemPublicIds.length; i++) {
      await tx
        .update(handoverItems)
        .set({ sortOrder: i })
        .where(eq(handoverItems.id, map.get(data.orderedItemPublicIds[i]!)!));
    }

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_ITEM_UPDATED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          itemType: data.itemType,
          itemCount: data.orderedItemPublicIds.length,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return { ok: true, data: { projectPublicId: proj.publicId } };
  });
}

export async function deleteHandoverItemService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ projectPublicId: string }>> {
  const parsed = deleteHandoverItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: "Invalid delete request." };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const [item] = await tx
      .select()
      .from(handoverItems)
      .where(
        and(
          eq(handoverItems.publicId, data.itemPublicId),
          eq(handoverItems.handoverId, handover.id),
        ),
      )
      .limit(1);

    if (!item) {
      return { ok: false, error: "Handover item not found." };
    }

    await tx.delete(handoverItems).where(eq(handoverItems.id, item.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action:
          item.itemType === "CREDENTIAL_REFERENCE"
            ? AUDIT_ACTIONS.HANDOVER_CREDENTIAL_UNREFERENCED
            : AUDIT_ACTIONS.HANDOVER_ITEM_REMOVED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          handoverItemPublicId: item.publicId,
          itemType: item.itemType,
          title: item.title,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      message: "Item removed.",
      data: { projectPublicId: proj.publicId },
    };
  });
}

export async function completeHandoverService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  const parsed = completeHandoverActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        'Type "COMPLETE" to confirm handover completion.',
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const loaded = await loadMutableHandover(tx, data.handoverPublicId);
    if ("error" in loaded) {
      return { ok: false, error: loaded.error };
    }
    const { handover, proj } = loaded;

    const items = await tx
      .select({
        isRequired: handoverItems.isRequired,
        isDone: handoverItems.isDone,
        itemType: handoverItems.itemType,
      })
      .from(handoverItems)
      .where(eq(handoverItems.handoverId, handover.id));

    // Mandatory items must all be completed before handover completion.
    const check = getHandoverCompletionBlockers(items, null);
    if (check.blocked) {
      return {
        ok: false,
        error: `${check.openRequired} required item(s) must be completed before marking handover complete.`,
      };
    }

    const now = new Date();
    await tx
      .update(projectHandovers)
      .set({
        status: "COMPLETED",
        completedAt: now,
        completedByUserId: actor.id,
        clientAcceptanceNote: data.clientAcceptanceNote,
        clientAcceptedOn: data.clientAcceptedOn,
        updatedByUserId: actor.id,
      })
      .where(eq(projectHandovers.id, handover.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_COMPLETED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          projectPublicId: proj.publicId,
          fromStatus: handover.status,
          toStatus: "COMPLETED",
          openRequiredItems: 0,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      message: "Project handover marked as Completed.",
      data: { publicId: handover.publicId, projectPublicId: proj.publicId },
    };
  });
}

export async function reopenHandoverService(
  actor: ServiceActor,
  rawInput: unknown,
  ctx: RequestContext,
  hooks?: HandoverServiceHooks,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  const parsed = reopenHandoverActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "A reason (at least 5 characters) is required to reopen a completed handover.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;

  return db.transaction(async (tx) => {
    const [handover] = await tx
      .select()
      .from(projectHandovers)
      .where(eq(projectHandovers.publicId, data.handoverPublicId))
      .for("update");

    if (!handover) {
      return { ok: false, error: "Handover record not found." };
    }

    const [proj] = await tx
      .select({
        publicId: projects.publicId,
        isArchived: projects.isArchived,
      })
      .from(projects)
      .where(eq(projects.id, handover.projectId))
      .limit(1);

    if (!proj) {
      return { ok: false, error: "Linked project not found." };
    }
    if (proj.isArchived) {
      return {
        ok: false,
        error: "Archived projects are read-only; unarchive the project first.",
      };
    }
    if (handover.status !== "COMPLETED") {
      return { ok: false, error: "Only completed handovers can be reopened." };
    }

    const nextReopened = handover.reopenedCount + 1;
    await tx
      .update(projectHandovers)
      .set({
        status: "IN_PROGRESS",
        completedAt: null,
        completedByUserId: null,
        reopenedCount: nextReopened,
        updatedByUserId: actor.id,
      })
      .where(eq(projectHandovers.id, handover.id));

    if (hooks?.failAuditForTest) {
      throw new Error("Simulated audit failure");
    }

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.HANDOVER_REOPENED,
        entityType: "HANDOVER",
        entityId: handover.publicId,
        projectPublicId: proj.publicId,
        metadata: buildSafePhase7AuditMetadata({
          handoverPublicId: handover.publicId,
          projectPublicId: proj.publicId,
          fromStatus: "COMPLETED",
          toStatus: "IN_PROGRESS",
          reasonProvided: true,
          reopenedCount: nextReopened,
        }),
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    return {
      ok: true,
      message: "Handover reopened to In Progress.",
      data: { publicId: handover.publicId, projectPublicId: proj.publicId },
    };
  });
}
