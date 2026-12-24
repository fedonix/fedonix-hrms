import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildHandoverNoteText,
  buildWhatsappShareUrl,
} from "@/lib/handover-note";
import { createSimplifiedCredentialSchema } from "@/lib/validators/simplified-credentials";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
  SimplifiedCryptoError,
} from "@/server/crypto/simplified-aes";

const TEST_KEY = crypto.randomBytes(32).toString("base64");

describe("Stage 4 — AES-256-GCM Credential Encryption", () => {
  it("encrypts and decrypts secrets accurately", () => {
    const enc = encryptCredentialSecret({
      plaintext: "SuperSecretToken!@#",
      credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      keyOverride: TEST_KEY,
    });

    expect(enc.encryptedValue).not.toContain("SuperSecretToken");

    const plain = decryptCredentialSecret({
      ...enc,
      credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      keyOverride: TEST_KEY,
    });

    expect(plain).toBe("SuperSecretToken!@#");
  });

  it("generates a unique random nonce for every encryption", () => {
    const e1 = encryptCredentialSecret({
      plaintext: "SamePassword123",
      credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      keyOverride: TEST_KEY,
    });
    const e2 = encryptCredentialSecret({
      plaintext: "SamePassword123",
      credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      keyOverride: TEST_KEY,
    });

    expect(e1.iv).not.toBe(e2.iv);
    expect(e1.encryptedValue).not.toBe(e2.encryptedValue);
  });

  it("fails closed on tampered authTag or mismatched AAD", () => {
    const enc = encryptCredentialSecret({
      plaintext: "ApiKey-999",
      credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
      keyOverride: TEST_KEY,
    });

    const badTag = Buffer.from(enc.authTag, "base64");
    badTag[0] = badTag[0]! ^ 0xff;

    expect(() =>
      decryptCredentialSecret({
        ...enc,
        authTag: badTag.toString("base64"),
        credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
        keyOverride: TEST_KEY,
      }),
    ).toThrowError(SimplifiedCryptoError);

    expect(() =>
      decryptCredentialSecret({
        ...enc,
        fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23Z",
        credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        keyOverride: TEST_KEY,
      }),
    ).toThrowError(SimplifiedCryptoError);
  });

  it("rejects missing or invalid encryption keys", () => {
    expect(() =>
      encryptCredentialSecret({
        plaintext: "secret",
        credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
        keyOverride: "",
      }),
    ).toThrowError(SimplifiedCryptoError);

    expect(() =>
      encryptCredentialSecret({
        plaintext: "secret",
        credentialPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
        fieldPublicId: "01MAESP3PPZNZFCXT2RM3NB23C",
        keyOverride: "too-short",
      }),
    ).toThrowError(SimplifiedCryptoError);
  });
});

describe("Stage 4 — Validators & Handover Note Generator", () => {
  it("validates arbitrary dynamic credential fields", () => {
    const res = createSimplifiedCredentialSchema.safeParse({
      projectPublicId: "01MAESP3PPZNZFCXT2RM3NB23B",
      name: "Hostinger",
      loginUrl: "https://hpanel.hostinger.com",
      fields: [
        { fieldName: "Username", fieldValue: "fedonix", isSensitive: false },
        { fieldName: "PIN", fieldValue: "4921", isSensitive: true },
      ],
    });
    expect(res.success).toBe(true);
  });

  it("excludes sensitive fields by default and includes them only after confirmation", () => {
    const baseInput = {
      projectName: "Fedonix Portal",
      description: "Internal portal",
      websiteUrl: "https://example.com",
      customFields: [{ fieldName: "Hosting", fieldValue: "Vercel" }],
      credentials: [
        {
          name: "GitHub",
          loginUrl: "https://github.com/login",
          fields: [
            { fieldName: "Username", value: "fedonix-dev", isSensitive: false },
            { fieldName: "PAT", value: "ghp_secret_123", isSensitive: true },
          ],
        },
      ],
    };

    const safeNote = buildHandoverNoteText({
      ...baseInput,
      includeSensitiveConfirmed: false,
    });
    expect(safeNote).toContain("Username: fedonix-dev");
    expect(safeNote).not.toContain("ghp_secret_123");

    const confirmedNote = buildHandoverNoteText({
      ...baseInput,
      includeSensitiveConfirmed: true,
    });
    expect(confirmedNote).toContain("PAT: ghp_secret_123");
  });

  it("encodes WhatsApp wa.me URL properly without phone number", () => {
    const url = buildWhatsappShareUrl("Hello & Welcome\nLine 2");
    expect(url).toBe(
      "https://wa.me/?text=Hello%20%26%20Welcome%0ALine%202",
    );
  });
});
