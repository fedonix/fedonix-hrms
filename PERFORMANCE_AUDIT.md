# FEDONIX HRMS — Performance Audit (Stage 0)

**Status:** Stage 0 Inspection & Planning Only  
**Target:** Eliminate TiDB Cloud round-trip amplification, redundant auth queries, excessive revalidation, and heavy client bundles without weakening auth, audit integrity, or financial consistency.

---

## 1. Root Causes of Slowness Observed in the Current Codebase

### 1.1 Repeated Authentication & Session Queries (6x–10x per Page Load)
- `src/server/auth/guards.ts` (`getCurrentUser()`) is **not wrapped in React `cache()`**.
- Every Server Component layout (`(dashboard)/layout.tsx`, `projects/[publicId]/layout.tsx`), page (`page.tsx`), AND every server query (`requireMemberAccess()` inside `src/server/queries/*.ts`) independently calls `getCurrentUser()` -> `validateSessionToken()`.
- **Example (`src/app/(dashboard)/page.tsx`):** `DashboardLayout` calls `requirePageUser()` (1), `DashboardPage` calls `requirePageUser()` (2), then `Promise.all([getCompanyCashPosition(), getFoundationSystemStatus(), getPhase2DashboardMetrics(), getPhase7DashboardCounts()])` each call `requireMemberAccess()` (3, 4, 5, 6) — executing **6 separate `sessions INNER JOIN users` queries** against TiDB Cloud on a single page load!
- **Example (`src/app/(dashboard)/projects/[publicId]/credentials/page.tsx`):** `DashboardLayout` (1) + `ProjectWorkspaceLayout` (2 + `getProjectHeaderByPublicId` (3)) + `ProjectCredentialsPage` (4 + `getProjectHeaderByPublicId` (5) + 6 parallel queries each calling `requireMemberAccess()` (6–11)) = **11 auth queries** on one navigation!

### 1.2 TiDB Cloud Latency + Small Connection Pool (`DATABASE_POOL_LIMIT=5`)
- `.env.local` connects to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000` over TLS. Each network round-trip has cloud WAN latency.
- `src/db/index.ts` configures `connectionLimit: 5`, `maxIdle: 2`, `queueLimit: 20`.
- When a single page fires 10–15 parallel queries (e.g., 11 auth queries + 6–8 data queries), requests **queue behind the 5-connection limit**, multiplying total page latency.

### 1.3 Write-on-Read & Heavy Queries in `company-finance.ts`
- `src/server/queries/company-finance.ts` (`ensureBootstrapReady()`) runs `SELECT id FROM financial_accounts LIMIT 1` and conditionally invokes `syncDefaultAccountsAndHistoricalLedgerService()` during read requests.
- `listProjects()` and `listCredentials()` run sequential pre-queries (e.g., `assignedUserRows` -> `matchingProjectIds`) before running `Promise.all([count, archiveCounts, rows])` and then additional queries for `assignees` and `activity`.
- `getProjectFinanceWorkspace()` and `listCompanyExpensesWorkspace()` also call `getAttachmentCountsByTransactionIds()` as an extra query.

### 1.4 Excessive `revalidatePath()` Invalidation
- In `src/server/actions/company-finance.ts`, `revalidateCompanyFinancePaths()` invalidates **9 routes** (`/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/reports`, `/finance/projects`, `/settings`, `/audit`, `/`) on every single mutation.
- In `src/server/actions/projects.ts`, mutations invalidate 6–8 routes including `"/"`.
- In `src/server/actions/finance.ts` and `salaries.ts`, mutations invalidate 6–9 routes.
- This forces Next.js to re-render multiple server trees and discard client router cache across the entire app when a user edits a single field.

### 1.5 Unnecessary `loading.tsx` Boundaries & Full-Page Refreshes
- There are **19 `loading.tsx` files** under `src/app/(dashboard)/`. Any route transition or server-triggered refresh flashes a full-page skeleton, making interactions feel sluggish.
- Editing a single project custom field or credential field should update local client state / targeted route data instead of triggering a full-route loading screen.

### 1.6 Massive Monolithic `"use client"` Components
Largest client components in `src/components/`:
- `company-finance/CashRegisterClient.tsx` — **1,449 lines**
- `salaries/SalariesWorkspaceClient.tsx` — **1,381 lines**
- `handovers/HandoverWorkspaceClient.tsx` — **1,122 lines**
- `credentials/CredentialFormModal.tsx` — **1,092 lines**
- `projects/ProjectDetailClient.tsx` — **1,076 lines**
- `company-finance/CompanyExpensesClient.tsx` — **964 lines**
- `company-finance/CompanyIncomeClient.tsx` — **924 lines**
- `attachments/ReceiptAttachmentsModal.tsx` — **838 lines**
- Plus 12 more client components between 550 and 790 lines.
Large client bundles increase hydration cost and JS parse/execution time on every navigation.

### 1.7 Credential Loading & Rate-Limit Query Overhead
- `accessCredentialFieldSecretService` (`src/server/services/credentials.ts`) runs a `COUNT(*)` query over `audit_logs` on every single reveal/copy for rate limiting, then unwraps a DEK with KEK, decrypts the field, and writes an `audit_logs` row.
- `getCredentialDetail` loads `users` (3x actor joins), `clients`, `projects`, `credential_fields`, and `audit_logs`.

### 1.8 Audit Logging Overhead
- Every mutation and every secret reveal/copy writes synchronously to `audit_logs` inside the request path. While `audit_logs` must remain transactional for financial/security integrity, simplifying metadata builders and removing unnecessary `HANDOVER_*`, `PORTFOLIO_*`, `ATTACHMENT_*`, and `CLIENT_*` events reduces write volume.

---

## 2. Specific Performance Recommendations

| Area | Concrete Change | Expected Impact |
| :--- | :--- | :--- |
| **Per-Request Auth Deduplication** | Wrap `getCurrentUser()` in React `cache()` (`import { cache } from "react"`). Auth runs **at most 1x per HTTP request** across layouts, pages, and queries. | Eliminates 5–10 DB round-trips per page load. |
| **Database Connection Pool** | Keep `connectionLimit: 5–10` (within TiDB Cloud serverless limits) and `maxIdle: 5` so warm connections stay ready without TLS handshake overhead. | Eliminates pool queueing & repeated TLS handshakes. |
| **Lean Page Queries** | Load only data needed by the active screen in **1–3 parallel queries** (`Promise.all`). Remove `clients`, `project_assignments`, `financial_attachments`, and `audit_logs` joins from list/overview pages. | Cuts query count per page from ~15 to 1–3. |
| **Targeted Updates & Optimistic UI** | Replace broad `revalidatePath("/")` + 8-path invalidations with targeted `revalidatePath` (only the mutated resource) or Route Handler JSON responses that update local React state immediately (e.g., inline custom fields, credential fields). | Saving one field feels instant; no full-page flash. |
| **One-Click Credential Copy** | Keep credential list lightweight; fetch/decrypt on-demand via a single fast `/api/credentials/[id]/fields/[fieldId]/reveal` (or `/copy`) endpoint with in-memory sliding-window rate limiting + async/lightweight audit log. | Sub-150ms reveal/copy after warm connection. |
| **Remove Excess `loading.tsx`** | Keep `loading.tsx` only at top-level `(dashboard)` or heavy list routes if needed; avoid nested tab `loading.tsx` skeletons that block tab switching. | Eliminates jarring skeleton flashes. |
| **Split Client Components** | Break monolithic 1,000+ line client components into small, focused islands (e.g., `CustomFieldsEditor`, `CredentialCard`, `PaymentModal`). Render static shells in Server Components. | Smaller client JS bundle and faster hydration. |
