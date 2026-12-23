import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  buildSafeCompanyFinanceAuditMetadata,
  buildSafeEmployeeSalaryAuditMetadata,
} from "@/server/audit";
import {
  assertMemberAccess,
  assertSuperAdmin,
  AuthError,
} from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

function makeUser(
  id: number,
  username: string,
  role: "SUPER_ADMIN" | "MEMBER",
  isActive = true,
): AuthenticatedUser {
  return {
    id,
    publicId: `01USER${String(id).padStart(20, "0")}`,
    username,
    displayName: `User ${id}`,
    role,
    isActive,
    lastLoginAt: new Date(),
    sessionId: 200 + id,
    sessionPublicId: `01SESS${String(id).padStart(20, "0")}`,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
  };
}

const sixUsers: AuthenticatedUser[] = [
  makeUser(1, "superadmin", "SUPER_ADMIN", true),
  makeUser(2, "member1", "MEMBER", true),
  makeUser(3, "member2", "MEMBER", true),
  makeUser(4, "member3", "MEMBER", true),
  makeUser(5, "member4", "MEMBER", true),
  makeUser(6, "member5", "MEMBER", true),
];

describe("Phase 5 Six-User Authorization & Audit Metadata Hygiene", () => {
  it("grants equal operational access to all six active accounts and preserves Super Admin governance", () => {
    for (const u of sixUsers) {
      expect(assertMemberAccess(u).publicId).toBe(u.publicId);
    }

    expect(assertSuperAdmin(sixUsers[0]!).role).toBe("SUPER_ADMIN");
    for (const member of sixUsers.slice(1)) {
      expect(() => assertSuperAdmin(member)).toThrowError(AuthError);
    }

    const deactivated = makeUser(9, "deactivated", "MEMBER", false);
    expect(() => assertMemberAccess(null)).toThrowError(AuthError);
    expect(() => assertMemberAccess(deactivated)).toThrowError(AuthError);
  });

  it("registers all Phase 5 canonical audit actions and scrubs disallowed/secret fields", () => {
    const requiredActions = [
      "PROJECT_REFUND_CREATED",
      "PROJECT_REFUND_VOIDED",
      "FINANCIAL_ACCOUNT_CREATED",
      "FINANCIAL_ACCOUNT_UPDATED",
      "FINANCIAL_ACCOUNT_ARCHIVED",
      "FINANCIAL_ACCOUNT_RESTORED",
      "OPENING_BALANCE_RECORDED",
      "OPENING_BALANCE_ADJUSTED",
      "LEDGER_ACCOUNT_RECONCILED",
      "COMPANY_EXPENSE_CREATED",
      "COMPANY_EXPENSE_VOIDED",
      "COMPANY_INCOME_CREATED",
      "COMPANY_INCOME_VOIDED",
      "ACCOUNT_TRANSFER_CREATED",
      "ACCOUNT_TRANSFER_VOIDED",
      "EMPLOYEE_CREATED",
      "EMPLOYEE_UPDATED",
      "EMPLOYEE_STATUS_CHANGED",
      "SALARY_REVISION_CREATED",
      "SALARY_PERIOD_CREATED",
      "SALARY_PERIOD_UPDATED",
      "SALARY_PAYMENT_CREATED",
      "SALARY_PAYMENT_VOIDED",
    ] as const;

    for (const action of requiredActions) {
      expect(AUDIT_ACTIONS[action]).toBe(action);
    }

    const compMeta = buildSafeCompanyFinanceAuditMetadata({
      expenseCode: "CEX-0001",
      amountPaise: 800_000,
      voidReason: "Duplicate electricity bill entered",
      reason: "Corrected initial bank statement balance",
      notes: "RAW_NOTE_MUST_NOT_PASS",
      password: "secret",
    });
    expect(compMeta.expenseCode).toBe("CEX-0001");
    expect(compMeta.voidReason).toBe("Duplicate electricity bill entered");
    expect(compMeta.reason).toBe("Corrected initial bank statement balance");
    expect(compMeta.notes).toBeUndefined();
    expect(compMeta.password).toBeUndefined();

    const salMeta = buildSafeEmployeeSalaryAuditMetadata({
      employeeCode: "EMP-0001",
      paymentCode: "SAL-0001",
      revisionReason: "Annual increment",
      voidReason: "Wrong bank account chosen",
      notes: "PRIVATE_HR_NOTE_MUST_NOT_PASS",
      phone: "9999999999",
    });
    expect(salMeta.employeeCode).toBe("EMP-0001");
    expect(salMeta.revisionReason).toBe("Annual increment");
    expect(salMeta.voidReason).toBe("Wrong bank account chosen");
    expect(salMeta.notes).toBeUndefined();
    expect(salMeta.phone).toBeUndefined();
  });
});
