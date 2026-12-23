import { describe, expect, it } from "vitest";
import {
  createProjectExpenseSchema,
  createProjectPaymentSchema,
} from "@/lib/validators/finance";
import {
  AUDIT_ACTIONS,
  buildSafeFinanceAuditMetadata,
  scrubAuditMetadata,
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
    sessionId: 100 + id,
    sessionPublicId: `01SESS${String(id).padStart(20, "0")}`,
    sessionExpiresAt: new Date(Date.now() + 3600_000),
  };
}

const sixActiveUsers: AuthenticatedUser[] = [
  makeUser(1, "superadmin", "SUPER_ADMIN", true),
  makeUser(2, "member1", "MEMBER", true),
  makeUser(3, "member2", "MEMBER", true),
  makeUser(4, "member3", "MEMBER", true),
  makeUser(5, "member4", "MEMBER", true),
  makeUser(6, "member5", "MEMBER", true),
];

describe("Phase 4 Six-User Authorization, Audit Metadata & Tampering Prevention", () => {
  it("grants equal operational finance access to all six active accounts (1 SUPER_ADMIN + 5 MEMBER)", () => {
    for (const user of sixActiveUsers) {
      expect(assertMemberAccess(user).publicId).toBe(user.publicId);
    }
  });

  it("blocks unauthenticated and deactivated users with 401 UNAUTHORIZED", () => {
    const deactivatedMember = makeUser(7, "ex.member", "MEMBER", false);
    const deactivatedAdmin = makeUser(8, "ex.admin", "SUPER_ADMIN", false);

    for (const candidate of [null, deactivatedMember, deactivatedAdmin]) {
      expect(() => assertMemberAccess(candidate)).toThrowError(AuthError);
      try {
        assertMemberAccess(candidate);
      } catch (err) {
        expect((err as AuthError).status).toBe(401);
        expect((err as AuthError).code).toBe("UNAUTHORIZED");
      }
    }
  });

  it("preserves SUPER_ADMIN governance isolation while granting MEMBER operational finance access", () => {
    expect(assertSuperAdmin(sixActiveUsers[0]!).role).toBe("SUPER_ADMIN");
    for (const member of sixActiveUsers.slice(1)) {
      expect(() => assertSuperAdmin(member)).toThrowError(AuthError);
    }
  });

  it("defines all five required Phase 4 audit actions and filters finance audit metadata strictly", () => {
    const requiredActions = [
      "PROJECT_CONTRACT_UPDATED",
      "PAYMENT_CREATED",
      "PAYMENT_VOIDED",
      "EXPENSE_CREATED",
      "EXPENSE_VOIDED",
    ] as const;

    for (const action of requiredActions) {
      expect(AUDIT_ACTIONS[action]).toBe(action);
    }

    const safeMeta = buildSafeFinanceAuditMetadata({
      projectCode: "FDX-2026-001",
      paymentCode: "PAY-0001",
      amountPaise: 200_000,
      voidReason: "Duplicate bank transfer recorded in error",
      hasNotes: true,
      // Disallowed / sensitive keys that MUST be stripped:
      notes: "Sensitive raw internal remark",
      password: "secret-password",
      apiKey: "live_api_key",
      totalReceivedPaise: 999_999_999,
    });

    expect(safeMeta.projectCode).toBe("FDX-2026-001");
    expect(safeMeta.paymentCode).toBe("PAY-0001");
    expect(safeMeta.amountPaise).toBe(200_000);
    expect(safeMeta.voidReason).toBe(
      "Duplicate bank transfer recorded in error",
    );
    expect(safeMeta.hasNotes).toBe(true);
    expect(safeMeta.notes).toBeUndefined();
    expect(safeMeta.password).toBeUndefined();
    expect(safeMeta.apiKey).toBeUndefined();
    expect(safeMeta.totalReceivedPaise).toBeUndefined();

    // Direct scrubber still preserves voidReason while redacting sensitive keys
    const scrubbed = scrubAuditMetadata({
      voidReason: "Wrong amount entered",
      notes: "Should be redacted",
      token: "tok_123",
    });
    expect(scrubbed?.voidReason).toBe("Wrong amount entered");
    expect(scrubbed?.notes).toBe("[REDACTED]");
    expect(scrubbed?.token).toBe("[REDACTED]");
  });

  it("strips browser-submitted financial summary totals during Zod parsing", () => {
    const paymentParsed = createProjectPaymentSchema.parse({
      projectPublicId: "01JPROJECT0000000000000001",
      paymentType: "ADVANCE",
      amountInr: "2000",
      paymentDate: "2026-12-23",
      paymentMethod: "UPI",
      // Browser tampering attempt:
      totalReceivedPaise: 99_999_999,
      outstandingAmountPaise: 0,
      availableProjectCashPaise: 99_999_999,
      projectProfitPaise: 99_999_999,
    }) as Record<string, unknown>;

    expect(paymentParsed.totalReceivedPaise).toBeUndefined();
    expect(paymentParsed.outstandingAmountPaise).toBeUndefined();
    expect(paymentParsed.availableProjectCashPaise).toBeUndefined();
    expect(paymentParsed.projectProfitPaise).toBeUndefined();

    const expenseParsed = createProjectExpenseSchema.parse({
      projectPublicId: "01JPROJECT0000000000000001",
      category: "Domain",
      amountInr: "500",
      expenseDate: "2026-12-23",
      description: "Domain registration",
      projectProfitPaise: 99_999_999,
    }) as Record<string, unknown>;

    expect(expenseParsed.projectProfitPaise).toBeUndefined();
  });
});
