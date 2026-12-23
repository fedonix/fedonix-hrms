"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  createEmployeeService,
  createSalaryRevisionService,
  updateEmployeeService,
} from "@/server/services/employees";

function handleEmployeeActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete employee action. Please try again.",
  };
}

function revalidateEmployeePaths(employeePublicId?: string) {
  revalidatePath("/employees");
  if (employeePublicId) {
    revalidatePath(`/employees/${employeePublicId}`);
  }
  revalidatePath("/finance/salaries");
  revalidatePath("/finance");
  revalidatePath("/audit");
}

export async function createEmployeeAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createEmployeeService(actor, input, ctx);
    if (res.ok) revalidateEmployeePaths(res.data?.publicId);
    return res;
  } catch (error) {
    return handleEmployeeActionError(error);
  }
}

export async function updateEmployeeAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateEmployeeService(actor, input, ctx);
    if (res.ok) revalidateEmployeePaths(res.data?.publicId);
    return res;
  } catch (error) {
    return handleEmployeeActionError(error);
  }
}

export async function createSalaryRevisionAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createSalaryRevisionService(actor, input, ctx);
    if (res.ok) revalidateEmployeePaths(res.data?.employeePublicId);
    return res;
  } catch (error) {
    return handleEmployeeActionError(error);
  }
}
