import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { isExactPublicRoute, proxy } from "@/proxy";
import { generateMetadata as workMetadata } from "@/app/(public)/work/page";
import { generateShareToken } from "@/server/portfolio/share-token";

describe("Phase 7 Stage 4 — Public route allowlist, isolation & metadata safety", () => {
  it("enforces exact public-route allowlist in proxy.ts and keeps dashboard protected", () => {
    const validToken = generateShareToken();
    expect(isExactPublicRoute("/work")).toBe(true);
    expect(isExactPublicRoute("/work/aura-wellness")).toBe(true);
    expect(isExactPublicRoute(`/s/${validToken}`)).toBe(true);

    // Broad prefixes and nested paths must NOT be public
    for (const protectedPath of [
      "/",
      "/portfolio",
      "/portfolio/new",
      "/handovers",
      "/projects",
      "/clients",
      "/credentials",
      "/finance",
      "/work/",
      "/work/UPPERCASE",
      "/work/a/b",
      "/s/",
      "/s/short-token",
      `/s/${validToken}/extra`,
    ]) {
      expect(isExactPublicRoute(protectedPath), protectedPath).toBe(false);
    }

    // Proxy redirects unauthenticated dashboard requests to /login
    const dashRes = proxy(new NextRequest("http://localhost:3000/portfolio"));
    expect(dashRes.status).toBe(307);
    expect(dashRes.headers.get("location")).toBe("http://localhost:3000/login");

    // Proxy allows /work without cookie
    const workRes = proxy(new NextRequest("http://localhost:3000/work"));
    expect(workRes.status).toBe(200);

    // Proxy sets no-referrer and X-Robots-Tag on /s/[token]
    const shareRes = proxy(
      new NextRequest(`http://localhost:3000/s/${validToken}`),
    );
    expect(shareRes.status).toBe(200);
    expect(shareRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(shareRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("portfolio-public.ts never imports private tables, auth, or finance modules", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/server/queries/portfolio-public.ts"),
      "utf8",
    );
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    for (const forbidden of [
      "clients",
      "projects",
      "credentials",
      "credentialFields",
      "projectHandovers",
      "handoverItems",
      "projectPayments",
      "projectExpenses",
      "companyLedgerEntries",
      "auditLogs",
      "users",
      "sessions",
      "requireMemberAccess",
      "getCurrentUser",
      "financialAttachments",
      "cloudinaryPublicId",
      "internalNotes",
    ]) {
      expect(codeOnly, `Forbidden reference: ${forbidden}`).not.toContain(
        forbidden,
      );
    }
  });

  it("builds /work metadata with PUBLIC_SITE_URL canonical (never request headers)", () => {
    const prev = process.env.PUBLIC_SITE_URL;
    process.env.PUBLIC_SITE_URL = "https://portfolio.fedonix.example";
    try {
      const meta = workMetadata();
      expect(meta.alternates?.canonical).toBe(
        "https://portfolio.fedonix.example/work",
      );
      expect(meta.robots).toEqual({ index: true, follow: true });
    } finally {
      if (prev === undefined) delete process.env.PUBLIC_SITE_URL;
      else process.env.PUBLIC_SITE_URL = prev;
    }
  });
});
