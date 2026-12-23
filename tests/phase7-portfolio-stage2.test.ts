import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createPortfolioSchema,
  portfolioListFilterSchema,
  publishPortfolioSchema,
  reorderPortfolioSchema,
  updatePortfolioSchema,
} from "@/lib/validators/portfolio";
import { assertMemberAccess, AuthError } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";

function makeUser(
  id: number,
  role: "SUPER_ADMIN" | "MEMBER",
  isActive = true,
): AuthenticatedUser {
  return {
    id,
    publicId: String(id).padStart(26, "0"),
    username: `user${id}`,
    displayName: `User ${id}`,
    role,
    isActive,
    lastLoginAt: null,
    sessionId: id,
    sessionPublicId: String(id + 100).padStart(26, "0"),
    sessionExpiresAt: new Date(Date.now() + 86_400_000),
  };
}

describe("Phase 7 Stage 2 — Portfolio authorization & validators", () => {
  it("grants equal operational access to all 6 active users (1 SUPER_ADMIN + 5 MEMBER)", () => {
    const users = [
      makeUser(1, "SUPER_ADMIN"),
      makeUser(2, "MEMBER"),
      makeUser(3, "MEMBER"),
      makeUser(4, "MEMBER"),
      makeUser(5, "MEMBER"),
      makeUser(6, "MEMBER"),
    ];
    for (const u of users) {
      expect(assertMemberAccess(u).id).toBe(u.id);
    }
    expect(() => assertMemberAccess(null)).toThrow(AuthError);
    expect(() => assertMemberAccess(makeUser(7, "MEMBER", false))).toThrow(
      AuthError,
    );
  });

  it("validates create, update, publish, reorder, and filter inputs", () => {
    const validId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(
      createPortfolioSchema.safeParse({
        title: "Fedonix Web",
        summary: "A".repeat(25),
        projectPublicId: validId,
      }).success,
    ).toBe(true);

    expect(
      createPortfolioSchema.safeParse({
        title: "Bad URL",
        summary: "A".repeat(25),
        projectUrl: "http://insecure.example.com",
      }).success,
    ).toBe(false);

    expect(
      updatePortfolioSchema.safeParse({
        portfolioPublicId: "short",
        title: "Test",
        summary: "A".repeat(25),
      }).success,
    ).toBe(false);

    expect(
      publishPortfolioSchema.safeParse({
        portfolioPublicId: validId,
        approvalConfirmed: false,
      }).success,
    ).toBe(false);

    expect(
      publishPortfolioSchema.safeParse({
        portfolioPublicId: validId,
        approvalConfirmed: true,
      }).success,
    ).toBe(true);

    expect(
      reorderPortfolioSchema.safeParse({
        orderedPublicIds: [validId, validId],
      }).success,
    ).toBe(false);

    const parsedFilter = portfolioListFilterSchema.parse({
      status: "PUBLISHED",
      featured: "FEATURED",
      page: "2",
    });
    expect(parsedFilter.status).toBe("PUBLISHED");
    expect(parsedFilter.featured).toBe("FEATURED");
    expect(parsedFilter.page).toBe(2);
  });

  it("portfolio queries and services never reference private client, finance, credential, or internalNotes fields", () => {
    const queriesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/server/queries/portfolio.ts"),
      "utf8",
    );
    const servicesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/server/services/portfolio.ts"),
      "utf8",
    );
    const combined = `${queriesSrc}\n${servicesSrc}`
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    for (const forbidden of [
      "credentialFields",
      "projectPayments",
      "projectExpenses",
      "companyLedgerEntries",
      "internalNotes",
      "contractAmountPaise",
      "whatsappNumber",
      "clients.email",
      "clients.phone",
    ]) {
      expect(combined).not.toContain(forbidden);
    }
  });
});
