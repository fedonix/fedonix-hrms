import { headers } from "next/headers";
import { getServerEnv } from "@/lib/env";

export interface RequestContext {
  ipAddress: string;
  userAgent: string;
}

function extractIpFromHeaders(headerGetter: (name: string) => string | null): string {
  const forwarded = headerGetter("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 45);
  }
  const realIp = headerGetter("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 45);
  return "unknown";
}

export function getRequestContextFromRequest(request: Request): RequestContext {
  return {
    ipAddress: extractIpFromHeaders((name) => request.headers.get(name)),
    userAgent: (request.headers.get("user-agent") ?? "unknown").slice(0, 255),
  };
}

export async function getRequestContextFromHeaders(): Promise<RequestContext> {
  const h = await headers();
  return {
    ipAddress: extractIpFromHeaders((name) => h.get(name)),
    userAgent: (h.get("user-agent") ?? "unknown").slice(0, 255),
  };
}

/**
 * CSRF origin verification for state-changing Route Handlers (POST/PUT/PATCH/DELETE).
 * Verifies Origin (or Referer fallback) matches the Host header or configured APP_URL.
 */
export function verifyCsrfOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");

  const allowedHosts = new Set<string>();
  if (host) {
    allowedHosts.add(host.toLowerCase());
  }
  try {
    const appUrl = new URL(getServerEnv().APP_URL);
    allowedHosts.add(appUrl.host.toLowerCase());
  } catch {
    // Ignore invalid APP_URL fallback
  }

  const sourceUrl = origin ?? referer;
  if (!sourceUrl) {
    // Block browser cross-site requests lacking Origin/Referer in production;
    // allow non-browser test clients only when not in production.
    return process.env.NODE_ENV !== "production";
  }

  try {
    const parsed = new URL(sourceUrl);
    return allowedHosts.has(parsed.host.toLowerCase());
  } catch {
    return false;
  }
}
