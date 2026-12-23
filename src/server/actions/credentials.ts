"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  archiveCredentialService,
  createCredentialService,
  restoreCredentialService,
  updateCredentialService,
} from "@/server/services/credentials";

function handleCredentialActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete credential action. Please try again.",
  };
}

export async function createCredentialAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    credentialCode: string;
    clientPublicId: string;
    projectPublicId: string | null;
    recordVersion: number;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createCredentialService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/credentials");
      revalidatePath(`/clients/${res.data.clientPublicId}`);
      if (res.data.projectPublicId) {
        revalidatePath(`/projects/${res.data.projectPublicId}`);
        revalidatePath(`/projects/${res.data.projectPublicId}/credentials`);
      }
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleCredentialActionError(error);
  }
}

export async function updateCredentialAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    credentialCode: string;
    recordVersion: number;
    previousProjectPublicId: string | null;
    newProjectPublicId: string | null;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateCredentialService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/credentials");
      revalidatePath(`/credentials/${res.data.publicId}`);
      if (res.data.previousProjectPublicId) {
        revalidatePath(`/projects/${res.data.previousProjectPublicId}`);
        revalidatePath(
          `/projects/${res.data.previousProjectPublicId}/credentials`,
        );
      }
      if (
        res.data.newProjectPublicId &&
        res.data.newProjectPublicId !== res.data.previousProjectPublicId
      ) {
        revalidatePath(`/projects/${res.data.newProjectPublicId}`);
        revalidatePath(`/projects/${res.data.newProjectPublicId}/credentials`);
      }
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleCredentialActionError(error);
  }
}

export async function archiveCredentialAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string | null }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await archiveCredentialService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/credentials");
      revalidatePath(`/credentials/${res.data.publicId}`);
      if (res.data.projectPublicId) {
        revalidatePath(`/projects/${res.data.projectPublicId}`);
        revalidatePath(`/projects/${res.data.projectPublicId}/credentials`);
      }
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleCredentialActionError(error);
  }
}

export async function restoreCredentialAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; projectPublicId: string | null }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await restoreCredentialService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePath("/credentials");
      revalidatePath(`/credentials/${res.data.publicId}`);
      if (res.data.projectPublicId) {
        revalidatePath(`/projects/${res.data.projectPublicId}`);
        revalidatePath(`/projects/${res.data.projectPublicId}/credentials`);
      }
      revalidatePath("/audit");
    }
    return res;
  } catch (error) {
    return handleCredentialActionError(error);
  }
}
