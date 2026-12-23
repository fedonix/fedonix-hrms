"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  createSalaryPaymentService,
  generateSalaryPeriodsService,
  updateSalaryPeriodService,
  voidSalaryPaymentService,
} from "@/server/services/salaries";

function handleSalaryActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete salary action. Please try again.",
  };
}

function revalidateSalaryPaths(employeePublicId?: string) {
  revalidatePath("/finance/salaries");
  revalidatePath("/finance");
  revalidatePath("/finance/cash-register");
  revalidatePath("/finance/reports");
  revalidatePath("/employees");
  if (employeePublicId) {
    revalidatePath(`/employees/${employeePublicId}`);
  }
  revalidatePath("/audit");
  revalidatePath("/");
}

export async function generateSalaryPeriodsAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await generateSalaryPeriodsService(actor, input, ctx);
    if (res.ok) revalidateSalaryPaths();
    return res;
  } catch (error) {
    return handleSalaryActionError(error);
  }
}

export async function updateSalaryPeriodAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateSalaryPeriodService(actor, input, ctx);
    if (res.ok) revalidateSalaryPaths();
    return res;
  } catch (error) {
    return handleSalaryActionError(error);
  }
}

export async function createSalaryPaymentAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createSalaryPaymentService(actor, input, ctx);
    if (res.ok) revalidateSalaryPaths();
    return res;
  } catch (error) {
    return handleSalaryActionError(error);
  }
}

export async function voidSalaryPaymentAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidSalaryPaymentService(actor, input, ctx);
    if (res.ok) revalidateSalaryPaths(res.data?.employeePublicId);
    return res;
  } catch (error) {
    return handleSalaryActionError(error);
  }
}
