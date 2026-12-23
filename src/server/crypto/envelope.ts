import crypto from "node:crypto";
import type { CredentialFieldScope, CredentialFieldType } from "@/db/schema";
import {
  getKekForVersion,
  VaultCryptoError,
  type VaultKeyring,
} from "@/server/crypto/keyring";

if (typeof window !== "undefined") {
  throw new Error(
    "src/server/crypto/envelope.ts must never be imported on the client.",
  );
}

export const ENVELOPE_VERSION_V1 = 1;
const CIPHER_ALGORITHM = "aes-256-gcm";
const DEK_BYTE_LENGTH = 32; // 256-bit DEK
const IV_BYTE_LENGTH = 12; // 96-bit GCM nonce
const AUTH_TAG_BYTE_LENGTH = 16; // 128-bit GCM auth tag

export interface WrappedDekEnvelope {
  envelopeVersion: number;
  kekKeyVersion: number;
  dekVersion: number;
  encryptedDek: string;
  dekIv: string;
  dekAuthTag: string;
}

export interface EncryptedFieldEnvelope {
  encryptedValue: string;
  iv: string;
  authTag: string;
}

export interface DekAadContext {
  credentialPublicId: string;
  kekKeyVersion: number;
  dekVersion: number;
  envelopeVersion: number;
}

export interface FieldAadContext {
  credentialPublicId: string;
  fieldPublicId: string;
  fieldScope: CredentialFieldScope;
  fieldType: CredentialFieldType;
  envelopeVersion: number;
}

export function generateDataEncryptionKey(): Buffer {
  return crypto.randomBytes(DEK_BYTE_LENGTH);
}

export function generateGcmIv(): Buffer {
  return crypto.randomBytes(IV_BYTE_LENGTH);
}

export function buildDekAad(ctx: DekAadContext): Buffer {
  return Buffer.from(
    `fedonix:vault:dek:v${ctx.envelopeVersion}:${ctx.credentialPublicId}:kek_v${ctx.kekKeyVersion}:dek_v${ctx.dekVersion}`,
    "utf8",
  );
}

export function buildFieldAad(ctx: FieldAadContext): Buffer {
  return Buffer.from(
    `fedonix:vault:field:v${ctx.envelopeVersion}:${ctx.credentialPublicId}:${ctx.fieldPublicId}:${ctx.fieldScope}:${ctx.fieldType}`,
    "utf8",
  );
}

function assertSupportedEnvelopeVersion(version: number): void {
  if (version !== ENVELOPE_VERSION_V1) {
    throw new VaultCryptoError(
      "VAULT_ENVELOPE_UNSUPPORTED",
      `Unsupported credential encryption envelope version: ${version}.`,
      500,
    );
  }
}

/**
 * Wraps a 256-bit per-credential DEK under the active 256-bit KEK using AES-256-GCM.
 */
export function wrapDek(params: {
  dek: Buffer;
  keyring: VaultKeyring;
  credentialPublicId: string;
  dekVersion: number;
  kekKeyVersion?: number;
  envelopeVersion?: number;
}): WrappedDekEnvelope {
  const envelopeVersion = params.envelopeVersion ?? ENVELOPE_VERSION_V1;
  assertSupportedEnvelopeVersion(envelopeVersion);

  if (params.dek.length !== DEK_BYTE_LENGTH) {
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      "Data encryption key must be exactly 32 bytes.",
      500,
    );
  }

  const kekKeyVersion = params.kekKeyVersion ?? params.keyring.activeVersion;
  const kek = getKekForVersion(params.keyring, kekKeyVersion);
  const iv = generateGcmIv();
  const aad = buildDekAad({
    credentialPublicId: params.credentialPublicId,
    kekKeyVersion,
    dekVersion: params.dekVersion,
    envelopeVersion,
  });

  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, kek, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH,
  });
  cipher.setAAD(aad);

  const encryptedDek = Buffer.concat([cipher.update(params.dek), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    envelopeVersion,
    kekKeyVersion,
    dekVersion: params.dekVersion,
    encryptedDek: encryptedDek.toString("base64"),
    dekIv: iv.toString("base64"),
    dekAuthTag: authTag.toString("base64"),
  };
}

/**
 * Unwraps a per-credential DEK using the KEK version recorded on the credential row.
 * Fails closed on any ciphertext, IV, authTag, key, or AAD mismatch.
 */
export function unwrapDek(params: {
  encryptedDek: string;
  dekIv: string;
  dekAuthTag: string;
  keyring: VaultKeyring;
  credentialPublicId: string;
  kekKeyVersion: number;
  dekVersion: number;
  envelopeVersion: number;
}): Buffer {
  assertSupportedEnvelopeVersion(params.envelopeVersion);

  const kek = getKekForVersion(params.keyring, params.kekKeyVersion);
  const iv = Buffer.from(params.dekIv, "base64");
  const authTag = Buffer.from(params.dekAuthTag, "base64");
  const ciphertext = Buffer.from(params.encryptedDek, "base64");

  if (
    iv.length !== IV_BYTE_LENGTH ||
    authTag.length !== AUTH_TAG_BYTE_LENGTH ||
    ciphertext.length !== DEK_BYTE_LENGTH
  ) {
    throw new VaultCryptoError(
      "VAULT_DECRYPT_FAILED",
      "Credential key envelope integrity verification failed.",
      500,
    );
  }

  const aad = buildDekAad({
    credentialPublicId: params.credentialPublicId,
    kekKeyVersion: params.kekKeyVersion,
    dekVersion: params.dekVersion,
    envelopeVersion: params.envelopeVersion,
  });

  try {
    const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, kek, iv, {
      authTagLength: AUTH_TAG_BYTE_LENGTH,
    });
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const dek = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (dek.length !== DEK_BYTE_LENGTH) {
      dek.fill(0);
      throw new Error("Invalid DEK length");
    }
    return dek;
  } catch (error) {
    if (error instanceof VaultCryptoError) throw error;
    throw new VaultCryptoError(
      "VAULT_DECRYPT_FAILED",
      "Credential key envelope could not be decrypted or authenticated.",
      500,
    );
  }
}

/**
 * Executes a callback with a temporarily unwrapped DEK and guarantees memory zeroization.
 */
export async function withUnwrappedDek<T>(
  params: Parameters<typeof unwrapDek>[0],
  fn: (dek: Buffer) => T | Promise<T>,
): Promise<T> {
  const dek = unwrapDek(params);
  try {
    return await fn(dek);
  } finally {
    dek.fill(0);
  }
}

/**
 * Encrypts a single sensitive credential field value under the credential's DEK
 * with a unique 96-bit IV and strict field-identity AAD.
 */
export function encryptFieldValue(params: {
  plaintext: string;
  dek: Buffer;
  credentialPublicId: string;
  fieldPublicId: string;
  fieldScope: CredentialFieldScope;
  fieldType: CredentialFieldType;
  envelopeVersion?: number;
}): EncryptedFieldEnvelope {
  const envelopeVersion = params.envelopeVersion ?? ENVELOPE_VERSION_V1;
  assertSupportedEnvelopeVersion(envelopeVersion);

  if (params.dek.length !== DEK_BYTE_LENGTH) {
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      "Data encryption key must be exactly 32 bytes.",
      500,
    );
  }

  const iv = generateGcmIv();
  const aad = buildFieldAad({
    credentialPublicId: params.credentialPublicId,
    fieldPublicId: params.fieldPublicId,
    fieldScope: params.fieldScope,
    fieldType: params.fieldType,
    envelopeVersion,
  });

  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, params.dek, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH,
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
  };
}

/**
 * Decrypts a single encrypted credential field value using the unwrapped DEK.
 * Fails closed on any tampering, wrong DEK, or swapped field/credential AAD.
 */
export function decryptFieldValue(params: {
  encryptedValue: string;
  iv: string;
  authTag: string;
  dek: Buffer;
  credentialPublicId: string;
  fieldPublicId: string;
  fieldScope: CredentialFieldScope;
  fieldType: CredentialFieldType;
  envelopeVersion: number;
}): string {
  assertSupportedEnvelopeVersion(params.envelopeVersion);

  if (params.dek.length !== DEK_BYTE_LENGTH) {
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      "Data encryption key must be exactly 32 bytes.",
      500,
    );
  }

  const iv = Buffer.from(params.iv, "base64");
  const authTag = Buffer.from(params.authTag, "base64");
  const ciphertext = Buffer.from(params.encryptedValue, "base64");

  if (iv.length !== IV_BYTE_LENGTH || authTag.length !== AUTH_TAG_BYTE_LENGTH) {
    throw new VaultCryptoError(
      "VAULT_DECRYPT_FAILED",
      "Credential field envelope integrity verification failed.",
      500,
    );
  }

  const aad = buildFieldAad({
    credentialPublicId: params.credentialPublicId,
    fieldPublicId: params.fieldPublicId,
    fieldScope: params.fieldScope,
    fieldType: params.fieldType,
    envelopeVersion: params.envelopeVersion,
  });

  try {
    const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, params.dek, iv, {
      authTagLength: AUTH_TAG_BYTE_LENGTH,
    });
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const plaintextBuf = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    const text = plaintextBuf.toString("utf8");
    plaintextBuf.fill(0);
    return text;
  } catch (error) {
    if (error instanceof VaultCryptoError) throw error;
    throw new VaultCryptoError(
      "VAULT_DECRYPT_FAILED",
      "Credential field could not be decrypted or authenticated.",
      500,
    );
  }
}

/**
 * Re-wraps an existing DEK under a target KEK version (default: keyring.activeVersion)
 * without decrypting any individual credential field values.
 */
export function rewrapDekEnvelope(params: {
  encryptedDek: string;
  dekIv: string;
  dekAuthTag: string;
  keyring: VaultKeyring;
  credentialPublicId: string;
  currentKekKeyVersion: number;
  dekVersion: number;
  envelopeVersion: number;
  targetKekKeyVersion?: number;
}): WrappedDekEnvelope {
  const targetVersion =
    params.targetKekKeyVersion ?? params.keyring.activeVersion;

  const dek = unwrapDek({
    encryptedDek: params.encryptedDek,
    dekIv: params.dekIv,
    dekAuthTag: params.dekAuthTag,
    keyring: params.keyring,
    credentialPublicId: params.credentialPublicId,
    kekKeyVersion: params.currentKekKeyVersion,
    dekVersion: params.dekVersion,
    envelopeVersion: params.envelopeVersion,
  });

  try {
    return wrapDek({
      dek,
      keyring: params.keyring,
      credentialPublicId: params.credentialPublicId,
      dekVersion: params.dekVersion,
      kekKeyVersion: targetVersion,
      envelopeVersion: params.envelopeVersion,
    });
  } finally {
    dek.fill(0);
  }
}
