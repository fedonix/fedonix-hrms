import crypto from "node:crypto";

if (typeof window !== "undefined") {
  throw new Error(
    "src/server/crypto/simplified-aes.ts must never be imported on the client.",
  );
}

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

export class SimplifiedCryptoError extends Error {
  readonly code:
    | "ENCRYPTION_KEY_MISSING"
    | "ENCRYPTION_KEY_INVALID"
    | "DECRYPT_FAILED";

  constructor(
    code:
      | "ENCRYPTION_KEY_MISSING"
      | "ENCRYPTION_KEY_INVALID"
      | "DECRYPT_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "SimplifiedCryptoError";
    this.code = code;
  }
}

export function loadEncryptionKey(rawOverride?: string): Buffer {
  const raw = (rawOverride ?? process.env.CREDENTIAL_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    throw new SimplifiedCryptoError(
      "ENCRYPTION_KEY_MISSING",
      "CREDENTIAL_ENCRYPTION_KEY is not configured.",
    );
  }

  let keyBuf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    keyBuf = Buffer.from(raw, "hex");
  } else {
    keyBuf = Buffer.from(raw, "base64");
  }

  if (keyBuf.length !== KEY_BYTES) {
    throw new SimplifiedCryptoError(
      "ENCRYPTION_KEY_INVALID",
      "CREDENTIAL_ENCRYPTION_KEY must decode to exactly 32 bytes (256 bits).",
    );
  }

  return keyBuf;
}

export function buildCredentialFieldAad(
  credentialPublicId: string,
  fieldPublicId: string,
): Buffer {
  return Buffer.from(
    `fedonix:simplified:v1:${credentialPublicId}:${fieldPublicId}`,
    "utf8",
  );
}

export interface EncryptedSecretPayload {
  encryptedValue: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export function encryptCredentialSecret(params: {
  plaintext: string;
  credentialPublicId: string;
  fieldPublicId: string;
  keyOverride?: string;
}): EncryptedSecretPayload {
  const key = loadEncryptionKey(params.keyOverride);
  const iv = crypto.randomBytes(IV_BYTES);
  const aad = buildCredentialFieldAad(
    params.credentialPublicId,
    params.fieldPublicId,
  );

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  cipher.setAAD(aad);

  const encrypted = Buffer.concat([
    cipher.update(params.plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedValue: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: 1,
  };
}

export function decryptCredentialSecret(params: {
  encryptedValue: string;
  iv: string;
  authTag: string;
  credentialPublicId: string;
  fieldPublicId: string;
  keyOverride?: string;
}): string {
  const key = loadEncryptionKey(params.keyOverride);
  const iv = Buffer.from(params.iv, "base64");
  const authTag = Buffer.from(params.authTag, "base64");
  const ciphertext = Buffer.from(params.encryptedValue, "base64");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new SimplifiedCryptoError(
      "DECRYPT_FAILED",
      "Unable to decrypt credential field.",
    );
  }

  const aad = buildCredentialFieldAad(
    params.credentialPublicId,
    params.fieldPublicId,
  );

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new SimplifiedCryptoError(
      "DECRYPT_FAILED",
      "Unable to decrypt credential field.",
    );
  }
}
