import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error(
    "src/server/crypto/keyring.ts must never be imported on the client.",
  );
}

export type VaultCryptoErrorCode =
  | "VAULT_UNCONFIGURED"
  | "VAULT_INVALID_KEY"
  | "VAULT_KEY_VERSION_UNAVAILABLE"
  | "VAULT_ENVELOPE_UNSUPPORTED"
  | "VAULT_DECRYPT_FAILED";

export class VaultCryptoError extends Error {
  readonly code: VaultCryptoErrorCode;
  readonly httpStatus: 500 | 503;

  constructor(
    code: VaultCryptoErrorCode,
    message: string,
    httpStatus: 500 | 503 = 500,
  ) {
    super(message);
    this.name = "VaultCryptoError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface VaultKeyring {
  readonly activeVersion: number;
  readonly keys: ReadonlyMap<number, Buffer>;
  readonly availableVersions: readonly number[];
}

const KEY_ENV_PREFIX = "CREDENTIAL_MASTER_KEY_V";
const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Strictly validates a base64-encoded 256-bit (32-byte) master KEK.
 * Rejects placeholders, non-canonical base64, or wrong byte lengths.
 */
export function parseMasterKeyBase64(raw: string, label: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !BASE64_REGEX.test(trimmed)) {
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      `${label} must be a valid base64-encoded 32-byte (256-bit) key.`,
      503,
    );
  }

  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== trimmed) {
    decoded.fill(0);
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      `${label} must decode cleanly to exactly 32 bytes (256 bits).`,
      503,
    );
  }

  return decoded;
}

const activeVersionSchema = z
  .string()
  .optional()
  .transform((val) => (val && val.trim().length > 0 ? val.trim() : "1"))
  .refine((val) => POSITIVE_INT_REGEX.test(val), {
    message: "CREDENTIAL_ACTIVE_KEY_VERSION must be a positive integer.",
  })
  .transform((val) => Number.parseInt(val, 10))
  .refine((num) => Number.isSafeInteger(num) && num >= 1 && num <= 65535, {
    message: "CREDENTIAL_ACTIVE_KEY_VERSION must be between 1 and 65535.",
  });

/**
 * Loads all configured CREDENTIAL_MASTER_KEY_V{n} keys from server env.
 * Fails closed with ZERO insecure fallback if unconfigured or malformed.
 */
export function loadVaultKeyring(
  envSource: Record<string, string | undefined> = process.env,
): VaultKeyring {
  const parsedActive = activeVersionSchema.safeParse(
    envSource.CREDENTIAL_ACTIVE_KEY_VERSION,
  );
  if (!parsedActive.success) {
    throw new VaultCryptoError(
      "VAULT_INVALID_KEY",
      parsedActive.error.issues[0]?.message ??
        "Invalid CREDENTIAL_ACTIVE_KEY_VERSION.",
      503,
    );
  }

  const activeVersion = parsedActive.data;
  const keys = new Map<number, Buffer>();

  for (const [envKey, envVal] of Object.entries(envSource)) {
    if (!envKey.startsWith(KEY_ENV_PREFIX)) continue;
    const suffix = envKey.slice(KEY_ENV_PREFIX.length);
    if (!POSITIVE_INT_REGEX.test(suffix)) continue;
    if (!envVal || envVal.trim().length === 0) continue;

    const version = Number.parseInt(suffix, 10);
    if (!Number.isSafeInteger(version) || version < 1 || version > 65535) {
      continue;
    }

    keys.set(version, parseMasterKeyBase64(envVal, envKey));
  }

  if (keys.size === 0 || !keys.has(activeVersion)) {
    // Zeroize any partially parsed buffers before failing closed
    for (const buf of keys.values()) buf.fill(0);
    throw new VaultCryptoError(
      "VAULT_UNCONFIGURED",
      `Credential Vault encryption is not configured. Set CREDENTIAL_MASTER_KEY_V${activeVersion} (base64 32-byte key) in server environment variables.`,
      503,
    );
  }

  const availableVersions = Array.from(keys.keys()).sort((a, b) => a - b);

  return {
    activeVersion,
    keys,
    availableVersions,
  };
}

export function getKekForVersion(
  keyring: VaultKeyring,
  version: number,
): Buffer {
  const kek = keyring.keys.get(version);
  if (!kek) {
    throw new VaultCryptoError(
      "VAULT_KEY_VERSION_UNAVAILABLE",
      `Required encryption key version V${version} is not available in the server environment.`,
      503,
    );
  }
  return kek;
}

export function zeroizeKeyring(keyring: VaultKeyring): void {
  for (const buf of keyring.keys.values()) {
    buf.fill(0);
  }
}

/**
 * Non-throwing readiness check for UI status cards and diagnostics.
 * Never reveals key material or raw env values.
 */
export function getVaultEncryptionStatus(
  envSource: Record<string, string | undefined> = process.env,
): {
  configured: boolean;
  activeKeyVersion: number | null;
  availableKeyVersions: number[];
} {
  try {
    const ring = loadVaultKeyring(envSource);
    const result = {
      configured: true,
      activeKeyVersion: ring.activeVersion,
      availableKeyVersions: [...ring.availableVersions],
    };
    zeroizeKeyring(ring);
    return result;
  } catch {
    return {
      configured: false,
      activeKeyVersion: null,
      availableKeyVersions: [],
    };
  }
}
