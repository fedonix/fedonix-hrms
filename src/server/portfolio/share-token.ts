import crypto from "node:crypto";

/**
 * Share-token helpers. The raw token is a capability secret: it is returned to
 * the operator exactly once (creation / regeneration) and only its SHA-256
 * hash is persisted. Never log or audit the raw token or its hash.
 */
export const SHARE_TOKEN_BYTES = 32;
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateShareToken(): string {
  return crypto.randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
}

export function isWellFormedShareToken(token: unknown): token is string {
  return typeof token === "string" && SHARE_TOKEN_PATTERN.test(token);
}

export function hashShareToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function buildShareUrl(publicSiteOrigin: string, token: string): string {
  return `${publicSiteOrigin.replace(/\/+$/, "")}/s/${token}`;
}
