# FEDONIX HRMS — Phase 4: Project Finance Architecture Plan

**Phase:** 4 — Project Finance (Stage 0 Architecture Planning)  
**Repository:** `fedonix-business-solutions` (Next.js `16.5.3` App Router, React `19.3.1`, TypeScript `5.9.3`, Drizzle ORM `0.45.4`, TiDB Cloud / MySQL 8.0, Tailwind CSS `4.3.5`)  
**Scope:** Strictly based on the actual codebase after Phase 1 (Foundation & Auth), Phase 2 (Clients & Projects), and Phase 3 (Credential Vault).

---

## 1. Existing Architecture Inspection Summary

A full read-only audit of the repository confirms the following actual baseline architecture:

### 1.1 Next.js App Router & Request Pipeline
- **Runtime & Routing:** Single Next.js `16.5.3` App Router monolith with `export const dynamic = "force-dynamic"` on authenticated dashboard routes. Dynamic `params` and `searchParams` are async `Promise<...>` values; `cookies()` and `headers()` are async.
- **Network Boundary (`src/proxy.ts`):** Uses Next.js 16 `proxy()` (not legacy `middleware.ts`) to redirect requests lacking the opaque session cookie (`fedonix_session` in dev, `__Host-fedonix_session` in prod) to `/login` and attaches `Cache-Control: no-store, no-cache, must-revalidate, private` to `/api/*`.
- **Layered Server Pattern:**
  1. **Route / Page Layer (`src/app/(dashboard)/**`):** Server Components call `await requirePageUser()`, parse `searchParams` with Zod, call server queries, and render Client Components.
  2. **Server Actions (`src/server/actions/*.ts`):** `"use server"` entrypoints call `requireMemberAccess()` (or `requireSuperAdmin()`), capture IP/User-Agent via `getRequestContextFromHeaders()`, delegate to service modules, and call `revalidatePath(...)`.
  3. **Service Layer (`src/server/services/*.ts`):** Purely testable domain logic accepting `(actor: ServiceActor, input: unknown, ctx: RequestContext)` and returning `ServiceResult<T>` (`ok`, `message`, `error`, `fieldErrors`, `data`).
  4. **Query Layer (`src/server/queries/*.ts`):** Read-only server queries enforcing `requireMemberAccess()` before querying TiDB via `getDb()`.
  5. **Client Bundle Isolation (`src/lib/constants/enums.ts`):** Pure enum constants are separated from `src/db/schema/index.ts` so zero Drizzle table metadata or server modules enter `.next/static/**/*.js`.

### 1.2 Existing Financial & Adjacent Structures Discovered

| Area | Current State in Repo | Phase 4 Reuse / Action |
| :--- | :--- | :--- |
| **`projects` table (`src/db/schema/index.ts`)** | **No `contract_amount_paise` or financial fields exist yet.** Only lifecycle, dates, client FK, description, notes, archive flags. | Add `contract_amount_paise BIGINT NOT NULL DEFAULT 0` to `projects` in `0003_phase4_project_finance.sql` (no duplicate finance table for contract value). |
| **Money utilities (`src/lib/validators/auth.ts`)** | `parseInrToPaise(amountInr)` and `formatPaiseToInr(paise)` already exist for `company_opening_balance` (`src/server/actions/admin.ts`, `src/app/(dashboard)/page.tsx`, `tests/foundation.test.ts`). | **Upgrade & extract** into canonical `src/lib/money.ts` using `BigInt`-safe integer math (fixing float division in `formatPaiseToInr` and large-integer overflow risk in `parseInrToPaise`), then re-export from `src/lib/validators/auth.ts` for full backward compatibility. |
| **Opening Balance (`system_settings`)** | Stored as `company_opening_balance` JSON (`amountPaise`, `countsAsRevenue: false`, `countsAsProjectIncome: false`). | Keep strictly isolated from Project Finance. Never include in project revenue, cash, or profit calculations. |
| **Audit Actions (`src/server/audit/index.ts`)** | `PAYMENT_CREATED`, `PAYMENT_VOIDED`, `EXPENSE_CREATED`, `EXPENSE_VOIDED` are **already reserved** in `AUDIT_ACTIONS`. | Reuse existing four constants and add `PROJECT_CONTRACT_UPDATED`. Add finance-safe metadata builder so `notes` text is never inadvertently leaked or broken by `SENSITIVE_KEY_PATTERN`. |
| **Project Workspace (`src/app/(dashboard)/projects/[publicId]/`)** | `layout.tsx` renders `<ProjectWorkspaceHeader />` + `{children}`. `ProjectWorkspaceHeader.tsx` defines `getProjectWorkspaceTabs(publicId)` with tabs for `overview` (`/projects/[id]`) and `credentials` (`/projects/[id]/credentials`). | **Safest integration point:** Add additive sub-route `/projects/[publicId]/finance/page.tsx` (+ `loading.tsx`) and append `{ id: "finance", label: "Finance", href: "/projects/[publicId]/finance" }` to `ProjectWorkspaceHeader.tsx`. Zero edits required to Phase 3 Credentials. |
| **Global Finance Route (`src/app/(dashboard)/finance/projects/page.tsx`)** | Currently renders `<ModulePlaceholder plannedPhase="Phase 4" />`. Sidebar item in `src/lib/navigation.ts` already points to `/finance/projects`. | Replace placeholder with a cross-project Project Finance directory summarizing all projects' contract, received, outstanding, expenses, cash, and profit, linking directly to each project's `/projects/[publicId]/finance` tab. |
| **Code Sequences (`src/server/codes/sequence.ts`)** | Concurrency-safe `code_sequences` table with `INSERT ... ON DUPLICATE KEY UPDATE` + `SELECT ... FOR UPDATE` + `runWithSequenceRetry()`. Used for `CL-0001`, `FDX-YYYY-001`, `CRD-0001`. | Reuse to generate sequential `PAY-0001` (`PAYMENT`) and `PEX-0001` (`PROJECT_EXPENSE`) ledger codes inside ledger creation transactions. |
| **Cloudinary Upload Signer (`src/server/cloudinary.ts` & `src/app/api/uploads/cloudinary/sign/route.ts`)** | Direct browser upload signer **already exists** for `purpose: "portfolio" | "receipt"`, enforcing CSRF, `requireMemberAccess()`, JPEG/PNG/WebP, 5 MB cap, `fedonix/receipts` folder, and `isValidCloudinaryAssetReference()`. CSP in `next.config.ts` already allows `api.cloudinary.com` and `res.cloudinary.com`. | Store optional `receipt_url` & `receipt_public_id` columns on both ledgers. Document SHA-256 vs SHA-1 signature verification and rate-limiting gap (Section 6) before turning on live uploads. |

---

## 2. Access Control & Security Model

Phase 4 preserves the exact six-account internal access model (`1 SUPER_ADMIN` + `5 MEMBER`):

1. **Equal Operational Finance Access:**
   - Every Project Finance Server Component (`requirePageUser()`), Server Query (`requireMemberAccess()`), and Server Action (`requireMemberAccess()`) grants identical read, record, contract-update, and void access to all six active internal accounts (`SUPER_ADMIN` and `MEMBER`).
   - **No Project Assignment Restriction:** `project_assignments` remains strictly an operational workload roster and is **never** queried to restrict finance visibility or mutations.
   - **Immediate Denial for Unauthenticated / Deactivated Accounts:** `requireMemberAccess()` executes **before** any database query (`401 UNAUTHORIZED`), preventing existence leakage of project or ledger IDs.
2. **IDOR & Relational Ownership Prevention:**
   - Clients never pass internal `BIGINT` primary keys (`id`)—only 26-character ULID `publicId` values.
   - Every ledger mutation (`voidProjectPayment`, `voidProjectExpense`) requires **both** `projectPublicId` and `paymentPublicId` (or `expensePublicId`) and asserts `ledgerRow.projectId === project.id` inside the transaction.
   - Clients never submit pre-calculated KPI totals (`totalReceived`, `outstanding`, `availableCash`, `profit`); all totals are computed exclusively on the server from active (`voided_at IS NULL`) database ledger rows.
3. **Archived Project Protection:**
   - Archived projects (`projects.is_archived = true`) remain **read-only** in the Finance tab (all historical KPIs, payments, and expenses remain visible), consistent with Phase 2 Overview and Phase 3 Archive rules.
   - Mutations (`updateProjectContractAmount`, `createProjectPayment`, `voidProjectPayment`, `createProjectExpense`, `voidProjectExpense`) reject archived projects server-side until restored.
4. **CSRF & Origin Safeguards:**
   - Next.js 16 Server Actions enforce built-in `Origin`/`Host` validation on all finance mutations.
   - Any Route Handler used by Phase 4 (e.g., `POST /api/uploads/cloudinary/sign` for optional receipt uploads) enforces `verifyCsrfOrigin(request)`, `application/json` Content-Type, `requireMemberAccess()`, and `Cache-Control: no-store`.
5. **Input Validation & XSS Safety:**
   - All inputs validated via Zod schemas in `src/lib/validators/finance.ts` (including strict Gregorian calendar dates via `isValidCalendarDate()` from `src/lib/dates.ts` and strict INR string validation via `src/lib/money.ts`).
   - Receipt URLs validated server-side via `isValidCloudinaryAssetReference(secureUrl, publicId, "receipt")` before storage; never trust arbitrary URLs.
   - Zero `dangerouslySetInnerHTML`; all currency values formatted safely as text.

---

## 3. Canonical Financial Formulas & Precision Architecture

### 3.1 Monetary Representation & `src/lib/money.ts`
All monetary values are stored in TiDB as signed `BIGINT` **integer paise** (`₹1.00 = 100 paise`).

- **Zero Floating-Point Arithmetic:**
  - `parseInrToPaise(input: string, options?: { allowZero?: boolean; maxPaise?: number }): number`
    - Accepts trimmed numeric strings with optional commas stripped **only** if explicitly allowed (recommended: reject ambiguous formatting or strip verified Indian/standard comma grouping strictly, default strict digits `^\d+(\.\d{1,2})?$`), rejects negative signs, leading/trailing garbage, whitespace-only, scientific notation (`1e5`), `NaN`, `Infinity`, and `> 2` decimal places (`199.999` rejected, never silently rounded).
    - Converts via `BigInt` (`BigInt(wholePart) * 100n + BigInt(decimalPart.padEnd(2, "0"))`) so intermediate multiplication can never suffer IEEE-754 float precision loss.
    - Enforces explicit business cap: **`MAX_MONETARY_AMOUNT_PAISE = 99_999_999_999_99`** (`₹99,99,99,99,999.99` ≈ ₹1 Lakh Crore), comfortably below `Number.MAX_SAFE_INTEGER` (`9,007,199,254,740,991` paise) so summing thousands of project entries in JS `number` or SQL `BIGINT` never overflows.
    - When `allowZero: false` (payments & expenses), rejects `0` paise (`amountPaise > 0`). When `allowZero: true` (project contract amount), allows `0` paise.
  - `formatPaiseToInr(paise: number, options?: { showZeroDecimals?: boolean }): string`
    - Validates `Number.isSafeInteger(paise)`. Throws on non-integer / `NaN` / unsafe integer values (fail-closed rather than displaying corrupted currency).
    - Uses pure integer arithmetic (`BigInt(paise)`, `abs / 100n`, `abs % 100n`)—**never** `paise / 100`.
    - Formats whole rupees using Indian numbering system (`en-IN`: `1,50,000`, `15,000`, `1,00,00,000`) and appends `.${remPaise}` (`00`–`99`), prefixed with `₹` (or `-₹` for negative cash/profit; never `-₹0.00`).
  - `paiseToInputString(paise: number): string`
    - Integer-safe conversion to editable form input (`1500000` → `"15000.00"`, `19999` → `"199.99"`, `1` → `"0.01"`), eliminating `(paise / 100).toFixed(2)` float division.
  - **Display-String Prohibition:** Financial calculations operate **exclusively** on integer paise (`calculateProjectFinanceSummary(input)`). Never parse or sum formatted display strings.

### 3.2 Canonical Project Financial Calculations

Implemented as a single pure, unit-tested function `calculateProjectFinanceSummary()` in `src/lib/money.ts`:

```ts
export interface ProjectFinanceCalculationInput {
  contractAmountPaise: number;
  activePaymentAmountsPaise: readonly number[]; // voided_at IS NULL only
  activeExpenseAmountsPaise: readonly number[]; // voided_at IS NULL only
}

export interface ProjectFinanceSummary {
  contractAmountPaise: number;
  totalReceivedPaise: number;
  outstandingAmountPaise: number;
  overpaidAmountPaise: number;      // Informational: max(0, totalReceived - contractAmount)
  projectExpensesPaise: number;
  availableProjectCashPaise: number; // Can be negative if expenses > received
  projectProfitPaise: number;        // Can be negative if expenses > contract
  activePaymentCount: number;
  activeExpenseCount: number;
}
```

| Metric | Canonical Formula | Signedness | Canonical Acceptance Example (`₹15,000` contract, `₹2,000` advance, `₹500` expense) |
| :--- | :--- | :--- | :--- |
| **Contract Amount** | `projects.contract_amount_paise` | `>= 0` | `1,500,000` paise (**₹15,000.00**) |
| **Total Received** | `SUM(project_payments.amount_paise)` where `voided_at IS NULL` | `>= 0` | `200,000` paise (**₹2,000.00**) |
| **Outstanding Amount** | `max(0, Contract Amount - Total Received)` | `>= 0` | `1,300,000` paise (**₹13,000.00**) |
| **Project Expenses** | `SUM(project_expenses.amount_paise)` where `voided_at IS NULL` | `>= 0` | `50,000` paise (**₹500.00**) |
| **Available Project Cash** | `Total Received - Project Expenses` | Signed (`< 0` allowed) | `150,000` paise (**₹1,500.00**) |
| **Project Profit** | `Contract Amount - Project Expenses` | Signed (`< 0` allowed) | `1,450,000` paise (**₹14,500.00**) |

- **Strict Metric Separation:** UI displays **Available Project Cash** (cash-basis: money currently on hand from this project) and **Project Profit** (contractual/accrual margin: agreed value minus direct project expenses) as distinct KPI cards with clear subtitles explaining the difference.
- **Separation from Company Operating Expenses:** `project_expenses` stores **only** direct project-attributable expenses (domain, hosting, plugins, themes, project APIs, subcontractors). Company overhead (rent, office internet, electricity, salaries) remains exclusively reserved for Phase 5 `company_expenses`.

---

## 4. Append-Only Ledger Integrity, Concurrency & Voiding Design

### 4.1 No Permanent Deletion & No Silent Edits
- Neither `project_payments` nor `project_expenses` exposes a `DELETE` action or an in-place `UPDATE` for financial fields (`amount_paise`, `payment_date`/`expense_date`, `payment_type`/`category`, `payment_method`, `vendor_name`, `reference_number`, `description`, `notes`).
- **Correction Policy:** To correct an error in a recorded payment or expense, the user **voids** the incorrect entry (providing a mandatory `voidReason`) and **records a new entry** with the corrected values. This preserves an immutable accounting trail.

### 4.2 Transactional Voiding & Concurrency Safety (TiDB)
Because TiDB uses pessimistic transactions with Snapshot Isolation and does not support triggers:

1. **Dynamic Aggregation (No Cached Totals):** Totals are computed dynamically via SQL `COALESCE(SUM(amount_paise), 0)` over `voided_at IS NULL` rows—never stored as mutable summary columns on `projects`. Therefore, concurrent inserts/voids can never leave denormalized totals stale or out of sync.
2. **Row-Level Serialization on Project Writes:**
   - Every ledger write (`createProjectPaymentService`, `voidProjectPaymentService`, `createProjectExpenseService`, `voidProjectExpenseService`, `updateProjectContractAmountService`) executes inside `runWithSequenceRetry(() => db.transaction(async (tx) => { ... }))`.
   - Inside the transaction, acquire a lock on the parent project row (`SELECT id, public_id, project_code, is_archived, contract_amount_paise FROM projects WHERE public_id = ? FOR UPDATE`) so concurrent project archival or simultaneous edits serialize deterministically.
3. **Atomic Duplicate-Void Prevention:**
   - Inside the void transaction, lock the target ledger row (`WHERE public_id = ? AND project_id = ? FOR UPDATE`), verify existence and `voidedAt === null`, and perform a guarded `UPDATE ... SET voided_at = NOW(), voided_by_user_id = actor.id, void_reason = reason WHERE id = ? AND project_id = ? AND voided_at IS NULL`.
   - Verify `affectedRows === 1`; if `0`, throw/return conflict (`"This payment has already been voided."`) without writing a duplicate audit log.
4. **Atomic Audit Event Creation:**
   - `writeAuditLog(..., tx)` runs inside the **same** database transaction as the insert/void/contract update. If audit persistence fails, the entire financial mutation rolls back (fail-closed auditability).

### 4.3 Audit Events & Metadata Policy

| Action (`AUDIT_ACTIONS`) | `entityType` | `entityId` | `projectPublicId` | Safe `metadataJson` Fields |
| :--- | :--- | :--- | :--- | :--- |
| `PROJECT_CONTRACT_UPDATED` | `PROJECT` | `project.publicId` | `project.publicId` | `projectCode`, `previousContractAmountPaise`, `newContractAmountPaise`, `deltaPaise` |
| `PAYMENT_CREATED` | `PROJECT_PAYMENT` | `payment.publicId` | `project.publicId` | `projectCode`, `paymentCode`, `paymentType`, `paymentMethod`, `amountPaise`, `paymentDate`, `hasReference`, `hasReceipt`, `hasNotes` |
| `PAYMENT_VOIDED` | `PROJECT_PAYMENT` | `payment.publicId` | `project.publicId` | `projectCode`, `paymentCode`, `paymentType`, `amountPaise`, `paymentDate`, `voidReason` |
| `EXPENSE_CREATED` | `PROJECT_EXPENSE` | `expense.publicId` | `project.publicId` | `projectCode`, `expenseCode`, `category`, `paymentMethod`, `amountPaise`, `expenseDate`, `vendorName`, `hasReference`, `hasReceipt`, `hasNotes` |
| `EXPENSE_VOIDED` | `PROJECT_EXPENSE` | `expense.publicId` | `project.publicId` | `projectCode`, `expenseCode`, `category`, `amountPaise`, `expenseDate`, `voidReason` |

> **Audit Scrubber Compatibility Note:** `src/server/audit/index.ts` scrubs any key matching `/^notes$/i` to `"[REDACTED]"`. Finance audit payloads intentionally log structural booleans (`hasNotes`) rather than raw `notes` text, while `voidReason` is explicitly preserved for financial accountability. All finance events populate `audit_logs.project_public_id` so they appear automatically in both `/audit` and the Project Overview's Section 6 Activity History!

---

## 5. UI & Project Workspace Integration Architecture

### 5.1 Workspace Integration Point
`src/app/(dashboard)/projects/[publicId]/layout.tsx` wraps all project sub-pages with `<ProjectWorkspaceHeader />`. Adding a Finance tab follows the exact Phase 3 Credentials pattern:
- **Tab Registry (`src/components/projects/ProjectWorkspaceHeader.tsx`):** Append `{ id: "finance", label: "Finance", href: "/projects/${publicId}/finance", icon: IndianRupee, exact: false }`.
- **New Sub-Route:** `src/app/(dashboard)/projects/[publicId]/finance/page.tsx` + `loading.tsx`.
- **Global Overview Route:** Replace placeholder in `src/app/(dashboard)/finance/projects/page.tsx` (+ `loading.tsx`) and remove `phaseLabel: "Phase 4"` from `src/lib/navigation.ts`.

### 5.2 Project Finance Tab Sections & Components
All UI builds strictly on existing dark-obsidian/violet design tokens (`src/app/globals.css`) and primitives (`Card`, `Badge`, `Button`, `Modal`, `Input`, `Select`, `Textarea`, `ComboboxInput`, `EmptyState`, `Pagination`, `PageHeader`):

1. **Archived Banner (conditional):** Read-only warning banner when `project.isArchived === true` hiding/disabling mutation buttons.
2. **Contract Value Bar & 6 KPI Summary Cards (`ProjectFinanceSummaryCards.tsx`):**
   - Responsive grid: `grid-cols-1 sm:grid-cols-2 xl:grid-cols-3` (clean at `375px`, `768px`, `1440px`, zero horizontal overflow).
   - Cards (all figures in `font-mono tabular-nums`):
     1. **Contract Amount** (with inline `Set / Edit Contract` button when project is active)
     2. **Total Received** (with active payment count + optional `Overpaid by ₹X` info badge if received > contract)
     3. **Outstanding Amount** (amber when `> 0`, positive green when `₹0.00` and contract `> 0`)
     4. **Project Expenses** (with active expense count)
     5. **Available Project Cash** (`Received − Expenses`; positive emerald when `>= 0`, danger rose when `< 0`; explicit helper text: *"Cash collected minus direct expenses"*)
     6. **Project Profit** (`Contract − Expenses`; positive emerald when `>= 0`, danger rose when `< 0`; explicit helper text: *"Contract value minus direct expenses"*)
3. **Payment History Section (`ProjectPaymentsSection.tsx`):**
   - Header with active/voided filter toggle (`Active Only` / `Include Voided`), `+ Add Payment` button.
   - **Desktop (`md:block`):** Responsive table showing Payment Code, Date (`formatCalendarDate`), Type badge, Method badge, Reference, Description/Notes, Recorded By, Amount (`font-mono tabular-nums`), Status (`Active` / `Voided`), and `Void` action.
   - **Mobile (`md:hidden`):** Stacked ledger cards with full details, readable typography, and touch-friendly (`min-h-10`) `Void` button.
   - **Voided Row Rendering:** Visually dimmed (`opacity-65`), amount struck through (`line-through`), `Voided` danger badge, plus inline audit detail showing `voidReason`, `@voidedByUsername`, and IST `voidedAt`.
4. **Expense History Section (`ProjectExpensesSection.tsx`):**
   - Header with active/voided filter toggle, category summary, `+ Add Expense` button.
   - **Desktop (`md:block`) & Mobile (`md:hidden`)** dual layout matching Payment History: Expense Code, Date, Category badge, Description, Paid To / Vendor, Method & Reference, Receipt link (if attached), Amount, Status, and `Void` action.
5. **Dialogs / Modals:**
   - `ContractAmountModal.tsx`: Edit `contract_amount_paise` with INR input, live formatted preview, and audit notice.
   - `AddPaymentModal.tsx`: Type (`Advance`, `Milestone`, `Partial`, `Final`, `Other`), Amount (INR), Date (defaults to `getCurrentBusinessDate()` IST), Method, optional Reference Number, optional Description/Notes, optional Receipt attachment slot.
   - `AddExpenseModal.tsx`: Category (`ComboboxInput` with presets + custom free-text), Amount (INR), Date (defaults to IST today), Description (required), Paid To / Vendor (optional), Payment Method, optional Reference Number, optional Notes, optional Receipt attachment slot.
   - `VoidLedgerEntryModal.tsx`: Dedicated confirmation dialog showing exact entry summary (code, date, amount, type/category), warning that voiding is irreversible and immediately recalculates project totals, and **mandatory** `Void Reason` textarea (min 5 chars, max 500 chars) before enabling the `Void Entry` danger button.
6. **States:**
   - Dedicated `loading.tsx` skeleton matching KPI grid + two ledger cards.
   - Distinct empty states (`<EmptyState />`) for zero payments and zero expenses with direct CTA buttons.
   - Inline error and success feedback banners with `role="alert"` / `role="status"`.

---

## 6. Optional Receipt Uploads & Cloudinary Readiness Assessment

Inspection of `src/server/cloudinary.ts`, `src/app/api/uploads/cloudinary/sign/route.ts`, and `next.config.ts` reveals:

### Already Ready
- `POST /api/uploads/cloudinary/sign` validates `purpose: "receipt"`, enforces `verifyCsrfOrigin()`, `requireMemberAccess()`, JPEG/PNG/WebP MIME allowlist, 5 MB file size cap, signs parameters restricted to `${CLOUDINARY_UPLOAD_FOLDER_PREFIX}/receipts`, and fails safely with `503 CLOUDINARY_UNCONFIGURED` when env keys are absent.
- `isValidCloudinaryAssetReference(secureUrl, publicId, "receipt")` validates that client-submitted URLs point strictly to `https://res.cloudinary.com/<cloudName>/image/upload/...` and `publicId` begins with `<folderPrefix>/receipts/` without path traversal (`..`).
- `next.config.ts` CSP already permits `connect-src 'self' https://api.cloudinary.com` and `img-src 'self' data: blob: https://res.cloudinary.com`.
- **Direct Upload Guarantee:** Image binaries flow strictly `Browser → https://api.cloudinary.com/v1_1/<cloudName>/image/upload`; Next.js never receives or proxies image bytes.

### Dependencies & Gaps Identified (Must Address Before Activating Live Receipt Upload UI)
1. **Cloudinary Signature Algorithm Verification:** `src/server/cloudinary.ts` currently computes a **SHA-256** signature (`crypto.createHash("sha256")`, verified by `tests/foundation.test.ts` expecting 64 hex chars). Cloudinary's default Upload API expects **SHA-1** unless SHA-256 signing is explicitly enabled on the Cloudinary account (or `signature_algorithm=sha256` is enabled in Cloudinary Security Settings). Live upload testing against the configured Cloudinary account is required before turning on the upload widget.
2. **Rate Limiting on Sign Route:** `POST /api/uploads/cloudinary/sign` does not yet enforce the `SECURITY_PLAN.md` rate limit (`30 / 15 min` per user via `audit_logs`).
3. **Reusable Uploader UI Component:** No `CloudinaryImageUploader` client component exists yet (scheduled in `IMPLEMENTATION_ROADMAP.md` for Phase 6, reusable by Phase 4/5 receipts).
4. **Phase 4 Recommendation:** Ship `receipt_url` and `receipt_public_id` columns in the Phase 4 database migration and service validators now (strictly validated with `isValidCloudinaryAssetReference` whenever provided), and gate the browser upload button behind Cloudinary configuration verification (or wire the full uploader widget in Phase 4 Stage 4 / Phase 6 per user preference).

---

## 7. Dependencies & Risks

| Risk / Dependency | Severity | Mitigation Planned |
| :--- | :---: | :--- |
| **Missing `projects.contract_amount_paise` column** | High | Additive `ALTER TABLE projects ADD contract_amount_paise bigint NOT NULL DEFAULT 0` in `0003_phase4_project_finance.sql`; zero impact on existing projects (default `0`). |
| **Unsigned `BIGINT` SQL subtraction underflow in TiDB** | High | Use **signed** `BIGINT` for all `_paise` columns (`contract_amount_paise`, `amount_paise`) so negative `Available Project Cash` or `Project Profit` in SQL aggregations never raises TiDB `ERROR 1690`. |
| **Existing float division in `formatPaiseToInr` (`src/lib/validators/auth.ts`)** | Medium | Replace implementation with pure integer/BigInt formatter in `src/lib/money.ts` and re-export from `auth.ts` so Phase 1 callers and tests continue passing with zero drift. |
| **Audit scrubber redacting `notes` key** | Medium | Use an explicit finance audit metadata payload (`hasNotes`, `voidReason`, `amountPaise`, etc.) and verify via unit & TiDB tests that `voidReason` is preserved while sensitive patterns remain scrubbed. |
| **Concurrent double-voiding or TiDB write conflicts** | High | Execute inside `runWithSequenceRetry` + `db.transaction` + `SELECT ... FOR UPDATE` + guarded `WHERE voided_at IS NULL` + `affectedRows === 1` check. |
| **Cloudinary SHA-256 vs SHA-1 mismatch** | Medium | Keep receipt upload columns optional; verify live Cloudinary account signature algorithm before enabling the browser upload button. |
| **Client bundle leaking Drizzle/server code** | Medium | Define `PAYMENT_TYPES`, `PAYMENT_METHODS`, and `SUGGESTED_PROJECT_EXPENSE_CATEGORIES` in `src/lib/constants/enums.ts` and `src/lib/validators/finance.ts`; run post-build `.next/static` leak check. |
