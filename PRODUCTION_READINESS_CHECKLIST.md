# FEDONIX HRMS — Production Readiness Checklist

**Assessment Date:** 2026-12-23  
**Current Recommendation:** **NO-GO for immediate production deploy** (codebase and TiDB schema are verified ready; operator environment provisioning and manual live QA remain).

---

## 1. Verified Ready (Codebase & Schema)

- [x] `pnpm typecheck` passes (0 errors).
- [x] `pnpm lint` passes (0 errors, 0 warnings).
- [x] Unit & live-TiDB integration suites pass (**141/141** unit; **158/158** full integration across Phases 1–7).
- [x] `pnpm build` passes cleanly across all routes.
- [x] Client bundle scan shows **0** live secrets and **0** Phase 7 server-only symbols.
- [x] Migrations `0000`–`0006` applied cleanly (**30 tables**, **6 users**, `LDG-000001`–`LDG-000003` intact).

---

## 2. Requires Operator Configuration

- [ ] **`PUBLIC_SITE_URL`**: Provision a valid bare `https://` origin in production (e.g. `https://app.fedonix.com`). Production share link generation fails closed without it and never falls back to request `Host`/`Origin`.
- [ ] **`CREDENTIAL_MASTER_KEY_V1` & Key Escrow**: Generate a fresh 256-bit base64 key for production, store an offline escrow copy securely, and **complete a recovery drill** (`pnpm vault:verify-keys`) before onboarding real client credentials. *(Not yet recovery-tested in production.)*
- [ ] **Session & TiDB TLS**: Set `SESSION_SECRET` (≥32 chars), `DATABASE_URL`, `DATABASE_SSL=true`, and `NODE_ENV=production`.
- [ ] **Cloudinary Production Credentials**: Provision `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER_PREFIX`, and confirm `CLOUDINARY_SIGNATURE_ALGORITHM` (`sha256` default, or `sha1` if required by your Cloudinary account).
- [ ] **Vercel / Hosting Eligibility**: Confirm your Vercel plan complies with commercial internal business use (Vercel Hobby is non-commercial; Pro or Team/self-hosted Node is required for commercial operations) and configure all environment variables in the hosting dashboard.
- [ ] **Official Favicon / Mark (Optional)**: Supply `public/brand/fedonix-mark.png` and `src/app/icon.png` if a custom browser tab icon is desired.

---

## 3. Requires Manual Testing Before Go-Live

- [ ] **Pre-Migration Backup & Production `db:migrate`**: Take a logical backup of production TiDB before running `pnpm db:migrate` to apply `0004`–`0006`.
- [ ] **Live Cloudinary End-to-End Test**: Sign in and upload, preview, download, and delete a real receipt (Phase 6) and a real portfolio image (Phase 7 Stage 3), verifying `/audit` entries.
- [ ] **Live `wa.me` Share Smoke Test**: Generate a share link on `/portfolio/share`, open on a real phone/WhatsApp Web, verify `/s/[token]` renders and OG preview unfurls, then revoke and confirm 404.
- [ ] **Browser & Print QA**: Visually inspect `/`, `/clients`, `/projects`, `/credentials`, `/finance/*`, `/portfolio`, `/portfolio/share`, `/work`, `/work/[slug]`, `/handovers`, `/projects/[id]/handover`, and `/projects/[id]/handover/print` (including browser print preview) at **375px**, **768px**, and **1440px** with console/network checks.

---

## 4. Go / No-Go Decision

- **Automated Engineering Gate:** **PASS**
- **Production Deployment Gate:** **HOLD (NO-GO)** until Section 2 (Operator Configuration, especially `PUBLIC_SITE_URL` and `CREDENTIAL_MASTER_KEY_V1` escrow/recovery drill) and Section 3 (Manual Live QA) are completed.
