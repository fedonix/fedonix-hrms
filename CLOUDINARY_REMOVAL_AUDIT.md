# FEDONIX HRMS — Cloudinary Dependency Audit & Removal Verification

**Date:** 2026-12-24  
**Confirmation:** **Zero active simplified application features depend on Cloudinary.**

---

## 1. Cloudinary References Found & Classification

| Category | Files / Locations | Status & Action |
| :--- | :--- | :--- |
| **NPM Packages (`package.json`)** | None (`cloudinary` SDK was never installed) | **0 packages** to remove |
| **Active Config & Health Endpoint** | `next.config.ts` (CSP `res.cloudinary.com` / `api.cloudinary.com`, `images.remotePatterns`), `src/app/api/health/route.ts` (`getCloudinaryConfig`, `cloudinaryConfigured`), `src/app/api/uploads/cloudinary/sign/route.ts` (unused) | **Removed** |
| **Active Simplified App (`Dashboard`, `Projects`, `Project Finance`, `Credentials`, `Handover Note`, `Company Finance`, `Users`)** | `src/db/schema/simplified.ts` (comment only: `"No Cloudinary/file attachment columns."`) | **0 active dependencies** |
| **Unused Legacy Code (Retained for Legacy Test Compatibility)** | `src/server/cloudinary.ts`, `src/lib/env.ts` (`getCloudinaryConfig`), `src/server/services/attachments.ts`, `src/server/services/portfolio-images.ts`, `src/app/api/attachments/*`, `src/app/api/portfolio/images/*`, `src/components/attachments/*`, `src/components/portfolio/*`, `src/lib/client/*` | **Retained** (unused by simplified app; imported by existing Phase 6–7 unit tests) |
| **Tests** | `tests/attachments-phase6.test.ts`, `tests/foundation.test.ts`, `tests/phase7-portfolio-images*.test.ts`, `tests/validators-phase4.test.ts`, `tests/validators-phase5.test.ts`, `tests/migrations-phase6.test.ts`, `tests/phase6-tidb-integration.test.ts` | **Retained** (unit tests pass; legacy integration tests skipped) |
| **Environment Configuration** | `.env.example` (already clean — 0 `CLOUDINARY_*` vars); `.env.local` (untouched per restriction) | **Verified** |

---

## 2. Active Dependencies Removed

1. **[next.config.ts](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/next.config.ts):** Removed `https://res.cloudinary.com` from `img-src`, `https://api.cloudinary.com` from `connect-src`, and `images.remotePatterns`.
2. **[src/app/api/health/route.ts](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/src/app/api/health/route.ts):** Removed `getCloudinaryConfig` import and `cloudinaryConfigured` JSON field.
3. **`src/app/api/uploads/cloudinary/sign/route.ts`:** Deleted completely (0 references in `src/` or `tests/`).

---

## 3. Verification Results

- `pnpm.cmd typecheck`: **PASS** (exit code `0`)
- `pnpm.cmd lint`: **PASS** (exit code `0`, 0 errors)
- `pnpm.cmd test`: **PASS** (`33` test files / `168` unit tests passed; `14` TiDB integration files / `22` tests skipped)
- `pnpm.cmd build`: **PASS** (exit code `0`; `/api/uploads/cloudinary/sign` no longer in build output)
