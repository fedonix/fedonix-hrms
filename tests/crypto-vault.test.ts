import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptFieldValue,
  encryptFieldValue,
  ENVELOPE_VERSION_V1,
  generateDataEncryptionKey,
  rewrapDekEnvelope,
  unwrapDek,
  withUnwrappedDek,
  wrapDek,
} from "@/server/crypto/envelope";
import {
  getVaultEncryptionStatus,
  loadVaultKeyring,
  parseMasterKeyBase64,
  VaultCryptoError,
  zeroizeKeyring,
} from "@/server/crypto/keyring";

function makeRandomKeyBase64(): string {
  return crypto.randomBytes(32).toString("base64");
}

const CRED_A = "01JVAULTCREDENTIAL0000000A";
const CRED_B = "01JVAULTCREDENTIAL0000000B";
const FIELD_A = "01JVAULTFIELD000000000000A";
const FIELD_B = "01JVAULTFIELD000000000000B";

describe("Phase 3 Keyring Validation & Fail-Closed Behavior", () => {
  it("loads valid base64 256-bit keys across multiple versions", () => {
    const k1 = makeRandomKeyBase64();
    const k2 = makeRandomKeyBase64();
    const ring = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "2",
      CREDENTIAL_MASTER_KEY_V1: k1,
      CREDENTIAL_MASTER_KEY_V2: k2,
    });

    expect(ring.activeVersion).toBe(2);
    expect(ring.availableVersions).toEqual([1, 2]);
    expect(ring.keys.get(1)?.length).toBe(32);
    expect(ring.keys.get(2)?.length).toBe(32);
    zeroizeKeyring(ring);
  });

  it("fails closed with zero fallback when master key is missing or malformed", () => {
    expect(() => loadVaultKeyring({})).toThrowError(VaultCryptoError);
    expect(() =>
      loadVaultKeyring({
        CREDENTIAL_ACTIVE_KEY_VERSION: "2",
        CREDENTIAL_MASTER_KEY_V1: makeRandomKeyBase64(),
      }),
    ).toThrowError(VaultCryptoError);

    expect(() => parseMasterKeyBase64("not-a-valid-key", "TEST")).toThrowError(
      VaultCryptoError,
    );
    expect(() =>
      parseMasterKeyBase64(crypto.randomBytes(16).toString("base64"), "TEST"),
    ).toThrowError(VaultCryptoError);

    const status = getVaultEncryptionStatus({});
    expect(status.configured).toBe(false);
    expect(status.activeKeyVersion).toBeNull();
  });
});

describe("Phase 3 AES-256-GCM Envelope Encryption, AAD & Key Rotation", () => {
  it("encrypts and decrypts standard & UTF-8 secret values with unique 96-bit IVs", async () => {
    const ring = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "1",
      CREDENTIAL_MASTER_KEY_V1: makeRandomKeyBase64(),
    });

    const dek = generateDataEncryptionKey();
    const wrapped = wrapDek({
      dek,
      keyring: ring,
      credentialPublicId: CRED_A,
      dekVersion: 1,
    });

    const secret = "P@ssw0rd!₹_UTF8_🔐_Line1\nLine2";
    const enc1 = encryptFieldValue({
      plaintext: secret,
      dek,
      credentialPublicId: CRED_A,
      fieldPublicId: FIELD_A,
      fieldScope: "STANDARD_PASSWORD",
      fieldType: "SECRET",
    });
    const enc2 = encryptFieldValue({
      plaintext: secret,
      dek,
      credentialPublicId: CRED_A,
      fieldPublicId: FIELD_A,
      fieldScope: "STANDARD_PASSWORD",
      fieldType: "SECRET",
    });

    // Unique 96-bit IV on every single write -> distinct ciphertexts
    expect(enc1.iv).not.toBe(enc2.iv);
    expect(enc1.encryptedValue).not.toBe(enc2.encryptedValue);
    expect(Buffer.from(enc1.iv, "base64").length).toBe(12);
    expect(Buffer.from(enc1.authTag, "base64").length).toBe(16);

    const decrypted = await withUnwrappedDek(
      {
        ...wrapped,
        keyring: ring,
        credentialPublicId: CRED_A,
      },
      (unwrappedDek) =>
        decryptFieldValue({
          ...enc1,
          dek: unwrappedDek,
          credentialPublicId: CRED_A,
          fieldPublicId: FIELD_A,
          fieldScope: "STANDARD_PASSWORD",
          fieldType: "SECRET",
          envelopeVersion: ENVELOPE_VERSION_V1,
        }),
    );

    expect(decrypted).toBe(secret);
    dek.fill(0);
    zeroizeKeyring(ring);
  });

  it("rejects tampered ciphertext, tampered auth tag, tampered IV, and wrong KEK", () => {
    const k1 = makeRandomKeyBase64();
    const wrongK1 = makeRandomKeyBase64();
    const ring = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "1",
      CREDENTIAL_MASTER_KEY_V1: k1,
    });
    const wrongRing = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "1",
      CREDENTIAL_MASTER_KEY_V1: wrongK1,
    });

    const dek = generateDataEncryptionKey();
    const wrapped = wrapDek({
      dek,
      keyring: ring,
      credentialPublicId: CRED_A,
      dekVersion: 1,
    });
    const enc = encryptFieldValue({
      plaintext: "live_api_key_998877",
      dek,
      credentialPublicId: CRED_A,
      fieldPublicId: FIELD_A,
      fieldScope: "CUSTOM",
      fieldType: "SECRET",
    });

    // Wrong KEK rejects DEK unwrap
    expect(() =>
      unwrapDek({
        ...wrapped,
        keyring: wrongRing,
        credentialPublicId: CRED_A,
      }),
    ).toThrowError(VaultCryptoError);

    // Tampered ciphertext (flip 1 bit)
    const ctBuf = Buffer.from(enc.encryptedValue, "base64");
    ctBuf[0] = ctBuf[0]! ^ 0x01;
    expect(() =>
      decryptFieldValue({
        ...enc,
        encryptedValue: ctBuf.toString("base64"),
        dek,
        credentialPublicId: CRED_A,
        fieldPublicId: FIELD_A,
        fieldScope: "CUSTOM",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toThrowError(VaultCryptoError);

    // Tampered authTag (flip 1 bit)
    const tagBuf = Buffer.from(enc.authTag, "base64");
    tagBuf[0] = tagBuf[0]! ^ 0x80;
    expect(() =>
      decryptFieldValue({
        ...enc,
        authTag: tagBuf.toString("base64"),
        dek,
        credentialPublicId: CRED_A,
        fieldPublicId: FIELD_A,
        fieldScope: "CUSTOM",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toThrowError(VaultCryptoError);

    // Tampered IV
    const ivBuf = Buffer.from(enc.iv, "base64");
    ivBuf[0] = ivBuf[0]! ^ 0x04;
    expect(() =>
      decryptFieldValue({
        ...enc,
        iv: ivBuf.toString("base64"),
        dek,
        credentialPublicId: CRED_A,
        fieldPublicId: FIELD_A,
        fieldScope: "CUSTOM",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toThrowError(VaultCryptoError);

    dek.fill(0);
    zeroizeKeyring(ring);
    zeroizeKeyring(wrongRing);
  });

  it("prevents ciphertext swapping across credentials or fields via strict AAD binding", () => {
    const ring = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "1",
      CREDENTIAL_MASTER_KEY_V1: makeRandomKeyBase64(),
    });
    const dek = generateDataEncryptionKey();
    const wrappedA = wrapDek({
      dek,
      keyring: ring,
      credentialPublicId: CRED_A,
      dekVersion: 1,
    });

    // Swapping wrapped DEK to CRED_B must fail
    expect(() =>
      unwrapDek({
        ...wrappedA,
        keyring: ring,
        credentialPublicId: CRED_B,
      }),
    ).toThrowError(VaultCryptoError);

    const encFieldA = encryptFieldValue({
      plaintext: "secret_for_field_a",
      dek,
      credentialPublicId: CRED_A,
      fieldPublicId: FIELD_A,
      fieldScope: "CUSTOM",
      fieldType: "SECRET",
    });

    // Swapping ciphertext to FIELD_B must fail
    expect(() =>
      decryptFieldValue({
        ...encFieldA,
        dek,
        credentialPublicId: CRED_A,
        fieldPublicId: FIELD_B,
        fieldScope: "CUSTOM",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toThrowError(VaultCryptoError);

    // Swapping ciphertext to CRED_B must fail
    expect(() =>
      decryptFieldValue({
        ...encFieldA,
        dek,
        credentialPublicId: CRED_B,
        fieldPublicId: FIELD_A,
        fieldScope: "CUSTOM",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toThrowError(VaultCryptoError);

    dek.fill(0);
    zeroizeKeyring(ring);
  });

  it("supports zero-downtime KEK re-wrapping (V1 -> V2) without re-encrypting field ciphertext", () => {
    const k1 = makeRandomKeyBase64();
    const k2 = makeRandomKeyBase64();

    const v1Ring = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "1",
      CREDENTIAL_MASTER_KEY_V1: k1,
    });
    const dek = generateDataEncryptionKey();
    const wrappedV1 = wrapDek({
      dek,
      keyring: v1Ring,
      credentialPublicId: CRED_A,
      dekVersion: 1,
    });
    const encField = encryptFieldValue({
      plaintext: "unchanged_ciphertext_secret",
      dek,
      credentialPublicId: CRED_A,
      fieldPublicId: FIELD_A,
      fieldScope: "STANDARD_PASSWORD",
      fieldType: "SECRET",
    });
    dek.fill(0);

    // Rotation window: both V1 and V2 loaded, active = 2
    const dualRing = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "2",
      CREDENTIAL_MASTER_KEY_V1: k1,
      CREDENTIAL_MASTER_KEY_V2: k2,
    });
    const wrappedV2 = rewrapDekEnvelope({
      encryptedDek: wrappedV1.encryptedDek,
      dekIv: wrappedV1.dekIv,
      dekAuthTag: wrappedV1.dekAuthTag,
      keyring: dualRing,
      credentialPublicId: CRED_A,
      currentKekKeyVersion: 1,
      dekVersion: 1,
      envelopeVersion: ENVELOPE_VERSION_V1,
      targetKekKeyVersion: 2,
    });

    expect(wrappedV2.kekKeyVersion).toBe(2);
    expect(wrappedV2.dekIv).not.toBe(wrappedV1.dekIv);

    // After retiring V1: V2-only ring unwraps DEK & decrypts original field ciphertext cleanly
    const v2OnlyRing = loadVaultKeyring({
      CREDENTIAL_ACTIVE_KEY_VERSION: "2",
      CREDENTIAL_MASTER_KEY_V2: k2,
    });
    const unwrappedDek = unwrapDek({
      ...wrappedV2,
      keyring: v2OnlyRing,
      credentialPublicId: CRED_A,
    });
    expect(
      decryptFieldValue({
        ...encField,
        dek: unwrappedDek,
        credentialPublicId: CRED_A,
        fieldPublicId: FIELD_A,
        fieldScope: "STANDARD_PASSWORD",
        fieldType: "SECRET",
        envelopeVersion: ENVELOPE_VERSION_V1,
      }),
    ).toBe("unchanged_ciphertext_secret");

    // Old V1 envelope fails cleanly on V2-only ring (missing V1 key)
    expect(() =>
      unwrapDek({
        ...wrappedV1,
        keyring: v2OnlyRing,
        credentialPublicId: CRED_A,
      }),
    ).toThrowError(VaultCryptoError);

    unwrappedDek.fill(0);
    zeroizeKeyring(v1Ring);
    zeroizeKeyring(dualRing);
    zeroizeKeyring(v2OnlyRing);
  });
});
