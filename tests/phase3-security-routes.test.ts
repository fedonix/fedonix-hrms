import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildSafeCredentialAuditMetadata,
  scrubAuditMetadata,
} from "@/server/audit";
import { AuthError } from "@/server/auth/guards";
import type { AuthenticatedUser } from "@/server/auth/session";
import { handleCredentialSecretPost } from "@/server/http/credential-secret-route";
import {
  MASKED_SECRET_DISPLAY,
  toMaskedCredentialFieldDto,
} from "@/server/queries/credentials";
import { REVEAL_AUTO_HIDE_SECONDS } from "@/server/services/credentials";

const CRED_ID = "01JCREDENTIAL0000000000001";
const FIELD_ID = "01JFIELD000000000000000001";

const activeMember: AuthenticatedUser = {
  id: 2,
  publicId: "01MEMBERUSER00000000000002",
  username: "member1",
  displayName: "Member 1",
  role: "MEMBER",
  isActive: true,
  lastLoginAt: new Date(),
  sessionId: 10,
  sessionPublicId: "01SESS00000000000000000010",
  sessionExpiresAt: new Date(Date.now() + 3600_000),
};

describe("Phase 3 Secret Route Security, Masking, Audit Scrubbing & Client Hygiene", () => {
  it("enforces CSRF origin protection and returns strict no-store headers on rejection", async () => {
    const req = new Request("https://app.fedonix.in/api/credentials/x/fields/y/reveal", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example.com",
      },
      body: "{}",
    });

    const accessSpy = vi.fn();
    const res = await handleCredentialSecretPost(
      req,
      { publicId: CRED_ID, fieldPublicId: FIELD_ID },
      "REVEAL",
      {
        verifyOrigin: () => false,
        accessSecret: accessSpy,
      },
    );

    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
    expect(res.headers.get("expires")).toBe("0");
    expect(accessSpy).not.toHaveBeenCalled();
  });

  it("rejects non-JSON content types with 415 and unauthenticated callers with 401 before DB lookup", async () => {
    const nonJsonReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "",
    });
    const res415 = await handleCredentialSecretPost(
      nonJsonReq,
      { publicId: CRED_ID, fieldPublicId: FIELD_ID },
      "COPY",
      { verifyOrigin: () => true },
    );
    expect(res415.status).toBe(415);

    const jsonReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const accessSpy = vi.fn();
    const res401 = await handleCredentialSecretPost(
      jsonReq,
      { publicId: CRED_ID, fieldPublicId: FIELD_ID },
      "REVEAL",
      {
        verifyOrigin: () => true,
        requireUser: async () => {
          throw new AuthError("UNAUTHORIZED", "Authentication required.");
        },
        accessSecret: accessSpy,
      },
    );
    expect(res401.status).toBe(401);
    expect(res401.headers.get("cache-control")).toContain("no-store");
    // Confirms credential existence is NEVER probed for unauthorized callers
    expect(accessSpy).not.toHaveBeenCalled();
  });

  it("returns decrypted value ONLY on explicit authorized POST with Cache-Control: no-store", async () => {
    const req = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

    const res = await handleCredentialSecretPost(
      req,
      { publicId: CRED_ID, fieldPublicId: FIELD_ID },
      "REVEAL",
      {
        verifyOrigin: () => true,
        requireUser: async () => activeMember,
        accessSecret: async () => ({
          ok: true,
          httpStatus: 200,
          data: {
            fieldPublicId: FIELD_ID,
            credentialPublicId: CRED_ID,
            label: "Password",
            credentialStatus: "ACTIVE",
            value: "ephemeral-secret-value",
            autoHideSeconds: 30,
          },
        }),
      },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "no-store, no-cache, must-revalidate, private",
    );
    const body = (await res.json()) as { ok: boolean; data: { autoHideSeconds: number } };
    expect(body.ok).toBe(true);
    expect(body.data.autoHideSeconds).toBe(30);
  });

  it("masks encrypted fields strictly and never leaks plaintext or ciphertext in DTOs", () => {
    const masked = toMaskedCredentialFieldDto({
      publicId: FIELD_ID,
      fieldScope: "STANDARD_PASSWORD",
      fieldKey: "password",
      label: "Password",
      fieldType: "SECRET",
      isEncrypted: true,
      includeInHandover: false,
      sortOrder: 0,
      plainValue: "SHOULD_NEVER_APPEAR",
      updatedAt: new Date(),
    });

    expect(masked.isEncrypted).toBe(true);
    expect(masked.plainValue).toBeNull();
    expect(masked.maskedDisplay).toBe(MASKED_SECRET_DISPLAY);
    expect(JSON.stringify(masked)).not.toContain("SHOULD_NEVER_APPEAR");
  });

  it("enforces strict credential audit allowlist and expanded recursive scrubber", () => {
    const safe = buildSafeCredentialAuditMetadata({
      credentialCode: "CRD-0001",
      fieldLabel: "API Secret",
      credentialStatus: "ARCHIVED",
      // Attempted secret keys must be dropped by allowlist
      password: "Password123!",
      apiKey: "live_key_abc",
      recoveryEmail: "secret@recovery.test",
      decryptedValue: "plaintext",
      notes: "private note",
    });

    expect(safe.credentialCode).toBe("CRD-0001");
    expect(safe.fieldLabel).toBe("API Secret");
    expect(safe.credentialStatus).toBe("ARCHIVED");
    expect("password" in safe).toBe(false);
    expect("apiKey" in safe).toBe(false);
    expect("recoveryEmail" in safe).toBe(false);
    expect("decryptedValue" in safe).toBe(false);
    expect("notes" in safe).toBe(false);

    const scrubbed = scrubAuditMetadata({
      hasNotes: true,
      notesLength: 42,
      notes: "raw secret note text",
      recoveryEmail: "rec@example.com",
      recoveryPhone: "+919876543210",
      recoveryCode: "ABCD-1234",
      dek: "raw-dek",
      kek: "raw-kek",
      fieldValue: "top-secret",
    });
    expect(scrubbed?.hasNotes).toBe(true);
    expect(scrubbed?.notesLength).toBe(42);
    expect(scrubbed?.notes).toBe("[REDACTED]");
    expect(scrubbed?.recoveryEmail).toBe("[REDACTED]");
    expect(scrubbed?.recoveryPhone).toBe("[REDACTED]");
    expect(scrubbed?.recoveryCode).toBe("[REDACTED]");
    expect(scrubbed?.dek).toBe("[REDACTED]");
    expect(scrubbed?.kek).toBe("[REDACTED]");
    expect(scrubbed?.fieldValue).toBe("[REDACTED]");
  });

  it("verifies SecretFieldRow uses zero browser persistence and enforces 30-second auto-hide", () => {
    expect(REVEAL_AUTO_HIDE_SECONDS).toBe(30);

    const secretRowSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/credentials/SecretFieldRow.tsx",
      ),
      "utf8",
    );

    expect(secretRowSrc).not.toMatch(/\blocalStorage\b/);
    expect(secretRowSrc).not.toMatch(/\bsessionStorage\b/);
    expect(secretRowSrc).not.toMatch(/\bindexedDB\b/i);
    expect(secretRowSrc).not.toMatch(/\bdocument\.cookie\b/);
    expect(secretRowSrc).toContain("visibilitychange");
    expect(secretRowSrc).toContain('cache: "no-store"');
    expect(secretRowSrc).toContain("autoHideSeconds ?? 30");
  });
});
