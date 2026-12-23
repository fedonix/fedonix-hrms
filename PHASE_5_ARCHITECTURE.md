# FEDONIX HRMS — Phase 5: Company Finance & Salary Management Architecture Plan

**Phase:** 5 — Company Finance & Salary Management (Stage 0 — Read-Only Inspection & Planning)  
**Repository:** `fedonix-business-solutions` (Next.js `16.5.3` App Router, React `19.3.1`, TypeScript `5.9.3`, Drizzle ORM `0.45.4`, TiDB Cloud / MySQL 8.0, Tailwind CSS `4.3.5`, Vitest `4.1.0`)  
**Baseline:** Completed & Live-Verified Phases 1 (Foundation/Auth/RBAC/Audit), 2 (Clients & Projects), 3 (Credential Vault), and 4 (Project Finance).

---

## 1. Existing Architecture & Codebase Discovery

A strict read-only audit of the repository establishes the exact starting point for Phase 5. Nothing is assumed beyond what exists in source control.

### 1.1 Runtime, Framework & Layering Conventions
- **Next.js `16.5.3` App Router Monolith:**
  - Authenticated dashboard pages live under `src/app/(dashboard)/**`, set `export const dynamic = "force-dynamic"`, await `params`/`searchParams` as `Promise<...>`, and call `await requirePageUser()`.
  - Network boundary is `src/proxy.ts` (`proxy()`, not legacy `middleware.ts`), redirecting requests without the session cookie (`fedonix_session` / `__Host-fedonix_session`) to `/login` and attaching `Cache-Control: no-store, no-cache, must-revalidate, private` to `/api/*`.
  - Strict 5-layer separation:
    1. **Pages (`src/app/(dashboard)/**`):** RSCs enforcing `requirePageUser()`, parsing URL search params via Zod, loading server queries, and passing serialized DTOs to Client Components.
    2. **Server Actions (`src/server/actions/*.ts`):** `"use server"` entrypoints calling `requireMemberAccess()` (or `requireSuperAdmin()`), reading `getRequestContextFromHeaders()`, delegating to services, and calling `revalidatePath(...)`.
    3. **Service Layer (`src/server/services/*.ts`):** Domain logic accepting `(actor: ServiceActor, input: unknown, ctx: RequestContext, options?)` and returning `ServiceResult<T>`. Fully testable against live TiDB without Next.js runtime bindings.
    4. **Query Layer (`src/server/queries/*.ts`):** Read-only server queries enforcing `requireMemberAccess()` before touching `getDb()`, with internal `*Unchecked` helpers where needed for integration tests.
    5. **Client-Safe Constants & Validators (`src/lib/constants/enums.ts`, `src/lib/money.ts`, `src/lib/dates.ts`, `src/lib/validators/*.ts`):** Pure TypeScript modules isolated from `src/db/schema/index.ts` and `src/db/index.ts` so zero Drizzle metadata or server modules ever enter `.next/static/**/*.js`.

### 1.2 Existing Database & Financial Infrastructure Discovered

| Component | Actual Current State in Repo | Impact on Phase 5 |
| :--- | :--- | :--- |
| **Database & Migrations** | 12 app tables (`users`, `sessions`, `audit_logs`, `system_settings`, `code_sequences`, `clients`, `projects`, `project_assignments`, `credentials`, `credential_fields`, `project_payments`, `project_expenses`) + `__drizzle_migrations` across 4 applied migrations (`0000`–`0003`). | Phase 5 adds migration `0004_phase5_company_finance_salaries.sql` strictly additively while keeping `0000`–`0003` untouched. |
| **Six-Account Auth & RBAC** | `users` has 6 active accounts (`1 SUPER_ADMIN` + `5 MEMBER`), Argon2id password hashes, opaque SHA-256 `sessions`. `requireMemberAccess()` grants equal operational access to all 6 active accounts; `requireSuperAdmin()` restricts user/system governance. | Preserve exact 6-account access model. Both roles receive equal operational access to all Company Finance, Cash Register, Employee, Salary, and Report workflows. `project_assignments` never restricts finance access. |
| **Opening Balance (Phase 1)** | Stored in `system_settings` (`setting_key = 'company_opening_balance'`) as JSON (`amountPaise`, `currency`, `effectiveDate`, `description`, `countsAsRevenue: false`, `countsAsProjectIncome: false`). Currently edited **destructively in-place** via `updateOpeningBalanceAction` (`SUPER_ADMIN` only) in `src/server/actions/admin.ts` and rendered on `/` and `/settings`. | **Must upgrade in Phase 5:** Replace destructive overwrite with immutable ledger-backed opening balance entries + adjustment/reversal entries per cash/bank account, while preserving dashboard visibility and migrating any existing non-zero setting cleanly. |
| **Project Finance (Phase 4)** | `projects.contract_amount_paise`, `project_payments` (`PAY-0001`), and `project_expenses` (`PEX-0001`) are live, append-only, voidable with mandatory `void_reason`, row-locked (`SELECT ... FOR UPDATE`), and audited. Neither table currently links to a cash/bank account or company ledger. | **Critical integration point:** Add nullable `account_id` to `project_payments` and `project_expenses`, and transactionally synchronize every new payment/expense (and every void reversal) 1:1 into the authoritative `company_ledger_entries` cash register with unique-key idempotency. |
| **Money Engine (`src/lib/money.ts`)** | `BigInt`-based `parseInrToPaise()`, `tryParseInrToPaise()`, `formatPaiseToInr()`, `paiseToInputString()`, `calculateProjectFinanceSummary()`, `calculateProjectFinanceFromTotals()`. `MAX_MONETARY_AMOUNT_PAISE = 9_999_999_999_999` (₹99,99,99,99,999.99). Zero float arithmetic. | Reuse directly and extend with pure integer-paise calculation helpers for Company Cash Register, Salary Accrual/Payable, Account Balances, and Monthly Cash Flow / Profitability reports. |
| **Date Utilities (`src/lib/dates.ts`)** | `BUSINESS_TIMEZONE = "Asia/Kolkata"`, `getCurrentBusinessDate()`, `getCurrentBusinessYear()`, `isValidCalendarDate()`, `addCalendarDays()`, `diffCalendarDays()`, `formatIstDateTime()`, `formatCalendarDate()`. | Reuse and extend with `YYYY-MM` business month helpers (`isValidSalaryPeriod`, `getMonthDateRange`, `getCurrentBusinessMonth`, `formatSalaryPeriod`). |
| **Sequential Codes (`src/server/codes/sequence.ts`)** | Concurrency-safe `code_sequences` table with `INSERT ... ON DUPLICATE KEY UPDATE` + `SELECT ... FOR UPDATE` + `runWithSequenceRetry()`. Active keys: `CLIENT`, `PROJECT:YYYY`, `CREDENTIAL`, `PAYMENT`, `PROJECT_EXPENSE`. | Extend with `FIN_ACCOUNT` (`ACC-0001`), `COMPANY_EXPENSE` (`CEX-0001`), `COMPANY_INCOME` (`INC-0001`), `ACCOUNT_TRANSFER` (`TRF-0001`), `LEDGER_ENTRY` (`LDG-000001`), `EMPLOYEE` (`EMP-0001`), `SALARY_PERIOD` (`SPR-0001`), `SALARY_PAYMENT` (`SAL-0001`). |
| **Audit Logging (`src/server/audit/index.ts`)** | Append-only `audit_logs` with `writeAuditLog(..., tx)`, `scrubAuditMetadata()` (redacts `notes`, secrets, tokens), `buildSafeFinanceAuditMetadata()`. `SALARY_PAYMENT_CREATED` and `SALARY_PAYMENT_VOIDED` are already reserved in `AUDIT_ACTIONS`. | Extend `AUDIT_ACTIONS` and `buildSafeFinanceAuditMetadata()` with Phase 5 company finance, account, opening balance, transfer, employee, salary revision, and salary period/payment events. Fail closed on audit failure. |
| **UI Placeholders & Nav (`src/lib/navigation.ts`, `src/components/layout/AppShell.tsx`)** | `/finance/projects` is live. `/finance/company`, `/salaries`, and `/reports` are currently `<ModulePlaceholder plannedPhase="Phase 5" />`. `AppShell.tsx` currently matches active links with `pathname.startsWith(item.href)`. | Build canonical Phase 5 routes (`/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, `/finance/reports`, `/employees`, `/employees/[publicId]`), convert legacy placeholders to server redirects, and add `exact` active-link support in `AppShell.tsx` so `/finance` does not falsely highlight on `/finance/projects`. |
| **Cloudinary Receipt Metadata** | `src/server/cloudinary.ts` validates `isValidCloudinaryAssetReference(url, publicId, "receipt")`. Phase 4 deferred live upload UI pending SHA-1/SHA-256 verification and sign-route rate limiting. | Store optional `receipt_url` / `receipt_public_id` on `company_expenses` and `company_other_incomes` with server validation when supplied; keep live receipt upload UI disabled in Phase 5. |

---

## 2. Proposed Phase 5 System Architecture

### 2.1 Hub-and-Spoke Ledger Architecture (Single Authoritative Cash Register)

Phase 5 introduces a **Hub-and-Spoke Financial Architecture** where specialized domain sub-ledgers preserve rich operational workflows while **one authoritative append-only ledger (`company_ledger_entries`)** serves as the single source of truth for all cash/bank movements and balances.

```mermaid
flowchart TD
    subgraph SubLedgers["Operational Sub-Ledgers (Domain Source of Truth)"]
        PP["project_payments (Phase 4)\nClient Project Receipts"]
        PE["project_expenses (Phase 4)\nDirect Project Costs"]
        CE["company_expenses (Phase 5)\nCompany Operating Expenses"]
        OI["company_other_incomes (Phase 5)\nNon-Project Receipts & Vendor Refunds"]
        SP["salary_payments (Phase 5)\nActual Salary Disbursements"]
        TR["account_transfers (Phase 5)\nInternal Account Transfers"]
        OB["Opening Balance & Adjustments\n(Immutable Ledger Entries)"]
    end

    subgraph AccrualOnly["Non-Cash / Accrual Records (NEVER Post to Cash Register)"]
        PRJ["projects.contract_amount_paise\nContract Value & Receivables"]
        ESR["employee_salary_revisions\nEffective-Dated Salary History"]
        SPR["salary_periods\nMonthly Accrued Gross/Deductions/Net Payable"]
    end

    subgraph AuthoritativeLedger["Authoritative Cash Register"]
        FA["financial_accounts\n(Primary Bank, Cash Drawer, Extensible Accounts)"]
        CLE["company_ledger_entries\nAppend-Only Immutable Cash & Bank Ledger\nUNIQUE(source_type, source_id, entry_role)"]
    end

    PP -->|"1:1 Tx Sync (PRIMARY / REVERSAL)"| CLE
    PE -->|"1:1 Tx Sync (PRIMARY / REVERSAL)"| CLE
    CE -->|"1:1 Tx Sync (PRIMARY / REVERSAL)"| CLE
    OI -->|"1:1 Tx Sync (PRIMARY / REVERSAL)"| CLE
    SP -->|"1:1 Tx Sync (PRIMARY / REVERSAL)"| CLE
    TR -->|"1:2 Tx Sync (TRANSFER_OUT + TRANSFER_IN)"| CLE
    OB -->|"Direct Immutable Post / Adjustment"| CLE

    FA --- CLE
    ESR -->|"Resolves Historical Monthly Salary"| SPR
    SPR -.->|"Tracks Unpaid Liability; Links Payments"| SP
```

### 2.2 Architectural Guarantees

1. **Zero Double-Counting by Construction:**
   - Every cash movement entering `company_ledger_entries` from a sub-ledger carries `(source_type, source_id, entry_role)` protected by database-level **`UNIQUE INDEX uq_company_ledger_source_entry (source_type, source_id, entry_role)`**.
   - A `project_payments` row can produce at most **one** `PRIMARY` inflow and at most **one** `REVERSAL` outflow in `company_ledger_entries`.
   - A `project_expenses` row can produce at most **one** `PRIMARY` outflow and at most **one** `REVERSAL` inflow.
   - A `salary_payments` row posts **directly** to `company_ledger_entries` (`source_type = 'SALARY_PAYMENT'`) — it is **not** duplicated into `company_expenses`. Furthermore, `company_expenses` blocks salary-category entries server-side so salaries can never be entered twice.
   - `company_other_incomes` has no project payment entry path and explicitly warns users that client project payments must be recorded inside Project Finance.
2. **Strict Separation of Cash vs. Accrual Domains:**
   - `projects.contract_amount_paise` (contractual revenue / client receivables) and `salary_periods` (accrued salary obligation / unpaid salary payable) **never** write rows to `company_ledger_entries`.
   - Only actual cash inflows/outflows (plus opening balances and explicit ledger adjustments) exist in `company_ledger_entries`.
   - Phase 4 Project Finance calculations (`Contract Amount`, `Total Received`, `Outstanding`, `Project Expenses`, `Available Project Cash`, `Project Profit`) remain 100% intact and authoritative for per-project metrics.
3. **Immutable Append-Only Ledger & Explicit Reversals:**
   - Rows in `company_ledger_entries` are **never updated or deleted** (not even `voided_at` is mutated on ledger rows).
   - Voiding a source record in `project_payments`, `project_expenses`, `company_expenses`, `company_other_incomes`, `salary_payments`, or `account_transfers` sets `voided_at`/`voided_by_user_id`/`void_reason` on the source row **and** appends a traceable compensating `REVERSAL` row in `company_ledger_entries` pointing to `reverses_entry_id = primaryEntry.id` inside the **same database transaction**.
   - **Data-Entry Error vs. Real Refund:** Voiding is reserved strictly for cancelled/erroneous records. Actual money returned after real cash moved is recorded as a genuine refund transaction (`VENDOR_REFUND` inflow or `CLIENT_REFUND` outflow) on the actual refund date, preserving the original transaction untouched.
4. **TiDB Transaction Safety (No Triggers, No Stored Procedures):**
   - Because TiDB Cloud Starter does not support triggers, every cross-table invariant (sub-ledger write + `company_ledger_entries` sync + `audit_logs` write) runs inside `runWithSequenceRetry(() => db.transaction(async (tx) => { ... }))` with explicit `SELECT ... FOR UPDATE` row locking and fail-closed rollback on any error.

---

## 3. Cash & Bank Account Model (`financial_accounts`)

### 3.1 Evaluation & Recommendation for a Small Company
A small Indian IT/agency business like FEDONIX receives client payments via UPI/NEFT/IMPS (settling into a business bank account) and occasional physical cash, and pays rent, utilities, subscriptions, and salaries from either bank/UPI or petty cash. Tracking only a single undifferentiated bucket hides how much cash is actually in the bank vs. in the cash drawer, while implementing full double-entry chart-of-accounts (general ledger journals, trial balances, depreciation) would overcomplicate daily operations.

**Recommended Minimum Extensible Design:**
- Introduce **`financial_accounts`** supporting `account_type IN ('BANK', 'CASH', 'UPI')`.
- **Two Built-In Default Accounts** (bootstrapped idempotently, non-destructively):
  1. **Primary Bank Account** (`account_type = 'BANK'`, `is_default_for_bank = true`) — default settlement account for `BANK_TRANSFER`, `UPI`, `CARD`, `CHEQUE`, `OTHER`.
  2. **Company Cash Drawer** (`account_type = 'CASH'`, `is_default_for_cash = true`) — default settlement account for `CASH`.
- **Extensible:** Additional business bank accounts (e.g., Secondary Current Account) or dedicated UPI merchant wallets (`account_type = 'UPI'`) can be created at any time and archived (`status = 'ARCHIVED'`) when retired without deleting historical transactions.
- **Balances:**
  - **Account Balance** = `SUM(company_ledger_entries.signed_amount_paise)` for `account_id` (computed dynamically in SQL/BigInt; never stored as a mutable cached balance column).
  - **Current Cash Balance** = sum of balances of all `CASH` accounts.
  - **Current Bank & UPI Balance** = sum of balances of all `BANK` and `UPI` accounts (broken out per account and grouped cleanly).
  - **Consolidated Company Balance** = sum of all active and archived accounts' `signed_amount_paise` (archived accounts with non-zero residual balance still count in consolidated cash until transferred out!).
- **Internal Transfers (`account_transfers`):**
  - Moving money between accounts (e.g., Cash Withdrawal from Bank → Cash Drawer, or Cash Deposit from Cash Drawer → Bank) creates 1 `account_transfers` record (`TRF-0001`) and 2 atomic ledger entries (`TRANSFER_OUT` `-amount` on source account, `TRANSFER_IN` `+amount` on destination account).
  - Net impact on consolidated cash is guaranteed `0`; excluded from all Income and Expenditure totals.

---

## 4. Opening Balance Management Architecture

### 4.1 Gap Identified in Phase 1 Implementation
In Phase 1 (`src/server/actions/admin.ts`), `updateOpeningBalanceAction` overwrote `system_settings.company_opening_balance` JSON destructively in place. That does not preserve multi-account cash/bank baselines or immutable adjustment history.

### 4.2 Phase 5 Ledger-Backed Opening Balance Design
- Each `financial_accounts` record supports an **initial opening balance entry** in `company_ledger_entries`:
  - `source_type = 'OPENING_BALANCE'`, `source_id = account.id`, `entry_role = 'PRIMARY'`.
  - Records `amount_paise` (allowing `0` paise explicitly!), `entry_date` (`effectiveDate`), `description`, `recorded_by_user_id`, and `created_at`.
  - **Explicitly distinguishes "Not Yet Configured" vs. "Configured as ₹0.00":** An account with no `OPENING_BALANCE` row displays a clear `"Opening balance not configured"` indicator (never assuming `₹0.00` means zero cash); an account with a posted `0`-paise `OPENING_BALANCE` row is explicitly marked configured as `₹0.00`.
- **Non-Destructive Correction Workflow:**
  - Once posted, an opening balance cannot be overwritten or deleted.
  - Corrections are recorded via an immutable **`OPENING_BALANCE_ADJUSTMENT`** entry (`source_type = 'OPENING_BALANCE_ADJUSTMENT'`, signed positive or negative delta, mandatory `reason`, `effectiveDate`, `recordedByUserId`, audited via `OPENING_BALANCE_ADJUSTED`) — or by posting a full `REVERSAL` + replacement adjustment.
  - Effective Opening Balance for an account = `PRIMARY opening balance + SUM(OPENING_BALANCE_ADJUSTMENT entries)`.
- **Safe Transition from Phase 1 `system_settings`:**
  - Phase 5 provides a one-time idempotent migration helper: if `system_settings.company_opening_balance` has `amountPaise > 0` and no `OPENING_BALANCE` ledger entry exists yet, it seeds the Primary Bank Account's `PRIMARY` opening balance from that setting.
  - `/` (`DashboardPage`) reads consolidated opening balance & current cash position from the new Phase 5 query service.
  - `/settings` (`AdminSettingsPanels.tsx`) replaces the destructive overwrite form with a read-only summary linking to `/finance/cash-register` (and locks `updateOpeningBalanceAction` against overwriting once ledger opening balances are active).

---

## 5. Employee & Salary Management Architecture

### 5.1 Decoupled Staff Model (`employees`)
- `users` represents **application login accounts** (6 accounts: `1 SUPER_ADMIN` + `5 MEMBER`).
- `employees` represents **company staff on payroll** (`EMP-0001`).
- Relationship: `employees.linked_user_id` is a nullable **`UNIQUE` foreign key** to `users.id` (`ON DELETE SET NULL`).
  - Existing 6 login users can be linked 1:1 to employee profiles when onboarded to payroll.
  - Future employees (designers, interns, freelancers on monthly retainer, office staff) can be added with `linked_user_id = NULL` (no application login required).
  - Deactivating a user's login does not delete their employee or salary history; marking an employee `EXITED` does not automatically alter their `users` login (user account governance stays strictly `SUPER_ADMIN` only).

### 5.2 Effective-Dated Salary Revision History (`employee_salary_revisions`)
- No mutable `monthly_salary_paise` column exists on `employees`.
- Every salary assignment or increment appends a row to `employee_salary_revisions` (`monthly_salary_paise`, `effective_from`, `effective_to`, `revision_reason`, `recorded_by_user_id`, `created_at`).
- Creating a new revision under `SELECT ... FOR UPDATE` on the parent `employees` row automatically closes the previous open revision (`effective_to = effective_from - 1 day`) and blocks overlapping dates.
- Historical salary values remain immutable forever, so viewing past months always reflects the exact salary active during that historical period.

### 5.3 Accrual vs. Disbursement Workflow (`salary_periods` + `salary_payments`)
1. **Accrual Step (`salary_periods`):**
   - For a given month (`YYYY-MM`, e.g., `2026-12`), create or batch-generate monthly salary obligation records for active employees.
   - Resolves the employee's applicable historical `employee_salary_revisions` row automatically into `gross_salary_paise`, allows optional `deductions_paise` + `deduction_reason` (e.g., unpaid leave, advance recovery), and computes `net_payable_paise = gross_salary_paise - deductions_paise`.
   - Enforces `UNIQUE (employee_id, period_key)` so an employee can never have duplicate monthly salary obligations.
   - **Zero cash impact** until a payout is recorded.
2. **Disbursement Step (`salary_payments`):**
   - Records actual cash/bank payouts (`SAL-0001`) linked to `(employee_id, salary_period_id)` with `payment_kind` (`REGULAR`, `PARTIAL`, `ADVANCE`, `BONUS`, `ADJUSTMENT`), `amount_paise`, `payment_date`, `payment_method`, `account_id`, `reference_number`, and `notes`.
   - Locks the parent `salary_periods` row (`SELECT ... FOR UPDATE`) to prevent duplicate full payments or overpayment past `remainingPayablePaise` (for `REGULAR`, `PARTIAL`, `ADJUSTMENT`), while explicitly supporting partial installments, advances, and bonuses.
   - Atomically posts 1 `PRIMARY` `OUTFLOW` row to `company_ledger_entries` and 1 `SALARY_PAYMENT_CREATED` audit event.
   - Voiding marks `salary_payments.voided_at` + `void_reason`, atomically posts 1 `REVERSAL` `INFLOW` row to `company_ledger_entries`, writes `SALARY_PAYMENT_VOIDED`, and restores `remainingPayablePaise`.

---

## 6. Security, Authorization & Audit Controls

| Security Control | Phase 5 Enforcement Design |
| :--- | :--- |
| **Authentication** | Every page (`requirePageUser()`), query (`requireMemberAccess()`), and Server Action (`requireMemberAccess()`) validates active DB session & `users.is_active = true` before querying any table. Unauthenticated or deactivated accounts fail immediately (`401 UNAUTHORIZED` / `/login` redirect). |
| **Six-Account Equal Operational Access** | All 6 active accounts (`1 SUPER_ADMIN` + `5 MEMBER`) have equal operational access to `/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, `/finance/reports`, `/employees`, and `/employees/[publicId]`. Zero `project_assignments` restrictions. |
| **Governance Isolation** | User creation, role changes, account deactivation, and password/system security policy remain strictly `SUPER_ADMIN`-only (`requireSuperAdmin()`). |
| **IDOR Prevention** | Public URLs and actions exclusively use 26-char ULID `publicId`s (never sequential `BIGINT` `id`s). Relational ownership assertions (e.g., `salaryPayment.employeeId === employee.id`, `salaryPayment.salaryPeriodId === period.id`) are verified inside `SELECT ... FOR UPDATE` transactions. |
| **Tampering & Validation** | Strict Zod schemas in `src/lib/validators/company-finance.ts` and `src/lib/validators/employees.ts`. Server strips/ignores any client-submitted totals, statuses, balances, or `netPayablePaise`; all monetary parsing uses `BigInt` `parseInrToPaise()`. |
| **Fail-Closed Transactional Audit** | Every financial and HR mutation writes to `audit_logs` inside the **same `db.transaction()`** using an allowlisted `buildSafeCompanyFinanceAuditMetadata()` / `buildSafeSalaryAuditMetadata()` builder (preserving `voidReason` and `revisionReason`, never leaking raw `notes` or sensitive tokens). Audit failure rolls back the entire transaction. |
| **Client Bundle & Log Hygiene** | All Phase 5 enums live in `src/lib/constants/enums.ts`. Zero Drizzle imports in client components. No sensitive amounts or employee contact details logged to server console or embedded in URL query params (URL params only carry filters like `month`, `account`, `category`, `q`). |

---

## 7. UI Routes, Navigation & Design System Integration

All Phase 5 pages preserve FEDONIX's dark obsidian/violet theme (`src/app/globals.css`), `font-mono tabular-nums` currency alignment, `PageHeader`, `Card`, `Badge`, `Button`, `Modal`, `ConfirmDialog`, `ComboboxInput`, `EmptyState`, `Pagination`, desktop tables (`hidden md:block`), and mobile stacked cards (`md:hidden`) cleanly responsive at `375px`, `768px`, and `1440px`.

### 7.1 Route Map & Reconciliation with Existing Routes

| Route | Purpose | Relationship to Existing Routes |
| :--- | :--- | :--- |
| `/finance` | **Company Finance Dashboard** — Consolidated cash balance, Cash vs. Bank breakdown, monthly income/expenditure/net cash flow, unpaid salary liability, recent movements, quick action links | New canonical hub. Existing `/finance/company` placeholder converts to `redirect("/finance")`. |
| `/finance/projects` | **Project Finance Directory** (Phase 4) | **Preserved untouched** (zero conflict). |
| `/finance/company-expenses` | **Company Operating Expenses** — Category KPI strip, search/category/account/date/voided filters, ledger table + mobile cards, Record Expense & Void Expense modals | New route. |
| `/finance/income` | **Other Company Income** — Non-project receipts & vendor refunds, clear notice that project payments sync from Project Finance, filters, Record Income & Void Income modals | New route. |
| `/finance/cash-register` | **Daily Cash Register & Accounts** — Account balance cards (Cash, Bank, UPI), Opening Balance setup/adjustment modal, Internal Transfer modal, unified chronological ledger with running account/consolidated balances and source drill-down badges | New route. |
| `/finance/salaries` | **Salary Management** — Month/year selector (`YYYY-MM`), KPI cards (Accrued, Paid, Remaining Payable, Advances), "Generate Month Payroll" workflow, per-employee payroll table with Edit Deductions / Record Payout / Void Payout modals | New canonical route. Existing `/salaries` placeholder converts to `redirect("/finance/salaries")`. |
| `/finance/reports` | **Monthly & Financial Reports** — Strictly separated tabs/sections: (1) Actual Cash Flow Report, (2) Project Profitability Report (Accrual), (3) Company Operating Expenses Breakdown, (4) Salary Accrual vs. Disbursement Summary, with Monthly / Quarterly / Yearly / Custom Date Range filters | New canonical route. Existing `/reports` placeholder converts to `redirect("/finance/reports")`. |
| `/employees` | **Employee Directory** — Staff roster (linked login badge vs. staff-only badge), status filters (`ACTIVE`, `ON_LEAVE`, `INACTIVE`, `EXITED`), search, current monthly salary display, Create Employee modal | New route. |
| `/employees/[publicId]` | **Employee Profile & Salary History** — Contact & employment details, Edit Employee modal, Effective-Dated Salary Revision timeline + Add Salary Revision modal, Employee Salary Periods & Payout History + Advance balance | New route. |

### 7.2 Navigation (`src/lib/navigation.ts` & `src/components/layout/AppShell.tsx`)
- Update `NavItem` to support `exact?: boolean` so `/finance` uses `exact: true` and does **not** falsely stay highlighted when visiting `/finance/projects`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, or `/finance/reports`.
- Add `Employees` (`/employees`) under `Operations` (or `People`), and expose the complete `Finance` group (`Company Finance`, `Project Finance`, `Company Expenses`, `Other Income`, `Cash Register`, `Salaries`, `Reports`) with all `phaseLabel: "Phase 5"` tags removed upon implementation.

---

## 8. Dependencies & Risks

| Dependency / Risk | Severity | Planned Mitigation |
| :--- | :---: | :--- |
| **Phase 4 Write-Path Integration (`src/server/services/finance.ts`)** | High | Update Phase 4 `createProjectPaymentService`, `voidProjectPaymentService`, `createProjectExpenseService`, and `voidProjectExpenseService` to resolve `accountId` (defaulting cleanly when omitted by legacy callers/tests) and sync 1:1 into `company_ledger_entries` inside the existing `db.transaction()`. Re-run all Phase 4 unit & TiDB tests to guarantee zero regression. |
| **TiDB Lack of Triggers & `CHECK` Constraints** | High | Enforce all ledger sync, unique source constraints (`uq_company_ledger_source_entry`), positive/signed amounts, non-overlapping salary revisions, and duplicate-salary locks in TypeScript services inside `runWithSequenceRetry(() => db.transaction(...))`. |
| **TiDB Unsigned `BIGINT` Subtraction Underflow (`ERROR 1690`)** | High | Every monetary column (`amount_paise`, `signed_amount_paise`, `gross_salary_paise`, `deductions_paise`, `net_payable_paise`, `monthly_salary_paise`) uses **signed `BIGINT`**. |
| **Destructive Phase 1 Opening Balance Action** | Medium | Retire/guard `updateOpeningBalanceAction` in `src/server/actions/admin.ts` once ledger-backed opening balances are live, preventing out-of-band overwrites. |
| **TiDB Free-Tier Query/Connection Limits** | Medium | Use composite indexes on `(account_id, entry_date, id)`, `(entry_date, entry_type)`, `(employee_id, period_key)`, paginated ledger queries (default 25–50 rows), and SQL `SUM()` aggregations rather than loading unbounded history into memory. |
| **Prior-Month Voids vs. Historical Report Stability** | Medium | Document exact reversal-date semantics clearly in `PHASE_5_ACCOUNTING_RULES.md` and confirm preference with the owner before coding. |
| **Client Bundle Leak of Server/Drizzle Modules** | Medium | Keep all new enums in `src/lib/constants/enums.ts` and validate `.next/static/**/*.js` during Stage 5 QA. |

---

## 9. Unresolved Decisions Requiring Owner Approval

1. **Account Model Scope:** Confirm starting with **2 default accounts** (`Primary Bank Account` + `Company Cash Drawer`, extensible for additional Bank/UPI accounts) vs. a single undifferentiated cash account.
2. **Governance Scope for Accounts & Opening Balance:** Should creating/archiving Financial Accounts and posting/adjusting Opening Balances be **equal access for all 6 active accounts** (`SUPER_ADMIN` + `MEMBER`) or restricted to **`SUPER_ADMIN` only**?
3. **Prior-Month Reversal Effective Date:** When voiding a prior-month payment/expense due to a data-entry error, should the compensating `REVERSAL` entry be dated on the **void date (today IST)** (preserving prior-month reports) or on the **original transaction date** (restating the prior month)?
4. **Client Refund Impact on Project Finance:** When actual cash is refunded to a client after a real project payment, should Phase 5 record it solely as a `CLIENT_REFUND` cash outflow in Company Finance (leaving Phase 4 `project_payments` untouched) or also adjust Phase 4 project `Total Received` / `Available Project Cash`?
5. **Mid-Month Salary Revisions & Payroll Generation:** Confirm whole-month effective salary resolution (revision active at month-end, with editable gross/deductions at accrual time) vs. automatic daily pro-rata calculation, and confirm batch `"Generate Month Payroll"` workflow.
6. **Phase 4 Modal Account Selector:** Confirm adding an optional `Account` dropdown (auto-defaulting by `paymentMethod`) to `AddPaymentModal` and `AddExpenseModal`.
7. **Live Receipt Upload UI:** Confirm keeping live Cloudinary receipt uploads deferred to Phase 6 while retaining schema-ready validated `receipt_url` / `receipt_public_id` columns in Phase 5.
