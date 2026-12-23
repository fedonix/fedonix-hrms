# FEDONIX HRMS — Phase 5 Company Finance & Salary Management Completion Report

**Project:** Fedonix Business Solutions — Internal HRMS  
**Phase:** 5 — Company Finance & Salary Management  
**Status:** Implemented & Verified Against Live TiDB Cloud (`fedonix_hrms`)  
**Date:** 2026-12-23

---

## 1. Summary of Delivered Functionality

Phase 5 delivers one authoritative, strictly append-only company financial ledger (`company_ledger_entries`), cash/bank account tracking, non-destructive opening balances & adjustments, internal transfers, company operating expenses, non-project company income, genuine project client refunds, a decoupled employee directory with immutable effective-dated salary revisions, monthly salary accrual vs. disbursement management, and strictly separated financial reports — with zero regressions across Phases 1–4.

### Approved Business Decisions Implemented

1. **Decision 1 — Two Default Financial Accounts (+ Extensible Bank/UPI Accounts):**
   - Bootstrapped idempotently via `ensureDefaultFinancialAccountsTx()`:
     - `ACC-0001` — `Primary Bank Account` (`BANK`, `is_default_bank = true`)
     - `ACC-0002` — `Company Cash Drawer` (`CASH`, `is_default_cash = true`)
   - Supports creating/archiving additional `BANK`, `CASH`, and `UPI` business accounts while preventing archival of the two default accounts.
   - Historical Phase 4 records with unknown accounts preserve `account_id = NULL` ("Unassigned Historical") during sync rather than inventing an account, and can be cleanly reconciled via `reconcileHistoricalLedgerAccountService`.
2. **Decision 2 — Six-Account Equal Operational Access:**
   - All 6 active accounts (`1 SUPER_ADMIN` + `5 MEMBER`) receive equal operational access (`requireMemberAccess()`) across Company Finance, Accounts, Opening Balances, Cash Register, Operating Expenses, Other Income, Employees, Salary Revisions, Payroll, and Reports.
   - `SUPER_ADMIN`-only governance isolation remains intact for user provisioning, role updates, and account deactivation (`requireSuperAdmin()`). `project_assignments` never restricts financial visibility or mutations.
3. **Decision 3 — Reversal Dates in IST:**
   - Voiding any erroneous transaction (project payment, project expense, project refund, company expense, other income, internal transfer, or salary payment) preserves the original `PRIMARY` ledger entry untouched and appends a compensating `REVERSAL` entry dated on the **actual IST void date** (`getCurrentBusinessDate(now)`), keeping previously closed monthly reports stable.
4. **Decision 4 — Genuine Client Refunds Linked to Project Payments:**
   - Implemented dedicated append-only `project_payment_refunds` (`RFD-0001`) linked to `project_payments.id` and `projects.id`, synced 1:1 to `company_ledger_entries` (`CLIENT_REFUND` `OUTFLOW`) on the actual refund date.
   - Preserves original `project_payments` rows untouched (and blocks voiding a payment that has active refunds).
   - Project Finance (`src/lib/money.ts`, `src/server/queries/finance.ts`, `ProjectFinanceSummaryCards.tsx`, `ProjectPaymentsSection.tsx`) now clearly distinguishes:
     - **Gross Payments Received**
     - **Client Refunds**
     - **Net Received** (`Gross − Refunds`)
     - **Outstanding Balance** (`max(0, Contract − Net Received)`)
     - **Available Project Cash** (`Net Received − Project Expenses`)
     - **Project Profit** (`Contract − Project Expenses`, preserved unchanged)
5. **Decision 5 — Salary Revisions & Monthly Payroll Accrual:**
   - Immutable effective-dated `employee_salary_revisions` never overwrites historical salary rates.
   - Salary revisions take effect from the 1st of a month; mid-month revision dates (`day > 01`) apply starting the **following month** (`getEffectivePayrollPeriodForRevision`), with zero automatic pro-rata calculation.
   - Supports batch monthly payroll generation (`salary_periods`, accrual-only with zero cash movement), authorized gross/deduction adjustments (requiring explicit reasons while leaving revision history untouched), partial payouts, advances, bonuses, and row-locked duplicate-salary prevention.
6. **Decision 6 — Optional Account Selection in Phase 4 Forms:**
   - Updated `AddPaymentModal` and `AddExpenseModal` (and `AddRefundModal`) with an optional account selector auto-defaulting `CASH` → `Company Cash Drawer` and non-cash methods (`UPI`, `BANK_TRANSFER`, `CARD`, `CHEQUE`, `OTHER`) → `Primary Bank Account`, while allowing selection of any active account.
7. **Decision 7 — Receipt Uploads Deferred to Phase 6:**
   - Included nullable `receipt_url` and `receipt_public_id` columns on `company_expenses` and `company_other_incomes` with server-side Cloudinary folder validation (`isValidCloudinaryAssetReference`) when supplied; zero live browser upload UI exposed in Phase 5.

---

## 2. Database Migration & Live TiDB Verification

- **Migration File:** [0004_phase5_company_finance_salaries.sql](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/src/db/migrations/0004_phase5_company_finance_salaries.sql)
- **Preserved Migrations:** `0000_spooky_bullseye.sql`, `0001_phase2_clients_projects.sql`, `0002_phase3_credential_vault.sql`, and `0003_phase4_project_finance.sql` remain byte-for-byte untouched.
- **TiDB Compatibility Verified:**
  - Zero `DEFAULT (now())`, zero triggers, zero stored procedures, zero `FULLTEXT`, zero `DROP`/`TRUNCATE`.
  - Every SQL identifier verified `<= 64` characters (including explicitly named FKs `fk_ledger_reverses_entry`, `fk_proj_refund_payment`, `fk_salary_period_revision`).
  - All monetary columns use signed `BIGINT` integer paise.
- **Additive Schema Additions:**
  - Altered existing Phase 4 tables: `project_payments.account_id`, `project_expenses.account_id` (nullable `BIGINT UNSIGNED`, `ON DELETE RESTRICT`, indexed).
  - Created 10 new tables: `financial_accounts`, `project_payment_refunds`, `company_ledger_entries` (with **`UNIQUE uq_company_ledger_source_entry (source_type, source_id, entry_role)`**), `company_expenses`, `company_other_incomes`, `account_transfers`, `employees` (with **`UNIQUE uq_employees_linked_user (linked_user_id)`**), `employee_salary_revisions` (with **`UNIQUE uq_emp_sal_rev_emp_from`**), `salary_periods` (with **`UNIQUE uq_salary_periods_emp_period (employee_id, period_key)`**), and `salary_payments`.
- **Live TiDB Verification (`fedonix_hrms`):**
  - `pnpm db:migrate` verified idempotent.
  - Live schema state: **23 tables** (22 app tables + `__drizzle_migrations`), **63 foreign keys**, **5 applied migrations**.
  - Verified clean post-test state with **zero test residue**: `users: 6`, `sessions: 3`, `system_settings: 3`, `audit_logs: 7`, `financial_accounts: 2` (`ACC-0001` Primary Bank Account, `ACC-0002` Company Cash Drawer), `code_sequences: 1` (`FIN_ACCOUNT = 2`), and `0` rows across all other business tables.

---

## 3. Files Created & Modified

### Created Files
- **Planning Docs:** `PHASE_5_ARCHITECTURE.md`, `PHASE_5_DATABASE_PLAN.md`, `PHASE_5_ACCOUNTING_RULES.md`, `PHASE_5_IMPLEMENTATION_PLAN.md`, `PHASE_5_TEST_PLAN.md`
- **Migration:** `src/db/migrations/0004_phase5_company_finance_salaries.sql`, `src/db/migrations/meta/0004_snapshot.json`
- **Validators:** `src/lib/validators/company-finance.ts`, `src/lib/validators/employees.ts`
- **Services:** `src/server/services/company-ledger.ts`, `src/server/services/company-accounts.ts`, `src/server/services/company-expenses.ts`, `src/server/services/company-income.ts`, `src/server/services/employees.ts`, `src/server/services/salaries.ts`
- **Server Actions:** `src/server/actions/company-finance.ts`, `src/server/actions/employees.ts`, `src/server/actions/salaries.ts`
- **Queries:** `src/server/queries/company-finance.ts`, `src/server/queries/employees.ts`, `src/server/queries/salaries.ts`, `src/server/queries/reports.ts`
- **App Router Pages & Loading States:**
  - `src/app/(dashboard)/finance/{page,loading}.tsx`
  - `src/app/(dashboard)/finance/company-expenses/{page,loading}.tsx`
  - `src/app/(dashboard)/finance/income/{page,loading}.tsx`
  - `src/app/(dashboard)/finance/cash-register/{page,loading}.tsx`
  - `src/app/(dashboard)/finance/salaries/{page,loading}.tsx`
  - `src/app/(dashboard)/finance/reports/{page,loading}.tsx`
  - `src/app/(dashboard)/employees/{page,loading}.tsx`
  - `src/app/(dashboard)/employees/[publicId]/{page,loading,not-found}.tsx`
- **UI Components:**
  - `src/components/finance/AddRefundModal.tsx`
  - `src/components/company-finance/{CompanyFinanceDashboardClient,CompanyExpensesClient,CompanyIncomeClient,CashRegisterClient,FinancialReportsClient}.tsx`
  - `src/components/employees/{EmployeesDirectoryClient,EmployeeDetailClient}.tsx`
  - `src/components/salaries/SalariesWorkspaceClient.tsx`
- **Tests:** `tests/migrations-phase5.test.ts`, `tests/money-phase5.test.ts`, `tests/validators-phase5.test.ts`, `tests/phase5-authorization-audit.test.ts`, `tests/phase5-tidb-integration.test.ts`
- **Completion Report:** `PHASE_5_COMPLETION_REPORT.md`

### Modified Files
- `src/lib/constants/enums.ts` — Added all Phase 5 client-safe enum constants and union types.
- `src/lib/dates.ts` — Added `YYYY-MM` period validation/parsing/formatting and `getEffectivePayrollPeriodForRevision()`.
- `src/lib/money.ts` — Added Decision 4 refund support in Project Finance calculations, signed INR delta parsing, salary period summary, cash position rollup, and period cash flow reconciliation.
- `src/lib/validators/finance.ts` — Added optional `accountPublicId` and client refund schemas.
- `src/db/schema/index.ts` & `src/db/migrations/meta/_journal.json` — Added Phase 5 tables, additive `account_id` columns, and migration entry.
- `src/server/codes/sequence.ts` — Registered 9 Phase 5 sequence keys/allocators and retryable constraint matches.
- `src/server/audit/index.ts` — Added 21 Phase 5 audit actions and strict allowlisted metadata builders.
- `src/server/services/finance.ts`, `src/server/queries/finance.ts`, `src/server/actions/finance.ts` — Added 1:1 `company_ledger_entries` sync, IST void reversals, `createProjectPaymentRefundService` / `voidProjectPaymentRefundService` (with TiDB `FOR UPDATE` current-read locking), and refund/account DTO fields.
- `src/server/actions/admin.ts` — Retired destructive Phase 1 `updateOpeningBalanceAction` overwrite.
- `src/lib/navigation.ts` & `src/components/layout/AppShell.tsx` — Added `exact` active-link matching and full Phase 5 Finance + Employees sidebar entries.
- `src/app/(dashboard)/finance/company/page.tsx`, `src/app/(dashboard)/salaries/page.tsx`, `src/app/(dashboard)/reports/page.tsx` — Converted legacy Phase 1 placeholders to server redirects (`/finance`, `/finance/salaries`, `/finance/reports`).
- `src/app/(dashboard)/page.tsx`, `src/app/(dashboard)/settings/page.tsx`, `src/components/settings/AdminSettingsPanels.tsx`, `src/app/(dashboard)/audit/page.tsx` — Updated Dashboard cash card, Settings opening-balance panel, and Audit badge tones.
- `src/app/(dashboard)/projects/[publicId]/finance/page.tsx`, `src/components/finance/{AddPaymentModal,AddExpenseModal,VoidLedgerEntryModal,ProjectFinanceSummaryCards,ProjectPaymentsSection,ProjectFinanceClient}.tsx` — Integrated Decision 4 client refund workflow and Decision 6 optional account selector.
- `vitest.config.ts` & `tests/phase4-tidb-integration.test.ts` — Serialized live TiDB test file execution to prevent cross-suite DB races and updated Phase 4 test cleanup for synced ledger rows.
- `PROJECT_STATUS.md` — Updated to Phase 5 verified status.

---

## 4. Concurrency & Security Hardening Highlight

During Stage 6 live TiDB concurrency verification (`5 simultaneous REGULAR salary payout calls` against one unpaid `salary_period`), TiDB's Snapshot Isolation (`REPEATABLE READ`) revealed that plain `SELECT SUM(...)` inside a transaction reads stale snapshots even after locking the parent `salary_periods` row. Both `createSalaryPaymentService` / `updateSalaryPeriodService` and `createProjectPaymentRefundService` were hardened to execute `SELECT ... FOR UPDATE` current-reads on the child payout/refund rows under the parent lock — verified live with **5 simultaneous payout calls yielding exactly 1 success, 4 clean rejections, 1 ledger row, and 1 audit event**.

---

## 5. Automated Test, Build, Security & Responsive QA Results

| Gate | Command / Verification | Result |
| :--- | :--- | :--- |
| TypeScript Strict | `pnpm typecheck` | **PASS** (0 errors) |
| ESLint | `pnpm lint` | **PASS** (0 errors, 0 warnings) |
| Default Test Suite (Phases 1–5) | `pnpm test` | **PASS** (19/19 active suites, **86/86 passed**; 11 live-DB tests gated) |
| Full Live TiDB Integration Suite (Phases 1–5) | `RUN_TIDB_INTEGRATION_TESTS=true pnpm test` | **PASS** (**23/23 suites, 97/97 passed**; zero residue left in TiDB) |
| Production Build | `pnpm build` | **PASS** (Next.js 16.5.3 Turbopack, **35 routes** + Proxy) |
| Static Client Bundle Leak Scan | `.next/static/**/*.js` scan (**42 chunks**) | **PASS** (**0** Drizzle/mysql2/schema/DB/salary/secret leaks; 3 benign Phase 1/3 setup-instruction strings verified) |
| Live Server Unauth Redirects (`http://localhost:3105`) | 10 routes (`/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, `/finance/reports`, `/employees`, `/finance/company`, `/salaries`, `/reports`) | **PASS** (**10/10** redirected cleanly to `/login`; 0 JS/React runtime errors) |
| Live Responsive Visual QA (`http://localhost:3105`) | `375×812` (Mobile), `768×1024` (Tablet), `1440×900` (Desktop) | **PASS** (0 horizontal/vertical overflow, clean dark theme & contrast, 0 clipping, 0 JS/React errors) |

---

## 6. Remaining Manual Actions & Known Limitations

1. **Authenticated Interactive UI Walkthrough:** Live browser QA ran strictly unauthenticated (no credentials supplied to browser automation). The operator should sign in and perform one quick walkthrough across `/finance`, `/finance/cash-register` (setting real initial Bank & Cash Drawer opening balances), `/finance/company-expenses`, `/finance/income`, `/employees`, `/finance/salaries`, `/finance/reports`, and `/projects/[id]/finance` (refund + account selector).
2. **Production Migration Rollout:** Take a logical backup of production TiDB before running `pnpm db:migrate` to apply additive `0004_phase5_company_finance_salaries.sql`, then re-run `pnpm db:migrate` once to confirm idempotency. No new environment variables are required for Phase 5.
3. **Carryover Deferred Items:**
   - **Live Receipt Upload UI (Decision 7):** Deferred to Phase 6 (alongside Cloudinary SHA-1/SHA-256 verification & sign-route rate limiting).
   - **Brand Favicon (`src/app/icon.png`):** Carryover from Phase 1 causing a benign `404` on `/favicon.ico` on initial load.
