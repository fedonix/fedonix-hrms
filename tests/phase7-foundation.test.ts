import { describe, expect, it } from "vitest";
import { resolvePublicSiteUrl } from "@/lib/env";
import {
  buildWaMeUrl,
  buildWhatsappMessage,
  normalizeWhatsappNumber,
  WHATSAPP_URL_BUDGET,
} from "@/lib/whatsapp";
import {
  createShareSchema,
  getPublishBlockers,
  isSafePublicHttpsUrl,
  portfolioDraftSchema,
  slugify,
} from "@/lib/validators/portfolio";
import {
  getHandoverCompletionBlockers,
  handoverDetailsSchema,
  handoverItemSchema,
  looksLikeSecret,
} from "@/lib/validators/handovers";
import {
  buildShareUrl,
  generateShareToken,
  hashShareToken,
  isWellFormedShareToken,
} from "@/server/portfolio/share-token";
import { AUDIT_ACTIONS, buildSafePhase7AuditMetadata, scrubAuditMetadata } from "@/server/audit";
import * as schema from "@/db/schema";

describe("PUBLIC_SITE_URL resolution", () => {
  it("requires a valid https bare origin in production", () => {
    const base = { nodeEnv: "production" as const, appUrl: "http://localhost:3000" };
    expect(() => resolvePublicSiteUrl({ ...base, publicSiteUrl: "" })).toThrow();
    expect(() => resolvePublicSiteUrl({ ...base, publicSiteUrl: "http://fedonix.com" })).toThrow();
    expect(() => resolvePublicSiteUrl({ ...base, publicSiteUrl: "https://u:p@fedonix.com" })).toThrow();
    expect(() => resolvePublicSiteUrl({ ...base, publicSiteUrl: "https://fedonix.com/path" })).toThrow();
    expect(() => resolvePublicSiteUrl({ ...base, publicSiteUrl: "not a url" })).toThrow();
    expect(resolvePublicSiteUrl({ ...base, publicSiteUrl: "https://fedonix.com/" })).toBe("https://fedonix.com");
  });
  it("falls back to APP_URL only outside production", () => {
    expect(resolvePublicSiteUrl({ nodeEnv: "development", publicSiteUrl: "", appUrl: "http://localhost:3000" })).toBe("http://localhost:3000");
  });
});

describe("share tokens", () => {
  it("generates 256-bit url-safe tokens and stable SHA-256 hashes", () => {
    const a = generateShareToken();
    const b = generateShareToken();
    expect(a).not.toBe(b);
    expect(isWellFormedShareToken(a)).toBe(true);
    expect(isWellFormedShareToken("short")).toBe(false);
    expect(isWellFormedShareToken(`${a}x`)).toBe(false);
    const h = hashShareToken(a);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashShareToken(a));
    expect(h).not.toContain(a);
    expect(buildShareUrl("https://fedonix.com/", a)).toBe(`https://fedonix.com/s/${a}`);
  });
});

describe("audit metadata (Phase 7)", () => {
  it("allow-lists keys and never retains tokens, urls, phones or note bodies", () => {
    const meta = buildSafePhase7AuditMetadata({
      sharePublicId: "01ABC",
      itemCount: 2,
      hasRecipient: true,
      rawToken: "secret-token",
      shareUrl: "https://x/s/abc",
      tokenHash: "deadbeef",
      recipientNumber: "+911234567890",
      handoverNotes: "body",
      secureUrl: "https://res.cloudinary.com/x",
    });
    expect(Object.keys(meta).sort()).toEqual(["hasRecipient", "itemCount", "sharePublicId"]);
    const json = JSON.stringify(meta);
    expect(json).not.toMatch(/token|cloudinary|9112/i);
  });
  it("scrubber redacts token/hash keys as a second line of defence", () => {
    const out = scrubAuditMetadata({ shareToken: "a", token_hash: "b" });
    expect(out).toEqual({ shareToken: "[REDACTED]", token_hash: "[REDACTED]" });
  });
  it("registers Phase 7 actions", () => {
    for (const a of ["PORTFOLIO_PROJECT_PUBLISHED", "PORTFOLIO_SHARE_REGENERATED", "HANDOVER_COMPLETED", "HANDOVER_REOPENED"] as const) {
      expect(AUDIT_ACTIONS[a]).toBe(a);
    }
  });
});

describe("portfolio validators", () => {
  it("accepts only public https URLs", () => {
    expect(isSafePublicHttpsUrl("https://example.com/site")).toBe(true);
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://localhost/x", "https://127.0.0.1", "https://192.168.1.4", "https://10.0.0.1", "https://user:pw@example.com", "https://intranet", "data:text/html,x", "https://foo.internal"]) {
      expect(isSafePublicHttpsUrl(bad), bad).toBe(false);
    }
  });
  it("slugifies safely", () => {
    expect(slugify("  Café & Bistro — Website!! ")).toBe("cafe-bistro-website");
  });
  it("normalises draft input and dedupes tags", () => {
    const r = portfolioDraftSchema.parse({
      title: "Salon Site",
      summary: "A modern booking website for a salon.",
      services: ["Web Design", "Web Design", "SEO"],
      technologies: [],
    });
    expect(r.services).toEqual(["Web Design", "SEO"]);
    expect(r.projectUrl).toBeNull();
    expect(portfolioDraftSchema.safeParse({ title: "x", summary: "short" }).success).toBe(false);
  });
  it("blocks publishing without cover, alt text or fresh approval", () => {
    const ok = { status: "DRAFT", title: "T1", summary: "s".repeat(30), coverImageActive: true, coverImageHasAlt: true, projectUrl: null, approvalAttestedNow: true };
    expect(getPublishBlockers(ok)).toEqual([]);
    expect(getPublishBlockers({ ...ok, coverImageActive: false })).toHaveLength(1);
    expect(getPublishBlockers({ ...ok, coverImageHasAlt: false })).toHaveLength(1);
    expect(getPublishBlockers({ ...ok, approvalAttestedNow: false })).toHaveLength(1);
    expect(getPublishBlockers({ ...ok, status: "PUBLISHED" })).toHaveLength(1);
  });
  it("limits share selections", () => {
    const id = (n: number) => String(n).padStart(26, "0");
    expect(createShareSchema.safeParse({ portfolioPublicIds: [] }).success).toBe(false);
    expect(createShareSchema.safeParse({ portfolioPublicIds: [id(1), id(1)] }).success).toBe(false);
    expect(createShareSchema.safeParse({ portfolioPublicIds: Array.from({ length: 9 }, (_, i) => id(i)) }).success).toBe(false);
    expect(createShareSchema.safeParse({ portfolioPublicIds: [id(1), id(2)] }).success).toBe(true);
  });
});

describe("handover validators", () => {
  it("rejects secret-looking text", () => {
    for (const bad of ["password: hunter2", "api_key=abcd1234", "-----BEGIN RSA PRIVATE KEY-----", "sk_live_abcdefghijklmnop", "mysql://root:pw@host/db", "AKIAABCDEFGHIJKLMNOP", "Ab3dEf6hIj9kLm2nOp5qRs8tUv1w"]) {
      expect(looksLikeSecret(bad), bad).toBe(true);
    }
    for (const good of ["Hosted on Hostinger shared plan", "Domain registered at GoDaddy, renews in March", "https://example.com/wp-admin"]) {
      expect(looksLikeSecret(good), good).toBe(false);
    }
  });
  it("enforces credential-reference shape", () => {
    const id = "0".repeat(26);
    expect(handoverItemSchema.safeParse({ itemType: "CREDENTIAL_REFERENCE", title: "cPanel" }).success).toBe(false);
    expect(handoverItemSchema.safeParse({ itemType: "CREDENTIAL_REFERENCE", title: "cPanel", credentialPublicId: id }).success).toBe(true);
    expect(handoverItemSchema.safeParse({ itemType: "CHECKLIST", title: "QA", credentialPublicId: id }).success).toBe(false);
    expect(handoverItemSchema.safeParse({ itemType: "CHECKLIST", title: "QA", linkUrl: "https://x.com" }).success).toBe(false);
  });
  it("rejects secrets in hosting details", () => {
    expect(handoverDetailsSchema.safeParse({ trainingStatus: "PENDING", hostingNotes: "cpanel password: abc123" }).success).toBe(false);
    expect(handoverDetailsSchema.safeParse({ trainingStatus: "PENDING", hostingNotes: "Shared plan, renews yearly" }).success).toBe(true);
  });
  it("gates completion on open required items unless overridden", () => {
    const items = [{ isRequired: true, isDone: false, itemType: "CHECKLIST" }, { isRequired: false, isDone: false, itemType: "CHECKLIST" }];
    expect(getHandoverCompletionBlockers(items, null)).toEqual({ openRequired: 1, blocked: true });
    expect(getHandoverCompletionBlockers(items, "Client waived")).toEqual({ openRequired: 1, blocked: false });
  });
});

describe("WhatsApp builder", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    title: `Project ${i + 1} *bold* _it_`,
    tagline: "x".repeat(200),
    services: ["Design", "SEO", "Dev", "Hosting", "Extra"],
    projectUrl: `https://example${i}.com/a/long/path`,
  }));
  const shareUrl = `https://fedonix.com/s/${"a".repeat(43)}`;
  it("stays within the URL budget and always keeps the share link", () => {
    for (const template of ["SHORT", "DETAILED"] as const) {
      const msg = buildWhatsappMessage({ items, shareUrl, template });
      expect(encodeURIComponent(msg).length).toBeLessThanOrEqual(WHATSAPP_URL_BUDGET);
      expect(msg).toContain(shareUrl);
      expect(msg).not.toContain("*bold*");
    }
  });
  it("includes recipient greeting only when typed, and builds wa.me urls", () => {
    const m = buildWhatsappMessage({ items: items.slice(0, 1), shareUrl, template: "SHORT", recipientName: "Priya" });
    expect(m.startsWith("Hello Priya!")).toBe(true);
    expect(buildWaMeUrl("hi there")).toBe("https://wa.me/?text=hi%20there");
    expect(buildWaMeUrl("hi", "+91 98765-43210")).toBe("https://wa.me/919876543210?text=hi");
    expect(normalizeWhatsappNumber("12")).toBeNull();
  });
});

describe("schema exports", () => {
  it("exposes Phase 7 tables without private columns on portfolio_projects", () => {
    const cols = Object.keys(schema.portfolioProjects);
    for (const forbidden of ["clientId", "contractAmountPaise", "internalNotes", "email", "phone"]) {
      expect(cols).not.toContain(forbidden);
    }
    expect(schema.portfolioShares).toHaveProperty("tokenHash");
    expect(schema.portfolioShares).not.toHaveProperty("token");
  });
});
