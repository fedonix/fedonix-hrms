# FEDONIX HRMS — Environment Configuration Audit

**Date:** 2026-12-23  
**Scope:** Complete `process.env` audit, `.env.example` simplification, and `.env.local` review (no secrets printed, no DB or Vercel changes).

---

## 1. All Environment Variables Discovered & Classification

### A. Required Runtime Variables (Core Simplified App)
| Variable | Code Usage | Requirement |
| :--- | :--- | :--- |
| `DATABASE_URL` | `src/lib/env.ts`, `src/db/index.ts`, `drizzle.config.ts`, `drizzle.simplified.config.ts` | **Required** (`fedonix_hrms_dev` in local dev, `fedonix_hrms_prod` in production) |
| `SESSION_SECRET` | `src/lib/env.ts`, `src/server/auth/session.ts` | **Required in production** (min 32 chars for HMAC-SHA256 session signing; dev has fallback) |
| `CREDENTIAL_ENCRYPTION_KEY` | `src/server/crypto/simplified-aes.ts` | **Required** (256-bit base64 or 64-char hex key for AES-256-GCM credential encryption, server-only) |
| `APP_URL` | `src/lib/env.ts`, `src/server/auth/request-context.ts` (`verifyCsrfOrigin`) | **Optional in dev** (defaults to `http://localhost:3000`), **Recommended in production** |

### B. Optional Runtime / Tuning Variables (Safe Defaults in Code)
| Variable | Default in Code | Usage |
| :--- | :--- | :--- |
| `NODE_ENV` | `"development"` (auto-set by Next.js/Vercel) | `next.config.ts`, `src/lib/env.ts`, `src/proxy.ts` |
| `DATABASE_SSL` | `true` | `src/lib/env.ts`, `src/db/index.ts` (TiDB Cloud TLS 1.2+) |
| `DATABASE_SSL_CA` | `""` | `src/db/index.ts` (optional custom CA PEM) |
| `DATABASE_POOL_LIMIT` | `5` | `src/db/index.ts` |
| `DATABASE_QUERY_TIMEOUT_MS` | `10000` | `src/db/index.ts` |
| `SESSION_MAX_AGE_DAYS` | `7` | `src/lib/env.ts`, `src/server/auth/session.ts` |
| `NEXT_OUTPUT_STANDALONE` | unset | `next.config.ts` (Docker/VPS self-hosting only, not Vercel) |

### C. Development / Test-Only Variables
- `DEV_INITIAL_PASSWORD` (`src/db/set-dev-password.ts` — dev CLI password helper)
- `RUN_TIDB_INTEGRATION_TESTS` (`vitest.config.ts`)
- `RUN_STAGE2_DEV_DB_TESTS` .. `RUN_STAGE6_DEV_DB_TESTS` (`tests/stage*-dev-db-integration.test.ts`)

### D. Obsolete Variables (From Legacy HRMS — Not Used by Simplified App)
| Group | Variables | Legacy Reference Only |
| :--- | :--- | :--- |
| **Cloudinary Uploads** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER_PREFIX`, `CLOUDINARY_SIGNATURE_ALGORITHM`, `RECEIPT_MAX_FILE_SIZE_MB` | `src/lib/env.ts`, `src/server/cloudinary.ts`, legacy `api/attachments/*`, `api/portfolio/*`, `api/uploads/*` |
| **Old Envelope Encryption** | `CREDENTIAL_ACTIVE_KEY_VERSION`, `CREDENTIAL_MASTER_KEY_V1` | Legacy `src/server/crypto/keyring.ts` & `api/credentials/*/reveal\|copy` |
| **Old Public Portfolio** | `PUBLIC_SITE_URL` | `src/lib/env.ts`, legacy `(public)/work/*`, `(public)/s/[token]` |
| **Old 6-User Bootstrap** | `BOOTSTRAP_USERS_FILE`, `BOOTSTRAP_USERS_JSON` | `src/lib/env.ts`, legacy `src/server/bootstrap/index.ts` |

---

## 2. Final Minimal `.env.example`

Rewritten in [.env.example](./.env.example) to contain only the 4 verified core variables (`DATABASE_URL`, `SESSION_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `APP_URL`) with clear placeholders and explanations.

---

## 3. `.env.local` Comparison (No Secrets Printed, No Values Overwritten)

| Category | Keys in `.env.local` | Status |
| :--- | :--- | :--- |
| **Required (Present & Valid)** | `DATABASE_URL` (pointing to `fedonix_hrms_dev`), `SESSION_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `APP_URL` | Preserved untouched |
| **Optional Tuning (Present)** | `NODE_ENV`, `DATABASE_SSL`, `DATABASE_SSL_CA`, `DATABASE_POOL_LIMIT`, `DATABASE_QUERY_TIMEOUT_MS`, `SESSION_MAX_AGE_DAYS` | Preserved untouched |
| **Obsolete (Safe to remove later)** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER_PREFIX`, `CREDENTIAL_ACTIVE_KEY_VERSION`, `CREDENTIAL_MASTER_KEY_V1` | Left untouched so legacy unit tests remain unaffected |
| **Missing Required Variables** | None | All required variables are present |

---

## 4. Remaining Values Needed When Provisioning `fedonix_hrms_prod`

When ready for production cutover on Vercel:
1. **`DATABASE_URL`:** TiDB Cloud connection string pointing to `fedonix_hrms_prod` (on the same TiDB Cloud cluster, separate from `fedonix_hrms_dev` and `fedonix_hrms`).
2. **`SESSION_SECRET`:** Fresh 64-char hex secret generated for production.
3. **`CREDENTIAL_ENCRYPTION_KEY`:** Fresh 256-bit base64 key generated for production (escrowed offline).
4. **`APP_URL`:** Production `https://...` Vercel/custom domain URL.

---

## 5. Remaining Dependencies on Obsolete Variables

Legacy files (`src/lib/env.ts` Cloudinary/PublicSite helpers, `src/server/crypto/keyring.ts`, `src/app/api/attachments/*`, `src/app/api/portfolio/*`, `src/app/(public)/work/*`) still reference the obsolete variables so existing Phase 1–7 unit tests continue to pass. None of these are used by the simplified 5-section application (`Dashboard`, `Projects`, `Credentials`, `Company Finance`, `Users`).

---

## 6. Validation Results

- `pnpm.cmd typecheck`: **PASS** (exit code `0`)
- `pnpm.cmd lint`: **PASS** (exit code `0`, 0 errors)
- `pnpm.cmd test`: **PASS** (`33` unit test files / `168` unit tests passed; `14` TiDB integration files / `22` tests skipped)
- `pnpm.cmd build`: **PASS** (exit code `0`)
