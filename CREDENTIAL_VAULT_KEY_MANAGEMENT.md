# FEDONIX HRMS — Credential Vault Key Management & Recovery Guide

> **Audience:** `SUPER_ADMIN` & Production Deployment Operators  
> **Scope:** Generating, storing, backing up, rotating, and recovering AES-256-GCM Master Keys (`CREDENTIAL_MASTER_KEY_V{n}`) for the Phase 3 Credential Vault

---

## 1. Encryption Architecture Summary

The Credential Vault uses **two-tier AES-256-GCM envelope encryption** implemented strictly in server-only Node.js runtime (`node:crypto`):

1. **Master Key — KEK (`CREDENTIAL_MASTER_KEY_V{n}`):**
   - 256-bit (32 random bytes), Base64-encoded (44 characters).
   - Stored **exclusively** in server-side environment variables or an approved secret manager.
   - **Never** stored in TiDB, **never** committed to Git, **never** prefixed `NEXT_PUBLIC_`, and **never** shared in chat/email.
2. **Per-Credential Data Encryption Key — DEK:**
   - Fresh 256-bit key generated via `crypto.randomBytes(32)` per credential record.
   - Encrypts each sensitive field (`password`, `recovery_email`, `recovery_phone`, `notes`, and `SECRET` or encrypted custom fields) with a unique 96-bit IV (`crypto.randomBytes(12)`), 128-bit GCM auth tag, and immutable AAD binding (`fedonix:vault:field:v1:{credentialPublicId}:{fieldPublicId}:{fieldScope}:{fieldType}`).
   - Wrapped under the active KEK using AES-256-GCM with a unique 96-bit IV and DEK AAD (`fedonix:vault:dek:v1:{credentialPublicId}:kek_v{kekKeyVersion}:dek_v{dekVersion}`), stored in `credentials.encrypted_dek`.
   - Zeroized from Node.js memory (`dek.fill(0)`) immediately in `finally` blocks after every operation.

---

## 2. Generating a Master Key Securely (Local / Offline)

Run the following command on a trusted, offline-capable operator workstation (never paste the output into chat, tickets, or source control):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Configure the generated value in your environment:

```env
CREDENTIAL_ACTIVE_KEY_VERSION=1
CREDENTIAL_MASTER_KEY_V1=<44-char-base64-key>
```

**Environment Isolation Rule:** Generate completely independent random master keys for **development**, **staging**, and **production**. Never reuse a production key on a local developer machine.

---

## 3. Offline Encrypted Backup & Escrow Procedure

> **Critical Warning:** True authenticated encryption has **no backdoor**. If the only copy of `CREDENTIAL_MASTER_KEY_V{n}` is permanently lost, all ciphertext depending on `V{n}` is mathematically unrecoverable.

1. **Primary Offline Escrow (`SUPER_ADMIN`):**
   - Record the key version (`V1`), environment (`PRODUCTION`), activation date (UTC/IST), and base64 key string inside an offline/hardware-backed encrypted password manager (e.g., KeePassXC with a strong master passphrase + keyfile, or enterprise vault) stored **outside** Git, TiDB Cloud, and the web host.
2. **Secondary Dual-Custody Recovery Kit:**
   - Maintain a sealed encrypted backup (e.g., encrypted USB drive or printed paper recovery sheet in a locked physical safe) accessible to a second trusted director so single-device loss cannot permanently lock out the company.
3. **Strict Decoupling from Database Backups:**
   - Never store master keys in the same folder, bucket, or archive as TiDB logical backups (`mysqldump` / TiDB Dumpling).
   - TiDB backups alone reveal zero plaintext secrets; master keys alone reveal zero database records.
4. **Pre-Production Recovery Drill (Required Before Production Go-Live):**
   - Restore a test TiDB snapshot containing at least one test credential into an isolated non-production database/branch.
   - Load `CREDENTIAL_MASTER_KEY_V1` solely from the offline escrow copy into the recovery environment.
   - Run `pnpm vault:verify-keys` and confirm `verified === totalCredentials` and `failures.length === 0`.
   - Confirm an authorized user can reveal the test credential cleanly, then destroy the temporary recovery environment.

---

## 4. Zero-Downtime Master Key Rotation (`KEK_REWRAP`)

Routine key rotation re-wraps each credential's DEK from `V{old}` to `V{new}` **without decrypting individual client passwords or API keys**:

1. **Backup TiDB** before starting rotation.
2. **Generate `V2` locally** and store `CREDENTIAL_MASTER_KEY_V2` in offline encrypted escrow immediately.
3. **Deploy Dual-Key Environment (DO NOT remove `V1` yet!):**
   ```env
   CREDENTIAL_ACTIVE_KEY_VERSION=2
   CREDENTIAL_MASTER_KEY_V1=<existing-v1-key>
   CREDENTIAL_MASTER_KEY_V2=<new-v2-key>
   ```
   Restart/redeploy the app. Newly created credentials automatically wrap under `V2`; existing `V1` credentials remain 100% readable.
4. **Run Idempotent KEK Re-Wrap CLI:**
   ```bash
   pnpm vault:rotate-kek
   ```
   - Locks each credential row inside a TiDB transaction (`SELECT ... FOR UPDATE`), unwraps DEK with `V1`, re-wraps with `V2` + fresh 96-bit IV + updated AAD, zeroizes DEK, and logs `CREDENTIAL_KEY_ROTATED` to `audit_logs`.
   - Safe to re-run if interrupted.
5. **Verify 100% Migration Before Retiring `V1`:**
   ```bash
   pnpm vault:verify-keys
   ```
   Confirm `olderVersionsStillInUse: []` and `failures: []`.
6. **Retire `V1` from Live Runtime (Retain in Offline Escrow):**
   - Only after `pnpm vault:verify-keys` confirms `0` rows remain on `V1` (and after a 24–48 hour soak period), remove `CREDENTIAL_MASTER_KEY_V1` from live hosting environment variables.
   - **Keep `V1` in offline escrow** for as long as any historical TiDB backup taken under `V1` is retained!

---

## 5. Emergency Full Rotation (`DEK_ROTATE`)

If a runtime memory compromise or combined DB + KEK exposure is ever suspected:

1. **Immediately rotate affected third-party client passwords and API keys** (re-encrypting locally does not invalidate an already-stolen external secret).
2. Revoke all active user sessions in TiDB (`UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL`) and rotate `SESSION_SECRET` + `DATABASE_URL`.
3. Provision a fresh `CREDENTIAL_MASTER_KEY_V{n+1}` alongside the prior key and run:
   ```bash
   pnpm vault:rotate-kek --mode=dek
   ```
   This generates a brand-new 256-bit DEK per credential, increments `dek_version`, re-encrypts every encrypted `credential_fields` row with a fresh 96-bit IV, wraps the new DEK under `V{n+1}`, zeroizes both DEK buffers, and records `CREDENTIAL_KEY_ROTATED (DEK_ROTATE)`.
4. Verify with `pnpm vault:verify-keys`, then remove the compromised KEK from live runtime.
