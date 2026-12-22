import { describe, expect, it } from "vitest";
import { PROJECT_STATUSES } from "@/db/schema";
import {
  addCalendarDays,
  diffCalendarDays,
  isValidCalendarDate,
} from "@/lib/dates";
import {
  buildWhatsAppHref,
  createClientSchema,
} from "@/lib/validators/clients";
import {
  canArchiveProjectStatus,
  createProjectSchema,
  resolveActualCompletionDate,
  updateProjectSchema,
} from "@/lib/validators/projects";
import {
  formatClientCode,
  formatProjectCode,
  isRetryableTransactionError,
  runWithSequenceRetry,
} from "@/server/codes/sequence";

const VALID_ULID = "01JABCDEFGHJKMNPQRSTVWXYZ1";
const VALID_ULID_2 = "01JABCDEFGHJKMNPQRSTVWXYZ2";

describe("Phase 2 Client Validation", () => {
  it("accepts minimal individual client with only displayName and normalizes blank optional fields to null", () => {
    const parsed = createClientSchema.safeParse({
      clientType: "INDIVIDUAL",
      displayName: "  Arjun Nair  ",
      contactPerson: "   ",
      businessName: "",
      businessType: "",
      email: "  ",
      phone: "",
      whatsappNumber: "",
      address: "",
      notes: "",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.displayName).toBe("Arjun Nair");
    expect(parsed.data.clientType).toBe("INDIVIDUAL");
    expect(parsed.data.contactPerson).toBeNull();
    expect(parsed.data.businessName).toBeNull();
    expect(parsed.data.businessType).toBeNull();
    expect(parsed.data.email).toBeNull();
    expect(parsed.data.phone).toBeNull();
    expect(parsed.data.whatsappNumber).toBeNull();
    expect(parsed.data.address).toBeNull();
    expect(parsed.data.notes).toBeNull();
  });

  it("accepts full business client and validates email/phone formats", () => {
    const valid = createClientSchema.safeParse({
      clientType: "BUSINESS",
      displayName: "Kaveri Silks",
      contactPerson: "Meera Nair",
      businessName: "Kaveri Silks Pvt Ltd",
      businessType: "Retail & Handloom",
      email: "meera@kaverisilks.in",
      phone: "+91 98765 43210",
      whatsappNumber: "+919876543210",
      address: "MG Road, Kochi, Kerala",
      notes: "Prefers WhatsApp updates.",
    });
    expect(valid.success).toBe(true);

    const invalidEmail = createClientSchema.safeParse({
      displayName: "Bad Email Client",
      email: "not-an-email",
    });
    expect(invalidEmail.success).toBe(false);

    const missingName = createClientSchema.safeParse({
      displayName: " ",
    });
    expect(missingName.success).toBe(false);

    expect(buildWhatsAppHref("+91 98765-43210")).toBe("https://wa.me/919876543210");
    expect(buildWhatsAppHref("123")).toBeNull();
  });
});

describe("Phase 2 Project Validation, Dates, URLs & Completion Automation", () => {
  it("accepts all 7 lifecycle statuses and arbitrary custom project types", () => {
    for (const status of PROJECT_STATUSES) {
      const res = createProjectSchema.safeParse({
        name: `Project ${status}`,
        clientPublicId: VALID_ULID,
        status,
        projectType: "Custom ERP + WhatsApp Bot",
        startDate: "2026-06-01",
        expectedDeliveryDate: "2026-07-15",
      });
      expect(res.success, `Status ${status} should be valid`).toBe(true);
    }
  });

  it("rejects impossible calendar dates and date range inversions", () => {
    expect(isValidCalendarDate("2026-02-28")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(addCalendarDays("2026-02-27", 3)).toBe("2026-03-02");
    expect(diffCalendarDays("2026-06-01", "2026-06-10")).toBe(9);

    const badDate = createProjectSchema.safeParse({
      name: "Bad Date Project",
      clientPublicId: VALID_ULID,
      startDate: "2026-02-31",
    });
    expect(badDate.success).toBe(false);

    const deliveryBeforeStart = createProjectSchema.safeParse({
      name: "Inverted Dates",
      clientPublicId: VALID_ULID,
      startDate: "2026-08-10",
      expectedDeliveryDate: "2026-08-09",
    });
    expect(deliveryBeforeStart.success).toBe(false);

    const completionBeforeStart = updateProjectSchema.safeParse({
      projectPublicId: VALID_ULID_2,
      name: "Inverted Completion",
      clientPublicId: VALID_ULID,
      status: "COMPLETED",
      startDate: "2026-08-10",
      actualCompletionDate: "2026-08-05",
    });
    expect(completionBeforeStart.success).toBe(false);
  });

  it("enforces safe http/https URLs and rejects javascript/data schemes", () => {
    expect(
      createProjectSchema.safeParse({
        name: "Safe URL Project",
        clientPublicId: VALID_ULID,
        websiteUrl: "https://fedonix.in/demo",
      }).success,
    ).toBe(true);

    expect(
      createProjectSchema.safeParse({
        name: "XSS URL Project",
        clientPublicId: VALID_ULID,
        websiteUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      createProjectSchema.safeParse({
        name: "Data URL Project",
        clientPublicId: VALID_ULID,
        websiteUrl: "data:text/html,<script>alert(1)</script>",
      }).success,
    ).toBe(false);
  });

  it("enforces completion date automation across transitions, reopenings, and manual overrides", () => {
    const today = "2026-12-22";

    // Transition into COMPLETED when null -> auto-populates business date
    expect(
      resolveActualCompletionDate({
        mode: "STATUS_TRANSITION",
        currentStatus: "IN_PROGRESS",
        nextStatus: "COMPLETED",
        existingCompletionDate: null,
        currentBusinessDate: today,
      }),
    ).toBe(today);

    // Transition into COMPLETED when existing date present -> preserves existing date
    expect(
      resolveActualCompletionDate({
        mode: "STATUS_TRANSITION",
        currentStatus: "REVIEW",
        nextStatus: "COMPLETED",
        existingCompletionDate: "2026-11-15",
        currentBusinessDate: today,
      }),
    ).toBe("2026-11-15");

    // Reopening a COMPLETED project -> preserves previous completion date
    expect(
      resolveActualCompletionDate({
        mode: "STATUS_TRANSITION",
        currentStatus: "COMPLETED",
        nextStatus: "IN_PROGRESS",
        existingCompletionDate: "2026-11-15",
        currentBusinessDate: today,
      }),
    ).toBe("2026-11-15");

    // Returning to COMPLETED again when still set -> preserves; when cleared -> populates
    expect(
      resolveActualCompletionDate({
        mode: "STATUS_TRANSITION",
        currentStatus: "IN_PROGRESS",
        nextStatus: "COMPLETED",
        existingCompletionDate: "2026-11-15",
        currentBusinessDate: today,
      }),
    ).toBe("2026-11-15");

    expect(
      resolveActualCompletionDate({
        mode: "STATUS_TRANSITION",
        currentStatus: "IN_PROGRESS",
        nextStatus: "COMPLETED",
        existingCompletionDate: null,
        currentBusinessDate: today,
      }),
    ).toBe(today);

    // Explicit manual date during EDIT is never overwritten
    expect(
      resolveActualCompletionDate({
        mode: "EDIT",
        currentStatus: "IN_PROGRESS",
        nextStatus: "COMPLETED",
        existingCompletionDate: null,
        requestedCompletionDate: "2026-12-10",
        currentBusinessDate: today,
      }),
    ).toBe("2026-12-10");

    // Explicit clear while already COMPLETED respects null
    expect(
      resolveActualCompletionDate({
        mode: "EDIT",
        currentStatus: "COMPLETED",
        nextStatus: "COMPLETED",
        existingCompletionDate: "2026-11-15",
        requestedCompletionDate: null,
        currentBusinessDate: today,
      }),
    ).toBeNull();
  });

  it("enforces project archive eligibility strictly for COMPLETED and CANCELLED", () => {
    expect(canArchiveProjectStatus("COMPLETED")).toBe(true);
    expect(canArchiveProjectStatus("CANCELLED")).toBe(true);
    expect(canArchiveProjectStatus("INQUIRY")).toBe(false);
    expect(canArchiveProjectStatus("PLANNING")).toBe(false);
    expect(canArchiveProjectStatus("IN_PROGRESS")).toBe(false);
    expect(canArchiveProjectStatus("ON_HOLD")).toBe(false);
    expect(canArchiveProjectStatus("REVIEW")).toBe(false);
  });

  it("rejects duplicate team member assignments in input", () => {
    const dup = createProjectSchema.safeParse({
      name: "Duplicate Team",
      clientPublicId: VALID_ULID,
      assignments: [
        { userPublicId: VALID_ULID_2, assignmentRole: "Lead" },
        { userPublicId: VALID_ULID_2, assignmentRole: "QA" },
      ],
    });
    expect(dup.success).toBe(false);
  });
});

describe("Code Formatting & Bounded Transient Conflict Retries", () => {
  it("formats sequential client and yearly project codes cleanly", () => {
    expect(formatClientCode(1)).toBe("CL-0001");
    expect(formatClientCode(42)).toBe("CL-0042");
    expect(formatClientCode(10500)).toBe("CL-10500");
    expect(formatProjectCode(2026, 1)).toBe("FDX-2026-001");
    expect(formatProjectCode(2026, 1234)).toBe("FDX-2026-1234");
  });

  it("retries only recognized transient transaction conflicts with bounded attempts", async () => {
    expect(isRetryableTransactionError({ code: "ER_LOCK_DEADLOCK" })).toBe(true);
    expect(isRetryableTransactionError({ errno: 9007, message: "Write conflict" })).toBe(true);
    expect(isRetryableTransactionError({ code: "ER_NO_REFERENCED_ROW_2" })).toBe(false);
    expect(isRetryableTransactionError(new Error("Validation failed"))).toBe(false);

    let attempts = 0;
    const result = await runWithSequenceRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw { code: "ER_LOCK_DEADLOCK", message: "Deadlock found" };
        }
        return "FDX-2026-001";
      },
      { maxAttempts: 5, baseDelayMs: 5 },
    );
    expect(result).toBe("FDX-2026-001");
    expect(attempts).toBe(3);

    // Non-retryable error fails immediately on attempt 1
    let nonRetryAttempts = 0;
    await expect(
      runWithSequenceRetry(
        async () => {
          nonRetryAttempts += 1;
          throw new Error("Non-transient failure");
        },
        { maxAttempts: 5, baseDelayMs: 5 },
      ),
    ).rejects.toThrow("Non-transient failure");
    expect(nonRetryAttempts).toBe(1);
  });
});
