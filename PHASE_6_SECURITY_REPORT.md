# FEDONIX HRMS — Phase 6 Security Audit Report
## Receipt & Attachment Management

**Date:** 2026-12-23  
**Scope:** Signed Cloudinary uploads, attachment metadata persistence, authenticated file proxy, two-phase deletion reconciliation, audit logging, and client bundle hygiene.

---

## 1. Threat Model & Implemented Controls

| Threat / Attack Vector | Control Implemented | Verification |
| :--- | :--- | :--- |
| **Cloudinary API Secret / Config Exposure** | `CLOUDINARY_API_SECRET`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_CLOUD_NAME` are read strictly inside server-only `src/lib/env.ts` (guards `typeof window !== "undefined"`). Direct upload responses return only ephemeral per-upload signatures and public parameters (`apiKey`, `uploadUrl`, `timestamp`, `publicId`, `signature`). | Automated unit test (`tests/attachments-phase6.test.ts`) + static scan across all 45 `.next/static/**/*.js` chunks confirmed **0 live secret/config values** in client bundles. |
| **Unauthenticated Upload / View / Delete** | All four endpoints (`/api/attachments/sign`, `/api/attachments`, `/api/attachments/[publicId]`, `/api/attachments/[publicId]/file`) invoke `requireMemberAccess()` first and return HTTP `401` with `Cache-Control: no-store, no-cache, must-revalidate, private`. | Unit route tests + live production server HTTP probes (`127.0.0.1:3106`). |
| **Cross-Site Request Forgery (CSRF)** | All state-changing endpoints (`POST /api/attachments/sign`, `POST /api/attachments`, `DELETE /api/attachments/[publicId]`) enforce `verifyCsrfOrigin(request)` and return `403` on cross-origin requests. | Unit route tests + live production HTTP `403` probe with `Origin: https://evil.example.com`. |
| **Client-Supplied `public_id` or Arbitrary URL Injection** | Server generates unpredictable ULID `attachmentPublicId` and deterministic `cloudinaryPublicId = <prefix>/receipts/<txSlug>/<ulid>[.pdf]`, locks it inside the Cloudinary signature (`overwrite=false`, `unique_filename=false`), and binds it inside an HMAC-SHA256 `uploadGrantToken` (15-min TTL, timing-safe comparison). Finalize rejects forged/expired tokens and verifies `isValidSignedReceiptUrl()` matches configured `cloudName`, `resourceType`, and exact `cloudinaryPublicId` with zero query/fragment smuggling or `..` traversal. | Unit tests (`tests/attachments-phase6.test.ts`) covering forged tokens, expired tokens, wrong secret, injected `public_id`, wrong cloud name, and query string smuggling. |
| **Cross-Transaction & Cross-User IDOR** | 1. Grant token binds `actorUserId` — finalizing another user's grant token returns `403 FORBIDDEN_UPLOAD_GRANT`.<br>2. Listing, file streaming (`GET /api/attachments/[publicId]/file`), and deletion (`DELETE /api/attachments/[publicId]`) strictly verify `(publicId, transactionType, transactionPublicId)` tuple match; mismatched requests return `404`. | Live TiDB integration tests (`tests/phase6-tidb-integration.test.ts`). |
| **File Type & Oversized Upload Abuse** | Dual client + server validation restricts uploads to `application/pdf`, `image/jpeg`, `image/png`, and `image/webp` (`<= RECEIPT_MAX_FILE_SIZE_MB`, default `10 MB`, `> 0` bytes). Images enforce Cloudinary `allowed_formats: jpg,jpeg,png,webp`. Disallowed formats (`svg`, `html`, `js`, `zip`, `exe`) rejected with `400`. | Unit validator tests (`tests/attachments-phase6.test.ts`). |
| **Upload Signing Abuse / DoS** | Per-user sliding-window rate limit (`40` signed upload requests per `15` minutes, backed by `audit_logs` for TiDB/serverless compatibility) enforced on both `/api/attachments/sign` and legacy `/api/uploads/cloudinary/sign`, emitting `RECEIPT_UPLOAD_RATE_LIMITED` + HTTP `429`. | Code inspection + unit/integration test coverage. |
| **SSRF / Unsafe File Proxy Delivery** | `GET /api/attachments/[publicId]/file` only fetches stored `ACTIVE` DB records after verifying `https://res.cloudinary.com/<configuredCloudName>/...`, streams with `Content-Type: <storedMimeType>`, sanitized `Content-Disposition` (RFC 5987 + ASCII fallback stripping CR/LF/quotes), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Cache-Control: no-store, private`. | Route implementation + unauth `401` probe + TiDB delivery test confirming `DELETE_FAILED` and IDOR targets return `null`/`404`. |
| **Audit Trail Integrity & Secret Scrubbing** | `buildSafeAttachmentAuditMetadata()` allowlists only non-sensitive metadata (`attachmentPublicId`, `transactionType`, `transactionPublicId`, `originalFilename`, `fileFormat`, `fileSizeBytes`, `resourceType`, `deleteReason`, `deleteAttempts`, `errorSummary`) — never storing `secureUrl`, `cloudinaryPublicId`, `apiKey`, `apiSecret`, or `signature`. Upload finalization and deletion write audit logs transactionally (fail-closed rollback on audit failure). | Unit scrubbing test + live TiDB fail-closed rollback test (`failAuditForTest: true`) + audit JSON assertion confirming zero `res.cloudinary.com`, `apiKey`, or `apiSecret` leakage. |
| **Database / Storage Divergence on Deletion** | Two-phase state machine (`ACTIVE -> DELETING -> DELETED` or `DELETE_FAILED`) with `FOR UPDATE` row locking prevents concurrent double-deletes and never silently drops DB records when Cloudinary `destroy` fails (`502` + `DELETE_FAILED` + retry reconciliation). Voiding/archiving transactions never auto-delete Cloudinary assets. | Live TiDB integration test simulating Cloudinary `503` failure -> `DELETE_FAILED` (`deleteAttempts=1`) -> retry -> `DELETED` (`deleteAttempts=2`). |
| **Archived Record Tampering** | For `PROJECT_PAYMENT` and `PROJECT_EXPENSE`, parent `projects.is_archived` is enforced on sign, finalize, and delete (`409 ARCHIVED_READ_ONLY`) while preserving read-only viewing and downloading of historical receipts. | Live TiDB integration test archiving a completed project, confirming upload & delete return `409` while listing & file delivery succeed. |

---

## 2. Static Client Bundle Scan Results

Scanned **45** compiled JavaScript chunks in `.next/static/**/*.js` after `pnpm build`:

- Live `CLOUDINARY_API_SECRET` value: **0 matches**
- Live `CLOUDINARY_API_KEY` value: **0 matches**
- Live `CLOUDINARY_CLOUD_NAME` value: **0 matches**
- Live `DATABASE_URL` / `SESSION_SECRET` / `CREDENTIAL_ENCRYPTION_KEY` values: **0 matches**
- Server-only symbols (`drizzle-orm`, `mysql2`, `financial_attachments`, `destroyCloudinaryAsset`, `createUploadGrantToken`, `computeCloudinarySignature`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_API_KEY`, `CLOUDINARY_CLOUD_NAME`): **0 matches**
- *Note:* The static hostname string `"res.cloudinary.com"` appears in shared Zod validation schema chunks (`src/lib/validators/attachments.ts`) used to validate HTTPS URLs, and `"DATABASE_URL"` appears in existing Phase 1 settings help copy; neither contains any environment value, account identifier, or credential.

---

## 3. Six-User Access Model Verification

- Preserved all 6 existing accounts (`1 SUPER_ADMIN` + `5 MEMBER`) with equal operational access to upload, view, download, and delete receipts across all 5 financial transaction types.
- Project assignments do **not** restrict financial receipt access.
- Super Admin-only governance controls remain unchanged.

---

## 4. Residual Risks & Operator Recommendations

1. **Confirm Cloudinary Account Signature Algorithm:** Verify during first manual live upload whether your Cloudinary cloud accepts `SHA-256` (default); if Cloudinary returns an invalid signature error on an older account configuration, set `CLOUDINARY_SIGNATURE_ALGORITHM=sha1` in `.env.local` and production environment variables.
2. **Cloudinary Delivery Access Control:** Uploaded assets reside at unguessable ULID paths under `<folderPrefix>/receipts/...` and are proxied to users via `/api/attachments/[publicId]/file` so raw Cloudinary URLs are not exposed in normal UI flows. For stricter zero-public-URL storage in future hardening, authenticated Cloudinary delivery (`type: "authenticated"`) can be enabled later.
3. **Production Deployment Checklist:** Ensure `SESSION_SECRET` (>= 32 chars), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are provisioned in production secrets management before deploying Phase 6.
