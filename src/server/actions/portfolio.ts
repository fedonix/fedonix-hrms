"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  archivePortfolioProjectService,
  createPortfolioProjectService,
  publishPortfolioProjectService,
  reorderPortfolioProjectsService,
  restorePortfolioProjectService,
  toggleFeaturedPortfolioService,
  unpublishPortfolioProjectService,
  updatePortfolioProjectService,
} from "@/server/services/portfolio";
import {
  PortfolioImageServiceError,
  reorderPortfolioImagesService,
  setCoverPortfolioImageService,
  updatePortfolioImageService,
} from "@/server/services/portfolio-images";

function handlePortfolioActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError || error instanceof PortfolioImageServiceError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete portfolio action. Please try again.",
  };
}

function revalidatePortfolioPaths(publicId?: string, slug?: string) {
  revalidatePath("/portfolio");
  if (publicId) {
    revalidatePath(`/portfolio/${publicId}`);
  }
  revalidatePath("/work");
  if (slug) {
    revalidatePath(`/work/${slug}`);
  }
  revalidatePath("/projects");
  revalidatePath("/audit");
  revalidatePath("/");
}

export async function createPortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createPortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function updatePortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updatePortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function publishPortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await publishPortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function unpublishPortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await unpublishPortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function archivePortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await archivePortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function restorePortfolioProjectAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; slug: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await restorePortfolioProjectService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId, res.data.slug);
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function toggleFeaturedPortfolioAction(
  input: unknown,
): Promise<ServiceResult<{ publicId: string; isFeatured: boolean }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await toggleFeaturedPortfolioService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidatePortfolioPaths(res.data.publicId);
      revalidatePath("/work/[slug]", "page");
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function reorderPortfolioProjectsAction(
  input: unknown,
): Promise<ServiceResult<{ itemCount: number }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await reorderPortfolioProjectsService(actor, input, ctx);
    if (res.ok) {
      revalidatePortfolioPaths();
    }
    return res;
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function updatePortfolioImageAction(
  input: unknown,
  portfolioPublicId: string,
): Promise<ServiceResult<{ publicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await updatePortfolioImageService(actor, input, ctx);
    revalidatePortfolioPaths(portfolioPublicId);
    return { ok: true, message: "Image details updated.", data };
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function setCoverPortfolioImageAction(
  input: unknown,
  portfolioPublicId: string,
): Promise<ServiceResult<{ publicId: string }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await setCoverPortfolioImageService(actor, input, ctx);
    revalidatePortfolioPaths(portfolioPublicId);
    return { ok: true, message: "Cover image updated.", data };
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}

export async function reorderPortfolioImagesAction(
  input: unknown,
  portfolioPublicId: string,
): Promise<ServiceResult<{ imageCount: number }>> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const data = await reorderPortfolioImagesService(actor, input, ctx);
    revalidatePortfolioPaths(portfolioPublicId);
    return { ok: true, message: "Image order updated.", data };
  } catch (error) {
    return handlePortfolioActionError(error);
  }
}
