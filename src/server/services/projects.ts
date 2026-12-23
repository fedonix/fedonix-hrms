import { and, eq, inArray } from "drizzle-orm";
import { ulid } from "ulid";
import { getDb } from "@/db";
import { clients, projectAssignments, projects, users } from "@/db/schema";
import { getCurrentBusinessDate } from "@/lib/dates";
import { parseInrToPaise } from "@/lib/money";
import {
  canArchiveProjectStatus,
  createProjectSchema,
  projectIdActionSchema,
  resolveActualCompletionDate,
  updateProjectNotesSchema,
  updateProjectSchema,
  updateProjectStatusSchema,
  updateProjectTeamSchema,
} from "@/lib/validators/projects";
import {
  AUDIT_ACTIONS,
  buildSafeFinanceAuditMetadata,
  writeAuditLog,
} from "@/server/audit";
import type { RequestContext } from "@/server/auth/request-context";
import {
  allocateNextProjectCode,
  runWithSequenceRetry,
} from "@/server/codes/sequence";
import type { ServiceActor, ServiceResult } from "@/server/services/clients";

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

export async function createProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: { now?: Date },
): Promise<
  ServiceResult<{
    publicId: string;
    projectCode: string;
    clientPublicId: string;
  }>
> {
  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid project details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;
  const now = options?.now ?? new Date();
  const todayBusinessDate = getCurrentBusinessDate(now);

  // Verify client exists and is ACTIVE (archived clients cannot receive new projects)
  const clientRows = await db
    .select({
      id: clients.id,
      publicId: clients.publicId,
      clientCode: clients.clientCode,
      displayName: clients.displayName,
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
      error: "Archived clients cannot be selected for new projects. Restore the client first.",
      fieldErrors: {
        clientPublicId: "Archived clients cannot be selected for new projects.",
      },
    };
  }

  // Resolve completion date rule if created directly as COMPLETED
  const effectiveCompletionDate = resolveActualCompletionDate({
    mode: "CREATE",
    currentStatus: null,
    nextStatus: data.status,
    existingCompletionDate: null,
    requestedCompletionDate: data.actualCompletionDate,
    currentBusinessDate: todayBusinessDate,
  });

  if (
    data.startDate &&
    effectiveCompletionDate &&
    effectiveCompletionDate < data.startDate
  ) {
    return {
      ok: false,
      error: "Actual completion date cannot precede the start date.",
      fieldErrors: {
        actualCompletionDate:
          "Actual completion date cannot precede the start date.",
      },
    };
  }

  // Validate all requested assignees exist and are ACTIVE
  const requestedUserPublicIds = data.assignments.map((a) => a.userPublicId);
  const resolvedAssignees: Array<{
    userId: number;
    username: string;
    assignmentRole: string | null;
  }> = [];

  if (requestedUserPublicIds.length > 0) {
    const userRows = await db
      .select({
        id: users.id,
        publicId: users.publicId,
        username: users.username,
        isActive: users.isActive,
      })
      .from(users)
      .where(inArray(users.publicId, requestedUserPublicIds));

    const userMap = new Map(userRows.map((u) => [u.publicId, u]));
    for (const item of data.assignments) {
      const targetUser = userMap.get(item.userPublicId);
      if (!targetUser) {
        return {
          ok: false,
          error: "One or more selected team members could not be found.",
        };
      }
      if (!targetUser.isActive) {
        return {
          ok: false,
          error: `Deactivated account "@${targetUser.username}" cannot be newly assigned to a project.`,
        };
      }
      resolvedAssignees.push({
        userId: targetUser.id,
        username: targetUser.username,
        assignmentRole: item.assignmentRole,
      });
    }
  }

  const contractAmountPaise = data.contractAmountInr
    ? parseInrToPaise(data.contractAmountInr, { allowZero: true })
    : 0;

  const created = await runWithSequenceRetry(async () => {
    const publicId = ulid();
    return db.transaction(async (tx) => {
      const projectCode = await allocateNextProjectCode(tx, now);

      await tx.insert(projects).values({
        publicId,
        projectCode,
        clientId: client.id,
        name: data.name,
        projectType: data.projectType,
        description: data.description,
        websiteUrl: data.websiteUrl,
        status: data.status,
        contractAmountPaise,
        startDate: data.startDate,
        expectedDeliveryDate: data.expectedDeliveryDate,
        actualCompletionDate: effectiveCompletionDate,
        internalNotes: data.internalNotes,
        isArchived: false,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
      });

      if (resolvedAssignees.length > 0) {
        const insertedRows = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(eq(projects.publicId, publicId))
          .limit(1);
        const insertedProject = insertedRows[0];
        if (!insertedProject) {
          throw new Error("Failed to resolve inserted project row.");
        }

        await tx.insert(projectAssignments).values(
          resolvedAssignees.map((assignee) => ({
            projectId: insertedProject.id,
            userId: assignee.userId,
            assignmentRole: assignee.assignmentRole,
            assignedByUserId: actor.id,
          })),
        );
      }

      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_CREATED,
          entityType: "PROJECT",
          entityId: publicId,
          projectPublicId: publicId,
          metadata: {
            projectCode,
            name: data.name,
            clientPublicId: client.publicId,
            clientCode: client.clientCode,
            status: data.status,
            projectType: data.projectType,
            contractAmountPaise,
            actualCompletionDate: effectiveCompletionDate,
            assignedUsernames: resolvedAssignees.map((a) => a.username),
          },
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );

      return { publicId, projectCode, clientPublicId: client.publicId };
    });
  });

  return {
    ok: true,
    message: `Project "${data.name}" (${created.projectCode}) created.`,
    data: created,
  };
}

export async function updateProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: { now?: Date },
): Promise<
  ServiceResult<{
    publicId: string;
    projectCode: string;
    previousClientPublicId: string;
    newClientPublicId: string;
  }>
> {
  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid project details.",
      fieldErrors: zodFieldErrors(parsed.error.issues),
    };
  }

  const db = getDb();
  const data = parsed.data;
  const now = options?.now ?? new Date();
  const todayBusinessDate = getCurrentBusinessDate(now);

  const existingRows = await db
    .select({
      project: projects,
      clientPublicId: clients.publicId,
      clientCode: clients.clientCode,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, data.projectPublicId))
    .limit(1);

  const existingRow = existingRows[0];
  if (!existingRow) {
    return { ok: false, error: "Project not found." };
  }

  const existing = existingRow.project;
  if (existing.isArchived) {
    return {
      ok: false,
      error: "Archived projects are read-only. Restore the project before editing.",
    };
  }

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
        error: "Cannot reassign a project to an archived client.",
        fieldErrors: {
          clientPublicId: "Archived clients cannot be assigned to projects.",
        },
      };
    }
    targetClientId = nextClient.id;
    targetClientPublicId = nextClient.publicId;
  }

  const effectiveCompletionDate = resolveActualCompletionDate({
    mode: "EDIT",
    currentStatus: existing.status,
    nextStatus: data.status,
    existingCompletionDate: existing.actualCompletionDate,
    requestedCompletionDate: data.actualCompletionDate,
    currentBusinessDate: todayBusinessDate,
  });

  if (
    data.startDate &&
    effectiveCompletionDate &&
    effectiveCompletionDate < data.startDate
  ) {
    return {
      ok: false,
      error: "Actual completion date cannot precede the start date.",
      fieldErrors: {
        actualCompletionDate:
          "Actual completion date cannot precede the start date.",
      },
    };
  }

  const nextContractAmountPaise =
    data.contractAmountInr === undefined
      ? Number(existing.contractAmountPaise)
      : data.contractAmountInr === null
        ? 0
        : parseInrToPaise(data.contractAmountInr, { allowZero: true });

  const changedFields: string[] = [];
  if (existing.name !== data.name) changedFields.push("name");
  if (existing.clientId !== targetClientId) changedFields.push("client");
  if (existing.projectType !== data.projectType) changedFields.push("projectType");
  if (existing.description !== data.description) changedFields.push("description");
  if (existing.websiteUrl !== data.websiteUrl) changedFields.push("websiteUrl");
  if (existing.status !== data.status) changedFields.push("status");
  if (Number(existing.contractAmountPaise) !== nextContractAmountPaise) {
    changedFields.push("contractAmountPaise");
  }
  if (existing.startDate !== data.startDate) changedFields.push("startDate");
  if (existing.expectedDeliveryDate !== data.expectedDeliveryDate) {
    changedFields.push("expectedDeliveryDate");
  }
  if (existing.actualCompletionDate !== effectiveCompletionDate) {
    changedFields.push("actualCompletionDate");
  }
  if (existing.internalNotes !== data.internalNotes) {
    changedFields.push("internalNotes");
  }

  if (changedFields.length === 0) {
    return {
      ok: true,
      message: "No changes detected.",
      data: {
        publicId: existing.publicId,
        projectCode: existing.projectCode,
        previousClientPublicId: existingRow.clientPublicId,
        newClientPublicId: targetClientPublicId,
      },
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({
        clientId: targetClientId,
        name: data.name,
        projectType: data.projectType,
        description: data.description,
        websiteUrl: data.websiteUrl,
        status: data.status,
        contractAmountPaise: nextContractAmountPaise,
        startDate: data.startDate,
        expectedDeliveryDate: data.expectedDeliveryDate,
        actualCompletionDate: effectiveCompletionDate,
        internalNotes: data.internalNotes,
        updatedByUserId: actor.id,
      })
      .where(eq(projects.id, existing.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_UPDATED,
        entityType: "PROJECT",
        entityId: existing.publicId,
        projectPublicId: existing.publicId,
        metadata: {
          projectCode: existing.projectCode,
          name: data.name,
          changedFields,
          ...(existing.status !== data.status
            ? { previousStatus: existing.status, newStatus: data.status }
            : {}),
          ...(existing.actualCompletionDate !== effectiveCompletionDate
            ? {
                previousCompletionDate: existing.actualCompletionDate,
                newCompletionDate: effectiveCompletionDate,
              }
            : {}),
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );

    if (Number(existing.contractAmountPaise) !== nextContractAmountPaise) {
      await writeAuditLog(
        {
          actorUserId: actor.id,
          actorUsername: actor.username,
          actorRole: actor.role,
          action: AUDIT_ACTIONS.PROJECT_CONTRACT_UPDATED,
          entityType: "PROJECT",
          entityId: existing.publicId,
          projectPublicId: existing.publicId,
          metadata: buildSafeFinanceAuditMetadata({
            projectCode: existing.projectCode,
            previousContractAmountPaise: Number(existing.contractAmountPaise),
            newContractAmountPaise: nextContractAmountPaise,
            deltaPaise:
              nextContractAmountPaise - Number(existing.contractAmountPaise),
          }),
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    }
  });

  return {
    ok: true,
    message: `Project "${data.name}" updated.`,
    data: {
      publicId: existing.publicId,
      projectCode: existing.projectCode,
      previousClientPublicId: existingRow.clientPublicId,
      newClientPublicId: targetClientPublicId,
    },
  };
}

export async function updateProjectStatusService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
  options?: { now?: Date },
): Promise<
  ServiceResult<{
    publicId: string;
    status: string;
    actualCompletionDate: string | null;
    clientPublicId: string;
  }>
> {
  const parsed = updateProjectStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid status update request." };
  }

  const db = getDb();
  const rows = await db
    .select({
      project: projects,
      clientPublicId: clients.publicId,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Project not found." };
  }

  const project = row.project;
  if (project.isArchived) {
    return {
      ok: false,
      error: "Archived projects are read-only. Restore the project before changing status.",
    };
  }

  if (project.status === parsed.data.status) {
    return {
      ok: true,
      message: "Project status unchanged.",
      data: {
        publicId: project.publicId,
        status: project.status,
        actualCompletionDate: project.actualCompletionDate,
        clientPublicId: row.clientPublicId,
      },
    };
  }

  const todayBusinessDate = getCurrentBusinessDate(options?.now ?? new Date());
  const nextCompletionDate = resolveActualCompletionDate({
    mode: "STATUS_TRANSITION",
    currentStatus: project.status,
    nextStatus: parsed.data.status,
    existingCompletionDate: project.actualCompletionDate,
    currentBusinessDate: todayBusinessDate,
  });

  if (
    project.startDate &&
    nextCompletionDate &&
    nextCompletionDate < project.startDate
  ) {
    return {
      ok: false,
      error: `Cannot automatically set completion date (${nextCompletionDate}) earlier than the project start date (${project.startDate}). Edit the project dates explicitly first.`,
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({
        status: parsed.data.status,
        actualCompletionDate: nextCompletionDate,
        updatedByUserId: actor.id,
      })
      .where(eq(projects.id, project.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_STATUS_CHANGED,
        entityType: "PROJECT",
        entityId: project.publicId,
        projectPublicId: project.publicId,
        metadata: {
          projectCode: project.projectCode,
          previousStatus: project.status,
          newStatus: parsed.data.status,
          previousCompletionDate: project.actualCompletionDate,
          newCompletionDate: nextCompletionDate,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Project status updated to ${parsed.data.status.replace("_", " ")}.`,
    data: {
      publicId: project.publicId,
      status: parsed.data.status,
      actualCompletionDate: nextCompletionDate,
      clientPublicId: row.clientPublicId,
    },
  };
}

export async function updateProjectNotesService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string }>> {
  const parsed = updateProjectNotesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid internal notes.",
    };
  }

  const db = getDb();
  const rows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      isArchived: projects.isArchived,
      internalNotes: projects.internalNotes,
    })
    .from(projects)
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  const project = rows[0];
  if (!project) {
    return { ok: false, error: "Project not found." };
  }
  if (project.isArchived) {
    return {
      ok: false,
      error: "Archived projects are read-only. Restore the project before editing notes.",
    };
  }

  if (project.internalNotes === parsed.data.internalNotes) {
    return {
      ok: true,
      message: "No changes to internal notes.",
      data: { publicId: project.publicId },
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({
        internalNotes: parsed.data.internalNotes,
        updatedByUserId: actor.id,
      })
      .where(eq(projects.id, project.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_NOTES_UPDATED,
        entityType: "PROJECT",
        entityId: project.publicId,
        projectPublicId: project.publicId,
        // Never persist full internal notes text in audit metadata
        metadata: {
          projectCode: project.projectCode,
          hasNotes: Boolean(parsed.data.internalNotes),
          notesLength: parsed.data.internalNotes?.length ?? 0,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: "Internal notes saved.",
    data: { publicId: project.publicId },
  };
}

export async function updateProjectTeamService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<
  ServiceResult<{
    publicId: string;
    added: string[];
    removed: string[];
    updatedRoles: string[];
  }>
> {
  const parsed = updateProjectTeamSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid team assignments.",
    };
  }

  const db = getDb();
  const projectRows = await db
    .select({
      id: projects.id,
      publicId: projects.publicId,
      projectCode: projects.projectCode,
      isArchived: projects.isArchived,
    })
    .from(projects)
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  const project = projectRows[0];
  if (!project) {
    return { ok: false, error: "Project not found." };
  }
  if (project.isArchived) {
    return {
      ok: false,
      error: "Archived projects are read-only. Restore the project before modifying team assignments.",
    };
  }

  const existingAssignments = await db
    .select({
      id: projectAssignments.id,
      userId: projectAssignments.userId,
      assignmentRole: projectAssignments.assignmentRole,
      userPublicId: users.publicId,
      username: users.username,
      isActive: users.isActive,
    })
    .from(projectAssignments)
    .innerJoin(users, eq(projectAssignments.userId, users.id))
    .where(eq(projectAssignments.projectId, project.id));

  const existingByPublicId = new Map(
    existingAssignments.map((a) => [a.userPublicId, a]),
  );

  const requestedPublicIds = parsed.data.assignments.map((a) => a.userPublicId);
  const targetUserRows =
    requestedPublicIds.length > 0
      ? await db
          .select({
            id: users.id,
            publicId: users.publicId,
            username: users.username,
            isActive: users.isActive,
          })
          .from(users)
          .where(inArray(users.publicId, requestedPublicIds))
      : [];
  const targetUserMap = new Map(targetUserRows.map((u) => [u.publicId, u]));

  const toInsert: Array<{
    userId: number;
    username: string;
    assignmentRole: string | null;
  }> = [];
  const toUpdateRole: Array<{
    assignmentId: number;
    username: string;
    previousRole: string | null;
    newRole: string | null;
  }> = [];

  const requestedSet = new Set(requestedPublicIds);

  for (const reqItem of parsed.data.assignments) {
    const existing = existingByPublicId.get(reqItem.userPublicId);
    if (existing) {
      if (existing.assignmentRole !== reqItem.assignmentRole) {
        toUpdateRole.push({
          assignmentId: existing.id,
          username: existing.username,
          previousRole: existing.assignmentRole,
          newRole: reqItem.assignmentRole,
        });
      }
      continue;
    }

    // Newly added member MUST exist and be active
    const targetUser = targetUserMap.get(reqItem.userPublicId);
    if (!targetUser) {
      return {
        ok: false,
        error: "One or more selected team members could not be found.",
      };
    }
    if (!targetUser.isActive) {
      return {
        ok: false,
        error: `Deactivated account "@${targetUser.username}" cannot be newly assigned to a project.`,
      };
    }
    toInsert.push({
      userId: targetUser.id,
      username: targetUser.username,
      assignmentRole: reqItem.assignmentRole,
    });
  }

  const toDelete = existingAssignments.filter(
    (a) => !requestedSet.has(a.userPublicId),
  );

  if (
    toInsert.length === 0 &&
    toUpdateRole.length === 0 &&
    toDelete.length === 0
  ) {
    return {
      ok: true,
      message: "No team assignment changes detected.",
      data: {
        publicId: project.publicId,
        added: [],
        removed: [],
        updatedRoles: [],
      },
    };
  }

  const added = toInsert.map((i) =>
    i.assignmentRole ? `@${i.username} (${i.assignmentRole})` : `@${i.username}`,
  );
  const removed = toDelete.map((d) => `@${d.username}`);
  const updatedRoles = toUpdateRole.map(
    (u) =>
      `@${u.username}: ${u.previousRole ?? "Unassigned"} -> ${u.newRole ?? "Unassigned"}`,
  );

  await db.transaction(async (tx) => {
    if (toDelete.length > 0) {
      await tx.delete(projectAssignments).where(
        and(
          eq(projectAssignments.projectId, project.id),
          inArray(
            projectAssignments.id,
            toDelete.map((d) => d.id),
          ),
        ),
      );
    }

    for (const upd of toUpdateRole) {
      await tx
        .update(projectAssignments)
        .set({ assignmentRole: upd.newRole })
        .where(eq(projectAssignments.id, upd.assignmentId));
    }

    if (toInsert.length > 0) {
      await tx.insert(projectAssignments).values(
        toInsert.map((ins) => ({
          projectId: project.id,
          userId: ins.userId,
          assignmentRole: ins.assignmentRole,
          assignedByUserId: actor.id,
        })),
      );
    }

    await tx
      .update(projects)
      .set({ updatedByUserId: actor.id })
      .where(eq(projects.id, project.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_TEAM_UPDATED,
        entityType: "PROJECT",
        entityId: project.publicId,
        projectPublicId: project.publicId,
        metadata: {
          projectCode: project.projectCode,
          added,
          removed,
          updatedRoles,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: "Project team assignments updated.",
    data: {
      publicId: project.publicId,
      added,
      removed,
      updatedRoles,
    },
  };
}

export async function archiveProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<ServiceResult<{ publicId: string; clientPublicId: string }>> {
  const parsed = projectIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid project identifier." };
  }

  const db = getDb();
  const rows = await db
    .select({
      project: projects,
      clientPublicId: clients.publicId,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Project not found." };
  }

  const project = row.project;
  if (project.isArchived) {
    return { ok: false, error: "This project is already archived." };
  }

  if (!canArchiveProjectStatus(project.status)) {
    return {
      ok: false,
      error:
        "Only COMPLETED or CANCELLED projects can be archived. Update the project status to Completed or Cancelled first.",
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({
        isArchived: true,
        archivedAt: new Date(),
        archivedByUserId: actor.id,
        updatedByUserId: actor.id,
      })
      .where(eq(projects.id, project.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_ARCHIVED,
        entityType: "PROJECT",
        entityId: project.publicId,
        projectPublicId: project.publicId,
        metadata: {
          projectCode: project.projectCode,
          name: project.name,
          statusAtArchive: project.status,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Project "${project.name}" (${project.projectCode}) archived. Historical data and status (${project.status}) remain preserved.`,
    data: { publicId: project.publicId, clientPublicId: row.clientPublicId },
  };
}

export async function restoreProjectService(
  actor: ServiceActor,
  input: unknown,
  ctx: RequestContext,
): Promise<
  ServiceResult<{
    publicId: string;
    restoredStatus: string;
    clientPublicId: string;
  }>
> {
  const parsed = projectIdActionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid project identifier." };
  }

  const db = getDb();
  const rows = await db
    .select({
      project: projects,
      clientPublicId: clients.publicId,
    })
    .from(projects)
    .innerJoin(clients, eq(projects.clientId, clients.id))
    .where(eq(projects.publicId, parsed.data.projectPublicId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: false, error: "Project not found." };
  }

  const project = row.project;
  if (!project.isArchived) {
    return { ok: false, error: "This project is already active (not archived)." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({
        isArchived: false,
        archivedAt: null,
        archivedByUserId: null,
        updatedByUserId: actor.id,
      })
      .where(eq(projects.id, project.id));

    await writeAuditLog(
      {
        actorUserId: actor.id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.PROJECT_RESTORED,
        entityType: "PROJECT",
        entityId: project.publicId,
        projectPublicId: project.publicId,
        metadata: {
          projectCode: project.projectCode,
          name: project.name,
          restoredStatus: project.status,
        },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  return {
    ok: true,
    message: `Project "${project.name}" restored with status ${project.status}.`,
    data: {
      publicId: project.publicId,
      restoredStatus: project.status,
      clientPublicId: row.clientPublicId,
    },
  };
}
