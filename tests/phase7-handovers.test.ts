import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  completeHandoverActionSchema,
  reopenHandoverActionSchema,
  updateHandoverDetailsSchema,
} from "@/lib/validators/handovers";
import { toHandoverPrintSummary, type HandoverWorkspaceData } from "@/server/queries/handovers";

describe("Phase 7 Stage 6 — Handover validators, isolation & print summary", () => {
  const validId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

  it("enforces secret-pattern rejection, completion confirmation, and mandatory reopen reason", () => {
    expect(
      updateHandoverDetailsSchema.safeParse({
        handoverPublicId: validId,
        trainingStatus: "COMPLETED",
        hostingNotes: "password: supersecret123",
      }).success,
    ).toBe(false);

    expect(
      completeHandoverActionSchema.safeParse({
        handoverPublicId: validId,
        confirmationText: "YES",
      }).success,
    ).toBe(false);

    expect(
      reopenHandoverActionSchema.safeParse({
        handoverPublicId: validId,
        reason: "no",
      }).success,
    ).toBe(false);
  });

  it("handover queries and services never import or query credentialFields", () => {
    for (const rel of [
      "src/server/queries/handovers.ts",
      "src/server/services/handovers.ts",
    ]) {
      const src = fs
        .readFileSync(path.resolve(process.cwd(), rel), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(src).not.toContain("credentialFields");
      expect(src).not.toContain("encryptedValue");
      expect(src).not.toContain("decrypt");
    }
  });

  it("toHandoverPrintSummary excludes internal handoverNotes, client contacts, and secret values", () => {
    const ws: HandoverWorkspaceData = {
      project: {
        publicId: validId,
        projectCode: "PRJ-000001",
        name: "Aura Site",
        projectType: "Website",
        websiteUrl: "https://aura.example.com",
        status: "IN_PROGRESS",
        isArchived: false,
        client: {
          publicId: validId,
          clientCode: "CL-000001",
          displayName: "Aura Wellness",
        },
      },
      handover: {
        publicId: validId,
        status: "COMPLETED",
        hostingProvider: "Vercel",
        hostingNotes: "Production deployment on Mumbai edge",
        domainName: "aura.example.com",
        domainRegistrar: "Cloudflare",
        domainExpiresOn: "2027-01-01",
        dnsNotes: "Proxied A + CNAME",
        trainingStatus: "COMPLETED",
        trainingDate: "2026-12-20",
        trainerName: "Aarav",
        trainingNotes: "Walked through CMS",
        handoverNotes: "PRIVATE INTERNAL NOTE MUST NOT PRINT",
        clientAcceptanceNote: "Approved by client",
        clientAcceptedOn: "2026-12-21",
        completedAt: "2026-12-21T10:00:00.000Z",
        completedBy: { username: "aarav", displayName: "Aarav" },
        reopenedCount: 0,
        createdAt: "2026-12-19T10:00:00.000Z",
        updatedAt: "2026-12-21T10:00:00.000Z",
        items: [
          {
            publicId: validId,
            itemType: "CREDENTIAL_REFERENCE",
            title: "Cloudflare DNS",
            description: null,
            linkUrl: null,
            credentialRef: {
              publicId: validId,
              credentialCode: "CRD-000001",
              name: "Cloudflare",
              platform: "Cloudflare",
              category: "DNS",
              loginUrl: "https://dash.cloudflare.com",
              status: "ACTIVE",
            },
            assignedUser: null,
            dueDate: null,
            isRequired: true,
            isDone: true,
            doneAt: null,
            doneBy: null,
            deliveredToClient: true,
            deliveredOn: null,
            sortOrder: 0,
          },
        ],
        history: [],
      },
      availableCredentials: [],
      assignableUsers: [],
    };

    const summary = toHandoverPrintSummary(ws);
    expect(summary).not.toBeNull();
    const json = JSON.stringify(summary);
    expect(json).not.toContain("PRIVATE INTERNAL NOTE");
    expect(json).toContain("CRD-000001");
    expect(json).toContain("https://dash.cloudflare.com");
  });
});
