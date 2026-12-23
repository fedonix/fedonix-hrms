"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  addHandoverItemService,
  completeHandoverService,
  createHandoverService,
  deleteHandoverItemService,
  reorderHandoverItemsService,
  reopenHandoverService,
  toggleHandoverItemService,
  updateHandoverDetailsService,
  updateHandoverItemService,
} from "@/server/services/handovers";

function handleHandoverError<T = undefined>(error: unknown): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete handover action. Please try again.",
  };
}

function revalidateHandoverPaths(projectPublicId?: string) {
  revalidatePath("/handovers");
  if (projectPublicId) {
    revalidatePath(`/projects/${projectPublicId}/handover`);
    revalidatePath(`/projects/${projectPublicId}/handover/print`);
  }
  revalidatePath("/audit");
  revalidatePath("/");
}

export async function createHandoverAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createHandoverService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function updateHandoverDetailsAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateHandoverDetailsService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function addHandoverItemAction(
  input: unknown,
): Promise<ServiceResult<{ itemPublicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await addHandoverItemService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function updateHandoverItemAction(
  input: unknown,
): Promise<ServiceResult<{ itemPublicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateHandoverItemService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function toggleHandoverItemAction(
  input: unknown,
): Promise<ServiceResult<{ itemPublicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await toggleHandoverItemService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function reorderHandoverItemsAction(
  input: unknown,
): Promise<ServiceResult<{ projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await reorderHandoverItemsService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function deleteHandoverItemAction(
  input: unknown,
): Promise<ServiceResult<{ projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await deleteHandoverItemService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function completeHandoverAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await completeHandoverService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}

export async function reopenHandoverAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await reopenHandoverService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateHandoverPaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleHandoverError(error);
  }
}
