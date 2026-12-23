# FEDONIX HRMS — Phase 7 Security Report

**Date:** 2026-12-23  
**Scope:** Website Portfolio, Portfolio Image Management, Public Routes, WhatsApp Share Generator, Project Handovers & Brand Polishing  
**Status:** Verified via Code Audit, Unit Tests, Live TiDB Integration Tests & Static Bundle Scan

---

## 1. Threat Model & Security Boundaries

Phase 7 introduces FEDONIX's first public-facing routes (`/work`, `/work/[slug]`, `/s/[token]`) alongside internal handover and Cloudinary portfolio image workflows. The primary security boundary separates **approved public snapshot tables** (`portfolio_projects`, `portfolio_images`, `portfolio_shares`, `portfolio_share_items`) from **internal operational data** (`clients`, `projects`, `credentials`, `credential_fields`, `project_handovers`, `handover_items`, finance tables, and `audit_logs`).

---

## 2. Authentication, Authorization & Governance

- **Internal routes & actions:** Every internal query, Server Action, and API route (`/api/portfolio/images/*`) enforces `requireMemberAccess()` / `requirePageUser()`.
- **Equal 6-user access:** All 6 active accounts (`1 SUPER_ADMIN` + `5 MEMBER`) retain equal operational access to portfolio, share generation, and handover operations.
- **Super Admin governance:** Unchanged (`assertSuperAdmin` remains restricted to user/settings/vault key operations).

---

## 3. Portfolio Public-Data Isolation & Route Allowlist

- **Dedicated public query module:** `src/server/queries/portfolio-public.ts` imports only `portfolioProjects`, `portfolioImages`, `portfolioShares`, and `portfolioShareItems`. It never imports `clients`, `projects`, `credentials`, `credentialFields`, finance tables, handover tables, `auditLogs`, `users`, or auth modules.
- **Explicit column selection & DTOs:** Every public query selects explicit columns and maps to `PublicPortfolioSummaryDto`, `PublicPortfolioDetailDto`, or `PublicSharePageDto` — omitting internal `publicId`s, `projectId`s, `cloudinaryPublicId`s, `tokenHash`, and internal share `label`s.
- **Publish & approval gate:** Public queries require `status = 'PUBLISHED'` AND `clientApprovalConfirmed = true` AND `portfolio_images.status = 'ACTIVE'`. Published entries cannot be edited directly (must be unpublished to `DRAFT`, which clears approval and requires preview + fresh approval before republishing).
- **Exact `proxy.ts` allowlist:** `isExactPublicRoute` permits only `/work`, single-segment lowercase `/work/[slug]`, and exact 43-character base64url `/s/[token]` (plus `/login`, `/api/auth/login`, `/api/auth/logout`, `/api/health`). Nested or malformed paths redirect to `/login`.
- **Cache invalidation:** Public pages use `export const dynamic = "force-dynamic"` alongside `revalidatePath("/work")` / `revalidatePath("/work/[slug]")` on mutations so unpublishing or archiving takes effect immediately.

---

## 4. Share-Token Security

- **Cryptographic tokens:** `generateShareToken()` generates 256-bit (`crypto.randomBytes(32).toString("base64url")`) tokens. Only the SHA-256 hex digest (`token_hash`) is persisted in `portfolio_shares`.
- **One-time display:** Raw share URLs are returned only at creation or regeneration, built strictly from `getPublicSiteUrl()` (`PUBLIC_SITE_URL` bare `https://` origin in production; never derived from request `Host` or `Origin`).
- **Revocation & expiry:** `getPublicShareByToken` enforces `revokedAt IS NULL` and `(expiresAt IS NULL OR expiresAt > NOW())`, returning `null` (HTTP 404) for invalid, revoked, expired, or 0-live-item shares.
- **Headers:** `proxy.ts` attaches `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow` on `/s/[token]`.
- **No recipient persistence:** Recipient names and WhatsApp numbers exist only in browser state for `wa.me` link construction and are never sent to or stored in the database or audit logs.
- **Rate limiting:** Share creation/regeneration is rate-limited to 30 operations per 15 minutes per user (`429 RATE_LIMITED`).

---

## 5. Credential-Reference & Handover Security

- **No secret retrieval:** `src/server/queries/handovers.ts` and `src/server/services/handovers.ts` never import or query `credentialFields`.
- **Reference-only integration:** `handover_items.credential_id` stores a foreign key reference to `credentials.id`, displaying only `credentialCode`, `name`, `platform`, `category`, `loginUrl`, `status`, and a deep link to `/credentials/[publicId]`. No reveal, copy, or decryption endpoints exist in handovers.
- **Same-project / client validation:** `addHandoverItemService` rejects archived credentials and credentials belonging to other projects/clients.
- **Print summary isolation:** `toHandoverPrintSummary` excludes `handoverNotes`, client contacts, financial data, and all secret values.
- **Secret-pattern heuristic:** `looksLikeSecret` rejects common secret patterns in handover text fields. *Note: Treated strictly as a non-exhaustive heuristic alongside UI warnings, not a complete DLP guarantee.*

---

## 6. Cloudinary Upload & Deletion Security

- **Folder & format isolation:** Portfolio images upload to `<folderPrefix>/portfolio/<portfolioPublicId>/<ulid>` (JPG/JPEG/PNG/WEBP only, max 5 MB, max 12 images/entry), isolated from `<folderPrefix>/receipts/...`.
- **Signed grants:** `POST /api/portfolio/images/sign` issues a 15-minute HMAC-SHA256 `uploadGrantToken` bound to `actorUserId`, `portfolioPublicId`, and `cloudinaryPublicId` (CSRF-checked, rate-limited). `POST /api/portfolio/images` verifies the grant, actor, portfolio, format, size, and `https://res.cloudinary.com/<cloudName>/image/upload/...` URL before persisting.
- **Two-phase deletion & published lock:** `DELETE /api/portfolio/images/[publicId]` uses `ACTIVE -> DELETING -> DELETED / DELETE_FAILED` with retry reconciliation. `PUBLISHED` and `ARCHIVED` entries (and archived projects) block image mutations.

---

## 7. Audit Logging & Client Bundle Scan

- **Fail-closed audit:** All Phase 7 mutations write `audit_logs` inside the DB transaction (`buildSafePhase7AuditMetadata`), excluding raw share tokens, token hashes, share URLs, recipient numbers, Cloudinary URLs/public IDs, note bodies, and credential secrets.
- **Static client bundle scan:** Scanned **57** chunks in `.next/static/**/*.js`:
  - Live secret values (`CLOUDINARY_API_SECRET`, `CLOUDINARY_API_KEY`, `SESSION_SECRET`, `CREDENTIAL_MASTER_KEY_V1`, `DATABASE_URL`): **0 matches**.
  - Phase 7 server-only symbols (`portfolio_projects`, `portfolio_images`, `portfolio_shares`, `project_handovers`, `handover_items`, `credential_fields`, `writeAuditLog`, `hashShareToken`, `tokenHash`, `generateShareToken`, `createPortfolioUploadGrantToken`, `destroyCloudinaryAsset`, `drizzle-orm`, `mysql2`): **0 matches**.
  - *Existing non-secret UI strings:* `CREDENTIAL_MASTER_KEY` and `DATABASE_URL` appear only as static Phase 1/3 settings help labels.

---

## 8. Residual Risks & Production Requirements

1. **Public Cloudinary CDN URLs:** Portfolio images are intentionally public by URL once uploaded; unpublished draft images have unguessable ULID paths and are not linked publicly until published.
2. **Forwardable capability links:** Recipients of `/s/[token]` links can forward them; revocation and expiry are the mitigating controls.
3. **Plaintext-at-rest handover notes:** Hosting/DNS/handover notes are stored as standard internal database text; operators must store all secrets exclusively in the Credential Vault.
4. **Production prerequisites:** `PUBLIC_SITE_URL` (bare `https://`), `CREDENTIAL_MASTER_KEY_V1` (escrowed & recovery-tested), and `SESSION_SECRET` must be provisioned before production deployment.
