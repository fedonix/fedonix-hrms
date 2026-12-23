"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  archiveProjectService,
  createProjectService,
  restoreProjectService,
  updateProjectNotesService,
  updateProjectService,
  updateProjectStatusService,
  updateProjectTeamService,
} from "@/server/services/projects";

function handleProjectActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete project action. Please try again.",
  };
}

export async function createProjectAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    projectCode: string;
    clientPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath("/finance/projects");
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.clientPublicId}`);
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function updateProjectAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    projectCode: string;
    previousClientPublicId: string;
    newClientPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath(`/projects/${res.data.publicId}/finance`);
      revalidatePath("/finance/projects");
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.previousClientPublicId}`);
      if (res.data.newClientPublicId !== res.data.previousClientPublicId) {
        revalidatePath(`/clients/${res.data.newClientPublicId}`);
      }
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function updateProjectStatusAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    status: string;
    actualCompletionDate: string | null;
    clientPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateProjectStatusService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath(`/projects/${res.data.publicId}/finance`);
      revalidatePath("/finance/projects");
      revalidatePath(`/clients/${res.data.clientPublicId}`);
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function updateProjectNotesAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateProjectNotesService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function updateProjectTeamAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    added: string[];
    removed: string[];
    updatedRoles: string[];
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateProjectTeamService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function archiveProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; clientPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await archiveProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath(`/projects/${res.data.publicId}/finance`);
      revalidatePath("/finance/projects");
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.clientPublicId}`);
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}

export async function restoreProjectAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    restoredStatus: string;
    clientPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await restoreProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${res.data.publicId}`);
      revalidatePath(`/projects/${res.data.publicId}/finance`);
      revalidatePath("/finance/projects");
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.clientPublicId}`);
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleProjectActionError(error);
  }
}
