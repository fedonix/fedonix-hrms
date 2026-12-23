# FEDONIX HRMS — Phase 6 Completion Report
## Receipt & Attachment Management (Cloudinary Signed Direct Upload)

**Date:** 2026-12-23  
**Repository:** `D:\Ekodrx 2.0\FEDONIX\fedonixHRMS`  
**Status:** Implemented, Live TiDB Verified, Built & Audited

---

## 1. Executive Summary

Phase 6 implements complete, secure, multi-attachment receipt management powered by the existing Cloudinary integration across all five financial transaction modules:

1. **Project Payments** (`PROJECT_PAYMENT`)
2. **Project Expenses** (`PROJECT_EXPENSE`)
3. **Company Operating Expenses** (`COMPANY_EXPENSE`)
4. **Other Company Income** (`OTHER_INCOME`)
5. **Salary Payments** (`SALARY_PAYMENT`)

All existing Phase 1–5 tables, receipt columns (`receipt_url`, `receipt_public_id`), financial calculations, ledger synchronization, six-user access permissions (`1 SUPER_ADMIN` + `5 MEMBER`), and live company opening balance records (`LDG-000001`–`LDG-000003`) were preserved untouched.

---

## 2. Database Migration & Schema Changes

### Additive Migration: `src/db/migrations/0005_phase6_receipt_attachments.sql`
- **Previous migrations untouched:** `0000`–`0004` preserved verbatim.
- **New table:** `financial_attachments` (table #23 in app schema; **24 total tables** in live TiDB including `__drizzle_migrations`, **6 applied migrations**).
- **Columns:**
  - `id` (`BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY`)
  - `public_id` (`CHAR(26) UNIQUE` — ULID external identifier)
  - `transaction_type` (`ENUM('PROJECT_PAYMENT','PROJECT_EXPENSE','COMPANY_EXPENSE','OTHER_INCOME','SALARY_PAYMENT')`)
  - `transaction_id` (`BIGINT UNSIGNED NOT NULL`)
  - `transaction_public_id` (`CHAR(26) NOT NULL`)
  - `project_public_id` (`CHAR(26) NULL`)
  - `original_filename` (`VARCHAR(255) NOT NULL`)
  - `cloudinary_public_id` (`VARCHAR(255) UNIQUE NOT NULL`)
  - `secure_url` (`VARCHAR(512) NOT NULL`)
  - `resource_type` (`ENUM('image','raw') NOT NULL`)
  - `file_format` (`VARCHAR(16) NOT NULL`)
  - `mime_type` (`VARCHAR(64) NOT NULL`)
  - `file_size_bytes` (`INT UNSIGNED NOT NULL`)
  - `uploaded_by_user_id` (`BIGINT UNSIGNED NULL`, FK -> `users.id ON DELETE SET NULL`)
  - `uploaded_at` (`TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`)
  - `status` (`ENUM('ACTIVE','DELETING','DELETE_FAILED','DELETED') DEFAULT 'ACTIVE'`)
  - `deleted_at`, `deleted_by_user_id`, `delete_reason`, `delete_error`, `delete_attempts`, `last_delete_attempt_at`
- **Indexes:**
  - `uq_fin_attachments_public_id`
  - `uq_fin_attachments_cloud_pid`
  - `idx_fin_attachments_tx_status`
  - `idx_fin_attachments_tx_pub_status`
  - `idx_fin_attachments_status_uploaded`
- **Migration Verification:** Applied cleanly to live TiDB Cloud (`fedonix_hrms`) via `pnpm db:migrate` and immediately re-run to verify idempotency. All identifiers verified `<= 64` characters with zero TiDB-incompatible DDL.

---

## 3. Files Created & Modified

### Created Files
- `src/db/migrations/0005_phase6_receipt_attachments.sql` (plus Drizzle snapshot/journal metadata)
- `src/lib/validators/attachments.ts` — Zod schemas, filename sanitizer, file size formatter, MIME-to-resource-type mapper
- `src/server/services/attachments.ts` — Transaction ownership/archive resolver, per-user rate limiter, `signReceiptUploadService`, `finalizeReceiptAttachmentService`, two-phase `deleteReceiptAttachmentService`
- `src/server/queries/attachments.ts` — `listAttachmentsForTransaction`, batch `getAttachmentCountsByTransactionIds`, strict `getAttachmentForFileDelivery`
- `src/app/api/attachments/sign/route.ts` — `POST` signed upload authorization + bound upload grant token
- `src/app/api/attachments/route.ts` — `GET` attachment listing & `POST` finalize persistence
- `src/app/api/attachments/[publicId]/route.ts` — `DELETE` two-phase deletion & retry reconciliation
- `src/app/api/attachments/[publicId]/file/route.ts` — `GET` authenticated inline preview / download proxy
- `src/lib/client/receipt-upload.ts` — Browser client validation + 3-step direct-to-Cloudinary XHR upload with live progress
- `src/components/attachments/ReceiptDropzoneInput.tsx` — Multi-file drag-and-drop receipt picker for creation forms
- `src/components/attachments/ReceiptAttachmentsModal.tsx` — Shared receipt management modal (upload, progress, error/retry, inline image & PDF preview, open/download, deletion confirmation, `DELETE_FAILED` retry cleanup, archived read-only notice, legacy receipt display)
- `tests/migrations-phase6.test.ts`
- `tests/attachments-phase6.test.ts`
- `tests/phase6-tidb-integration.test.ts`

### Modified Files
- `src/lib/env.ts` — Added `CLOUDINARY_SIGNATURE_ALGORITHM` (`sha256` default, `sha1` supported) and configurable `RECEIPT_MAX_FILE_SIZE_MB` (default `10`, range `1..25`)
- `src/lib/constants/enums.ts` — Added attachment transaction types, resource types, statuses, MIME allowlist (`PDF`, `JPG`, `JPEG`, `PNG`, `WEBP`), and 10 MB default cap
- `src/db/schema/index.ts` — Added `financialAttachments` Drizzle table definition
- `src/server/audit/index.ts` — Added `RECEIPT_ATTACHMENT_UPLOADED`, `RECEIPT_ATTACHMENT_DELETED`, `RECEIPT_ATTACHMENT_DELETE_FAILED`, `RECEIPT_UPLOAD_RATE_LIMITED`, and allowlisted `buildSafeAttachmentAuditMetadata()`
- `src/server/cloudinary.ts` — Extended with `createReceiptUploadSignature`, `createUploadGrantToken`, `verifyUploadGrantToken`, `isValidSignedReceiptUrl`, and `destroyCloudinaryAsset` (preserving Phase 1 exports backward-compatible)
- `src/app/api/uploads/cloudinary/sign/route.ts` — Added per-user sliding-window rate limiting
- `src/server/queries/finance.ts`, `src/server/queries/company-finance.ts`, `src/server/queries/salaries.ts`, `src/server/queries/employees.ts` — Added batched `attachmentCount` (zero N+1 queries)
- `src/components/finance/AddPaymentModal.tsx`, `src/components/finance/AddExpenseModal.tsx`, `src/components/finance/ProjectPaymentsSection.tsx`, `src/components/finance/ProjectExpensesSection.tsx`, `src/components/finance/ProjectFinanceClient.tsx` — Integrated upload dropzone & receipt management modal
- `src/components/company-finance/CompanyExpensesClient.tsx`, `src/components/company-finance/CompanyIncomeClient.tsx` — Integrated upload dropzone & receipt management modal
- `src/components/salaries/SalariesWorkspaceClient.tsx`, `src/components/employees/EmployeeDetailClient.tsx` — Integrated upload dropzone & receipt management modal for salary disbursements
- `src/app/(dashboard)/audit/page.tsx` — Added badge styling for `RECEIPT_ATTACHMENT_*` audit actions
- `tests/phase5-tidb-integration.test.ts` — Hardened cleanup & assertions to preserve pre-existing live company opening balances non-destructively

---

## 4. Upload & Deletion Workflows

### Direct Signed Upload Flow (3 Steps)
1. **Authorize (`POST /api/attachments/sign`):** Validates authentication (`requireMemberAccess()`), CSRF origin, per-user rate limit (`40 / 15 min`), file MIME (`PDF`, `JPG`, `JPEG`, `PNG`, `WEBP`), file size (`<= RECEIPT_MAX_FILE_SIZE_MB`, default 10 MB), transaction existence, and non-archived project status. Generates a server-controlled ULID `attachmentPublicId`, deterministic unpredictable `cloudinaryPublicId` (`<prefix>/receipts/<tx_type>/<ulid>[.pdf]`), Cloudinary signature (`image/upload` for images, `raw/upload` for PDFs), and a 15-minute HMAC-SHA256 `uploadGrantToken`.
2. **Direct Browser Upload:** Browser uploads directly to `api.cloudinary.com` using XHR `FormData` with real-time upload progress (`0–92%`). `CLOUDINARY_API_SECRET` never leaves the server.
3. **Finalize (`POST /api/attachments`):** Verifies `uploadGrantToken` signature, expiry, `actorUserId` binding, `resourceType`, `bytes <= maxFileSizeBytes`, and strict `secureUrl` prefix + `public_id` match. Inside a TiDB transaction, re-checks transaction existence and non-archived state, inserts `financial_attachments`, and writes `RECEIPT_ATTACHMENT_UPLOADED` atomically (fail-closed rollback on audit error).

### Two-Phase Safe Deletion & Reconciliation Flow
1. **Phase 1 (Lock & Transition):** Locks `financial_attachments` row `FOR UPDATE`, enforces strict `(attachmentPublicId, transactionType, transactionPublicId)` ownership and non-archived state, transitions status to `DELETING`, increments `delete_attempts`, and stores `delete_reason`.
2. **Phase 2 (Cloudinary Destroy):** Calls signed Cloudinary `destroy` (`invalidate=true`) outside the DB lock. Treats `"ok"` and `"not found"` as idempotent success.
3. **Phase 3 (Reconcile & Audit):**
   - On Cloudinary success: marks `DELETED` + writes fail-closed `RECEIPT_ATTACHMENT_DELETED` audit entry. (If the final DB/audit commit throws, safely falls back to `DELETE_FAILED` so rows never hang in `DELETING`.)
   - On Cloudinary failure: marks `DELETE_FAILED` with sanitized `delete_error`, writes `RECEIPT_ATTACHMENT_DELETE_FAILED` audit entry, and returns HTTP `502` so the UI surfaces a **Retry Cleanup** action rather than silently losing sync.
- **Voided & Archived Preservation:** Voiding or archiving a transaction **never** deletes Cloudinary assets. Archived projects block uploads and deletions (`409 ARCHIVED_READ_ONLY`) while preserving viewing and downloading of historical receipts.

---

## 5. Cloudinary Configuration Requirements

Required server-only environment variables (already verified present in `.env.local`):
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLOUDINARY_UPLOAD_FOLDER_PREFIX` (optional, defaults to `fedonix`; currently configured as `fedonix-hrms`)
- `CLOUDINARY_SIGNATURE_ALGORITHM` (optional: `sha256` default or `sha1`)
- `RECEIPT_MAX_FILE_SIZE_MB` (optional integer `1–25`, defaults to `10`)

---

## 6. Automated vs. Manual Verification Matrix

### Automated Verification — Passed
| Check | Command / Tool | Result |
| :--- | :--- | :--- |
| TypeScript strict check | `pnpm typecheck` | **PASS** (0 errors) |
| ESLint check | `pnpm lint` | **PASS** (0 errors, 0 warnings) |
| Default unit & route suite | `pnpm test` | **PASS** (21 files passed, 5 TiDB suites skipped; 102 passed) |
| Full live TiDB integration suite (Phases 1–6) | `RUN_TIDB_INTEGRATION_TESTS=true pnpm test` | **PASS** (**26/26 files, 114/114 tests passed**) |
| Production build | `pnpm build` | **PASS** (39 routes + Proxy; compiled in 6.8s) |
| Migration idempotency & post-test TiDB check | `pnpm db:migrate` (x2) + table count audit | **PASS** (24 tables, 6 migrations, zero QA residue, 3 user opening balances intact) |
| Client bundle secret & Cloudinary leak scan | Static scan across 45 `.next/static/**/*.js` chunks | **PASS** (0 live secret/config values, 0 `CLOUDINARY_API_*` names, 0 DB/server modules) |
| Live HTTP security probes (`127.0.0.1:3106`) | Probe script against built production server | **PASS** (`401` on all unauth `/api/attachments*`, `403` on cross-origin CSRF, `Cache-Control: no-store, private`) |
| Unauthenticated Redirect & Responsive Browser QA | Isolated browser at `375x812`, `768x1024`, `1440x900` | **PASS** (4/4 finance routes `307 -> /login`, zero overflow, zero JS console errors) |

### Manual Operator Verification — Pending
The following live authenticated checks were **not** executed automatically (to avoid entering fabricated production financial transactions or credentials) and remain for the operator:
1. **Live Authenticated Cloudinary Upload Walkthrough:** Sign in as an internal user, upload a real JPG/PNG/WEBP image and a real PDF receipt on a real transaction, confirm Cloudinary accepts the SHA-256 signature (if your Cloudinary account is configured for SHA-1 only, set `CLOUDINARY_SIGNATURE_ALGORITHM=sha1` in `.env.local`), verify inline image & PDF preview, Open/Download, and test receipt deletion + audit log entry in `/audit`.
2. **Authenticated Responsive UI Inspection:** Verify the Receipt Attachments modal and creation form dropzones inside an authenticated session at `375px`, `768px`, and `1440px`.

---

## 7. Known Limitations

- **Orphaned Cloudinary Asset on Abandoned Upload:** If a user uploads a file directly to Cloudinary and closes the browser tab before Step 3 (`POST /api/attachments`) completes, the unlinked Cloudinary asset has no DB row and will remain in `<folderPrefix>/receipts/...` until periodic Cloudinary cleanup.
- **Mobile Browser Embedded PDF Support:** Some mobile browsers (notably iOS Safari) do not render multi-page PDFs inside `<iframe>` elements; the inline PDF preview includes direct **Open in new tab** and **Download PDF** actions as a seamless fallback.
- **Benign `/favicon.ico` 404:** Pre-existing Phase 1 carryover pending `src/app/icon.png` brand asset supply.
