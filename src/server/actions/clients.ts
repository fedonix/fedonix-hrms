"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import {
  archiveClientService,
  createClientService,
  restoreClientService,
  updateClientService,
  type ServiceResult,
} from "@/server/services/clients";

function handleClientActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete client action. Please try again.",
  };
}

export async function createClientAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; clientCode: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createClientService(actor, input, ctx);
    if (res.ok) {
      revalidatePath("/clients");
      revalidatePath("/projects");
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleClientActionError(error);
  }
}

export async function updateClientAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; clientCode: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateClientService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.publicId}`);
      revalidatePath("/projects");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleClientActionError(error);
  }
}

export async function archiveClientAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; linkedProjectCount: number }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await archiveClientService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.publicId}`);
      revalidatePath("/projects");
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleClientActionError(error);
  }
}

export async function restoreClientAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await restoreClientService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/clients");
      revalidatePath(`/clients/${res.data.publicId}`);
      revalidatePath("/projects");
      revalidatePath("/");
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleClientActionError(error);
  }
}
