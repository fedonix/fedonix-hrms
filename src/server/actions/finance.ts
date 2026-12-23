"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  createProjectExpenseService,
  createProjectPaymentRefundService,
  createProjectPaymentService,
  updateProjectContractAmountService,
  voidProjectExpenseService,
  voidProjectPaymentRefundService,
  voidProjectPaymentService,
} from "@/server/services/finance";

function handleFinanceActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete project finance action. Please try again.",
  };
}

function revalidateFinancePaths(projectPublicId: string) {
  revalidatePath(`/projects/${projectPublicId}/finance`);
  revalidatePath(`/projects/${projectPublicId}`);
  revalidatePath("/finance/projects");
  revalidatePath("/finance");
  revalidatePath("/finance/cash-register");
  revalidatePath("/finance/reports");
  revalidatePath("/projects");
  revalidatePath("/audit");
  revalidatePath("/");
}

export async function updateProjectContractAmountAction(
  input: unknown,
): Promise<
  ServiceResult<{
    projectPublicId: string;
    projectCode: string;
    previousContractAmountPaise: number;
    newContractAmountPaise: number;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateProjectContractAmountService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function createProjectPaymentAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createProjectPaymentService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function voidProjectPaymentAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    paymentCode: string;
    projectPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidProjectPaymentService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function createProjectExpenseAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    expenseCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createProjectExpenseService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function voidProjectExpenseAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    expenseCode: string;
    projectPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidProjectExpenseService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function createProjectPaymentRefundAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    refundCode: string;
    projectPublicId: string;
    amountPaise: number;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createProjectPaymentRefundService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}

export async function voidProjectPaymentRefundAction(
  input: unknown,
): Promise<
  ServiceResult<{
    publicId: string;
    refundCode: string;
    projectPublicId: string;
  }>
> {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidProjectPaymentRefundService(actor, input, ctx);
    if (res.ok && res.data) {
      revalidateFinancePaths(res.data.projectPublicId);
    }
    return res;
  } catch (error) {
    return handleFinanceActionError(error);
  }
}
