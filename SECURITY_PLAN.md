# FEDONIX – Business Solutions: Security Architecture Plan

> **Phase 1 Security Implementation Update:** Updated per approved Phase 1 decisions: authentication is strictly **username and password only** (no email login requirement, no OTP, no two-factor authentication, no public registration). Passwords are hashed with **Argon2id** (`@node-rs/argon2`: 19 MiB memory, 2 iterations, 1 thread). Sessions use 256-bit CSPRNG opaque tokens stored exclusively as HMAC-SHA256 digests (`sessions.token_hash`) with `HttpOnly`, `SameSite=Lax`, `Secure` (production `__Host-fedonix_session` cookie), session fixation rotation on login, CSRF Origin/Host validation on Route Handlers, DB-backed brute-force rate limiting via indexed `audit_logs` checks, constant-time dummy Argon2id verification to prevent username enumeration, and immediate session revocation on account deactivation.

> **Security Posture:** High-assurance security tailored for a **six-account internal platform** (`1 SUPER_ADMIN` + `5 MEMBER`). Simplifying roles and removing unnecessary enterprise complexity **never** weakens authentication, encryption, secret handling, validation, or auditability.

---

## 1. Threat Model & Security Boundaries

Because FEDONIX holds live client credentials (GitHub, domains, hosting, Gmail, cloud APIs) and company financial records, the architecture defends against:
1. **Account Compromise / Unauthorized Login:** Public signup is disabled; every individual has their own credentials (`scrypt`), revocable DB sessions, brute-force rate limiting, and TOTP 2FA support.
2. **Database or Backup Leak:** Every sensitive credential value is encrypted with **AES-256-GCM** before reaching TiDB, using environment-managed keys stored separately from the database.
3. **Accidental Secret Exposure:** Decrypted secrets never appear in standard project/credential API responses, browser storage (`localStorage`/`sessionStorage`), server logs, default WhatsApp handover texts, or public Cloudinary storage.
4. **Accountability Gaps:** Shared logins are prohibited—every of the 6 accounts has a distinct `actor_user_id` recorded in append-only `audit_logs` for every secret reveal, PDF export, and financial change.
5. **Privilege Misuse:** `MEMBER` accounts cannot create/deactivate users, elevate roles, or alter authentication/encryption/system policies.

---

## 2. Six-Account Authentication Architecture

### 2.1 Library Choice — Better Auth (`better-auth` + `@better-auth/drizzle-adapter`)
| Criteria | **Better Auth** *(Selected)* | Auth.js v5 | Custom Auth |
| :--- | :--- | :--- | :--- |
| Email + Password (`scrypt`) & DB Sessions | Native first-class | Credentials provider bypasses DB sessions by default | Manual build |
| Drizzle + TiDB/MySQL Adapter | First-class (`provider: "mysql"`) | More boilerplate & MySQL edge cases | Manual SQL |
| Invite-Only / User Deactivation | Built-in `admin` plugin + `is_active` guard | Manual build | Manual build |
| TOTP 2FA & Built-In DB Rate Limiting | First-party plugins (no Redis required) | Manual build | Manual build |

### 2.2 Six-Account Provisioning & Bootstrap Policy
- **Initial Provisioned Accounts:** Exactly **6 individual accounts** (`1 SUPER_ADMIN` + `5 MEMBER`). No shared login.
- **Public Registration Disabled:** Self-signup endpoints and UI routes are disabled completely. No client logins, no client portals, no external accounts.
- **One-Time `SUPER_ADMIN` Bootstrap:**
  - The single `SUPER_ADMIN` account is established via a one-time, environment-driven CLI bootstrap script (`src/db/seed-super-admin.ts`) reading `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD` from the operator's local environment during initial deployment.
  - The script refuses to run if a `SUPER_ADMIN` already exists, never hardcodes credentials in source code, and the bootstrap password env var is removed immediately after first login (and password rotation/2FA setup).
- **Provisioning the 5 `MEMBER` Accounts:**
  - Only `SUPER_ADMIN` can create or deactivate `MEMBER` accounts inside `/settings/users`.
  - Deactivating a user (`users.is_active = 0`) immediately revokes all active rows in `sessions` inside the same database transaction.
- **Password & Session Hardening:**
  - `scrypt` salted password hashing; minimum 12-character password policy validated with Zod.
  - Database-backed opaque session tokens with `HttpOnly`, `Secure` (production), `SameSite=Lax`, `__Secure-` cookie prefix.
  - Session lifetime: 7 days max, sliding refresh every 24 hours; instant server-side revocation on logout, password change, or deactivation.
  - Optional/recommended **TOTP 2FA** (`twoFactor` plugin) available to all 6 users inside `/settings`.

---

## 3. Simplified Two-Role Authorization Model

No complex permission matrices, no `roles`/`role_permissions` tables, and no `project_members` restrictions. Every server entrypoint uses exactly one of two server-side guards in `src/server/auth-guards.ts`:

| Guard Helper | Who Passes | Protected Scope |
| :--- | :--- | :--- |
| **`requireAuth()`** | Active `SUPER_ADMIN` **or** any active `MEMBER` (`is_active = 1`) | All 10 operational modules: Dashboard, Clients, Projects, Credential Vault (CRUD + Reveal + Copy), Project Finance, Company Finance, Employees & Salaries, Portfolio, WhatsApp Generators, Client Handover & PDF Export, and **read-only Audit History** (`/audit`). |
| **`requireSuperAdmin()`** | Active `SUPER_ADMIN` **only** | User creation & deactivation, role changes, critical system settings, and authentication/encryption policy configuration. |

- **Enforcement Rule:** Never rely on hiding buttons in the UI. Every Server Action, Route Handler, and Server Component invokes `requireAuth()` or `requireSuperAdmin()` before executing any query or mutation.
- **Self-Protection Rule:** `SUPER_ADMIN` cannot deactivate their own account or demote the sole remaining `SUPER_ADMIN`.

---

## 4. Credential Vault Encryption Specification (Unweakened)

All 6 authenticated accounts have full credential vault access, and every secret receives full cryptographic protection at rest and in transit:

### 4.1 Cryptographic Primitive
- **Algorithm:** **AES-256-GCM** via Node.js built-in `node:crypto` (server runtime only).
- **Key Size:** 256-bit (32 random bytes, base64-encoded in server environment variables).
- **IV:** Fresh 96-bit (12-byte) `crypto.randomBytes(12)` on **every** encryption write or update (zero IV reuse).
- **Auth Tag:** 128-bit (16-byte) GCM authentication tag verified on every decrypt; any tampering throws and fails closed.
- **Additional Authenticated Data (AAD):** Binds ciphertext to its exact DB record so encrypted blobs cannot be swapped across projects/fields:
  ```text
  Field AAD: "fedonix:cred:v1:{projectId}:{groupId}:{fieldId}"
  Notes AAD: "fedonix:note:v1:{projectId}:{groupId}"
  ```

### 4.2 Safe Access & Controlled Reveal
- **Default Masked Display:** Standard project/vault queries select only metadata and non-sensitive `plain_value`. Sensitive fields (`is_sensitive = 1`, forced for `PASSWORD`, `SECRET`, `API_KEY`) return `maskedValue: "••••••••"` and **never** transmit ciphertext or plaintext to the browser.
- **Controlled Reveal & Secure Copy:** Clicking *Reveal* or *Copy* calls `POST /api/credentials/fields/:id/reveal` (`requireAuth()` + rate limit), decrypts the single field in RAM, writes `CREDENTIAL_REVEALED` to `audit_logs` with the requesting user's `actor_user_id`, and responds with:
  - `Cache-Control: no-store, no-cache, must-revalidate, private`
  - `Pragma: no-cache`
- **Client Ephemerality:** Revealed values stay only in React component state, auto-hide after 30 seconds, clear on unmount/navigation, and are **never** written to `localStorage`, `sessionStorage`, or logs.

### 4.3 Key Management & Rotation
- **Environment-Managed Only:** Keys live solely in encrypted host environment variables (`CREDENTIAL_ENCRYPTION_KEY_V1`, `CREDENTIAL_ACTIVE_KEY_VERSION=1`). Never committed to Git, never prefixed `NEXT_PUBLIC_`, and distinct across dev vs production.
- **Zero-Downtime Key Rotation:**
  1. Generate a new 32-byte key (`CREDENTIAL_ENCRYPTION_KEY_V2`) and set `CREDENTIAL_ACTIVE_KEY_VERSION=2`.
  2. New writes encrypt under V2; reads decrypt V1 or V2 using `credential_fields.key_version`.
  3. Run a `SUPER_ADMIN` one-off re-encryption script over rows with `key_version = 1` (indexed via `idx_cred_fields_key_version`), verify 0 remaining V1 rows, then retire V1.
- **Offline Key Escrow:** `SUPER_ADMIN` keeps an offline encrypted backup of `CREDENTIAL_ENCRYPTION_KEY_V1` in a separate password manager / hardware-backed vault independent of TiDB backups. **If lost, vaulted secrets cannot be recovered.**

---

## 5. Client Handover & PDF Security

1. **Authenticated Export Only:** `POST /api/projects/:id/handovers/export` enforces `requireAuth()`, rate limiting, and explicit group selection (`groupIds`).
2. **Optional AES-256 PDF Password Protection:** Enabled by default in the Handover Wizard. PDFKit encrypts the document stream with `userPassword` (to open) and a random server-generated `ownerPassword` (restricting modification).
3. **Zero Cloud/Public Storage:** Handover PDFs are built strictly in Node.js memory (`Buffer`) and streamed directly to the downloading user with `Cache-Control: no-store, private`. **Never** upload handover PDFs to Cloudinary, `public/`, or any shared bucket.
4. **WhatsApp Greeting Hygiene:** Generated handover WhatsApp messages exclude raw passwords by default. Share the PDF password via a separate message or phone call.

---

## 6. Web, API, Upload & Database Security Controls

- **HTTP Security Headers (`next.config.ts`):** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a strict `Content-Security-Policy` allowing images/uploads only for `'self'` and Cloudinary (`res.cloudinary.com` / `api.cloudinary.com`).
- **CSRF & Origin Protection:** Better Auth validates `Origin`/`Host`; Next.js Server Actions enforce built-in Origin checks; custom Route Handlers verify `Origin`/`Referer` + `SameSite=Lax` cookies + `application/json` content type.
- **Rate Limiting (Zero Redis Dependency):** Use Better Auth's built-in DB rate limiter for auth routes plus lightweight TiDB rate-limit checks on:
  - Sign-in: `10 / 15 min` per IP + email
  - Secret reveal: `30 / 5 min` per user
  - Handover PDF export: `10 / 15 min` per user
  - Cloudinary upload sign: `30 / 15 min` per user
- **SQL Injection & XSS Prevention:** Parameterized Drizzle queries exclusively (zero string-interpolated SQL), strict Zod validation on all inputs, no `dangerouslySetInnerHTML`, and strict `http://`/`https://` protocol validation on user-entered URLs (`websiteUrl`, `loginUrl`).
- **Cloudinary Signature Hygiene:** `CLOUDINARY_API_SECRET` never leaves the server. `/api/uploads/cloudinary/sign` locks uploads to `fedonix/portfolio` or `fedonix/receipts` and `jpg,jpeg,png,webp`. Server actions validate returned `secure_url` domain and `public_id` prefix before saving to TiDB.
- **Database Transport & Backup Security:**
  - Mandatory TLS 1.2+ (`rejectUnauthorized: true`) to TiDB Cloud.
  - Weekly scheduled encrypted logical backups (`mysqldump`/TiDB Dumpling) stored in private `SUPER_ADMIN`-controlled encrypted storage, tested periodically by restoring into a separate free TiDB branch/instance.

---

## 7. Immutable Audit Logging

- **Visibility:** All 6 authenticated accounts can inspect `/audit` (read-only) for full team transparency; **no user** (not even `SUPER_ADMIN` via app UI) can update or delete `audit_logs` records.
- **Audited Events:**
  - *Auth & Users:* `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_LOGOUT`, `AUTH_PASSWORD_CHANGED`, `AUTH_2FA_ENABLED`, `AUTH_2FA_DISABLED`, `USER_CREATED`, `USER_DEACTIVATED`, `USER_ROLE_CHANGED`, `SYSTEM_SETTINGS_UPDATED`.
  - *Vault & Handover:* `CREDENTIAL_GROUP_CREATED`, `CREDENTIAL_GROUP_DELETED`, `CREDENTIAL_FIELD_CREATED`, `CREDENTIAL_FIELD_UPDATED`, `CREDENTIAL_FIELD_DELETED`, `CREDENTIAL_REVEALED`, `HANDOVER_CREATED`, `HANDOVER_PDF_EXPORTED`.
  - *Finance & Salaries:* `PROJECT_CONTRACT_UPDATED`, `PAYMENT_RECORDED`, `PAYMENT_VOIDED`, `PROJECT_EXPENSE_RECORDED`, `PROJECT_EXPENSE_VOIDED`, `COMPANY_EXPENSE_RECORDED`, `COMPANY_EXPENSE_VOIDED`, `SALARY_PAYMENT_RECORDED`, `SALARY_PAYMENT_VOIDED`, `EMPLOYEE_SALARY_UPDATED`.
- **Automatic Secret Scrubbing:** Central audit helper strips any field keys matching `password|secret|token|key|cipher|value|plainValue|encryptedValue|pdfPassword` before persisting `metadata_json`.
