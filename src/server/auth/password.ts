import { hash, verify } from "@node-rs/argon2";

/**
 * OWASP-recommended Argon2id configuration for interactive web logins.
 * Algorithm: 2 (Argon2id), Memory: 19 MiB (19456 KiB), Iterations: 2, Parallelism: 1, Output: 32 bytes.
 */
const ARGON2ID_OPTIONS = {
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

let cachedDummyHash: string | null = null;

export async function hashPassword(plainPassword: string): Promise<string> {
  if (!plainPassword || plainPassword.length === 0) {
    throw new Error("Password cannot be empty.");
  }
  return hash(plainPassword, ARGON2ID_OPTIONS);
}

export async function verifyPassword(
  storedHash: string,
  candidatePassword: string,
): Promise<boolean> {
  if (!storedHash || !candidatePassword) {
    return false;
  }
  try {
    return await verify(storedHash, candidatePassword, ARGON2ID_OPTIONS);
  } catch {
    return false;
  }
}

/**
 * Executes an Argon2id verification against a dummy hash when a username
 * does not exist or is deactivated, minimizing timing differences that could
 * otherwise allow username enumeration.
 */
export async function verifyDummyPassword(
  candidatePassword: string,
): Promise<void> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hash(
      "fedonix-timing-equalization-placeholder",
      ARGON2ID_OPTIONS,
    );
  }
  await verifyPassword(cachedDummyHash, candidatePassword);
}
