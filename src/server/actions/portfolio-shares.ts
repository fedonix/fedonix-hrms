"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  createPortfolioShareService,
  type CreatedShareResult,
  PortfolioShareServiceError,
  regeneratePortfolioShareService,
  revokePortfolioShareService,
} from "@/server/services/portfolio-shares";

function handleShareError<T = undefined>(error: unknown): ServiceResult<T> {
  if (
    error instanceof AuthError ||
    error instanceof PortfolioShareServiceError
  ) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete share operation. Please try again.",
  };
}

export async function createPortfolioShareAction(
  input: unknown,
): Promise<ServiceResult<CreatedShareResult>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await createPortfolioShareService(actor, input, ctx);
    revalidatePath("/portfolio/share");
    revalidatePath("/audit");
    return { ok: true, message: "Share link generated.", data };
  } catch (error) {
    return handleShareError(error);
  }
}

export async function regeneratePortfolioShareAction(
  input: unknown,
): Promise<ServiceResult<{ sharePublicId: string; shareUrl: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await regeneratePortfolioShareService(actor, input, ctx);
    revalidatePath("/portfolio/share");
    revalidatePath("/audit");
    return {
      ok: true,
      message: "New share link generated (previous link is now invalid).",
      data,
    };
  } catch (error) {
    return handleShareError(error);
  }
}

export async function revokePortfolioShareAction(
  input: unknown,
): Promise<ServiceResult<{ sharePublicId: string; revokedAtIso: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await revokePortfolioShareService(actor, input, ctx);
    revalidatePath("/portfolio/share");
    revalidatePath("/audit");
    return { ok: true, message: "Share link revoked.", data };
  } catch (error) {
    return handleShareError(error);
  }
}
