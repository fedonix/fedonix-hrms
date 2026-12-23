"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireMemberAccess } from "@/server/auth/guards";
import { getRequestContextFromHeaders } from "@/server/auth/request-context";
import type { ServiceResult } from "@/server/services/clients";
import {
  adjustAccountOpeningBalanceService,
  createAccountTransferService,
  createFinancialAccountService,
  reconcileHistoricalLedgerAccountService,
  recordAccountOpeningBalanceService,
  toggleFinancialAccountStatusService,
  updateFinancialAccountService,
  voidAccountTransferService,
} from "@/server/services/company-accounts";
import {
  createCompanyExpenseService,
  voidCompanyExpenseService,
} from "@/server/services/company-expenses";
import {
  createCompanyOtherIncomeService,
  voidCompanyOtherIncomeService,
} from "@/server/services/company-income";

function handleCompanyFinanceActionError<T = undefined>(
  error: unknown,
): ServiceResult<T> {
  if (error instanceof AuthError) {
    return { ok: false, error: error.message };
  }
  return {
    ok: false,
    error: "Could not complete company finance action. Please try again.",
  };
}

function revalidateCompanyFinancePaths() {
  revalidatePath("/finance");
  revalidatePath("/finance/company-expenses");
  revalidatePath("/finance/income");
  revalidatePath("/finance/cash-register");
  revalidatePath("/finance/reports");
  revalidatePath("/finance/projects");
  revalidatePath("/settings");
  revalidatePath("/audit");
  revalidatePath("/");
}

export async function createFinancialAccountAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createFinancialAccountService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function updateFinancialAccountAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await updateFinancialAccountService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function toggleFinancialAccountStatusAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await toggleFinancialAccountStatusService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function recordAccountOpeningBalanceAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await recordAccountOpeningBalanceService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function adjustAccountOpeningBalanceAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await adjustAccountOpeningBalanceService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function reconcileHistoricalLedgerAccountAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await reconcileHistoricalLedgerAccountService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function createAccountTransferAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createAccountTransferService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function voidAccountTransferAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidAccountTransferService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function createCompanyExpenseAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createCompanyExpenseService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function voidCompanyExpenseAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidCompanyExpenseService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function createCompanyOtherIncomeAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await createCompanyOtherIncomeService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}

export async function voidCompanyOtherIncomeAction(input: unknown) {
  try {
    const actor = await requireMemberAccess();
    const ctx = await getRequestContextFromHeaders();
    const res = await voidCompanyOtherIncomeService(actor, input, ctx);
    if (res.ok) revalidateCompanyFinancePaths();
    return res;
  } catch (error) {
    return handleCompanyFinanceActionError(error);
  }
}
