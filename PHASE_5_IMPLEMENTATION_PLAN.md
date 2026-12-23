# FEDONIX HRMS — Phase 5: Staged Implementation Plan

**Prerequisite:** Explicit owner approval of the Phase 5 Planning Deliverables and resolution of the open decisions listed in Section 9 of [PHASE_5_ARCHITECTURE.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/PHASE_5_ARCHITECTURE.md).  
**Execution Principle:** Strictly additive, vertically verified stages that keep Phases 1–4 green at every stage boundary.

---

## Stage Overview

```mermaid
flowchart LR
    S1["Stage 1\nSchema, TiDB Migration,\nEnums, Sequences & Money"] --> S2["Stage 2\nLedger Core, Accounts,\nOpening Balance, Transfers\n& Phase 4 Sync"]
    S2 --> S3["Stage 3\nCompany Operating Expenses\n& Other Company Income"]
    S3 --> S4["Stage 4\nEmployees, Salary Revisions,\nPayroll Periods & Payments"]
    S4 --> S5["Stage 5\nQueries, Reports &\nAll Phase 5 UI Pages"]
    S5 --> S6["Stage 6\nUnit + Live TiDB Tests,\nRegression, Build & QA"]
```

---

## Stage 1 — Enums, Drizzle Schema, TiDB Migration, Money & Date Extensions

**Goal:** Establish the additive database foundation and pure TypeScript math/date/sequence primitives with zero regressions to Phases 1–4.

### Files to Modify
1. `src/lib/constants/enums.ts` — Add `FINANCIAL_ACCOUNT_TYPES`, `FINANCIAL_ACCOUNT_STATUSES`, `LEDGER_ENTRY_DIRECTIONS`, `LEDGER_SOURCE_TYPES`, `LEDGER_ENTRY_ROLES`, `OTHER_INCOME_TYPES`, `EMPLOYEE_STATUSES`, `SALARY_PAYMENT_KINDS`, and their TypeScript union types.
2. `src/db/schema/index.ts` — Add nullable `accountId` + index to `projectPayments` and `projectExpenses`; define the 9 new tables (`financialAccounts`, `companyLedgerEntries`, `companyExpenses`, `companyOtherIncomes`, `accountTransfers`, `employees`, `employeeSalaryRevisions`, `salaryPeriods`, `salaryPayments`), their FKs, unique constraints, composite indexes, and inferred types.
3. `src/lib/money.ts` — Add pure `BigInt` calculation helpers:
   - `calculateSalaryPeriodSummary()` (`gross`, `deductions`, `netPayable`, `paidTowardBase`, `remainingPayable`, `bonusesPaid`, `status`)
   - `calculateCompanyCashPosition()` (`cashBalancePaise`, `bankBalancePaise`, `upiBalancePaise`, `consolidatedBalancePaise`, `openingBalancePaise`)
   - `calculatePeriodCashFlowSummary()` (`projectReceipts`, `otherIncome`, `totalIncome`, `projectExpenses`, `companyExpenses`, `salaryPaid`, `clientRefunds`, `totalExpenditure`, `netCashFlow`, `periodOpeningCash`, `periodClosingCash`)
   - Support signed delta parsing helper (`parseSignedInrDeltaToPaise`) for non-destructive opening balance adjustments.
4. `src/lib/dates.ts` — Add `isValidSalaryPeriod(periodKey)`, `getCurrentBusinessMonth()`, `getMonthDateRange(periodKey)`, `parseSalaryPeriod(periodKey)`, and `formatSalaryPeriod(periodKey)`.
5. `src/server/codes/sequence.ts` — Register sequence keys & formatters (`FIN_ACCOUNT` → `ACC-0001`, `LEDGER_ENTRY` → `LDG-000001`, `COMPANY_EXPENSE` → `CEX-0001`, `COMPANY_INCOME` → `INC-0001`, `ACCOUNT_TRANSFER` → `TRF-0001`, `EMPLOYEE` → `EMP-0001`, `SALARY_PERIOD` → `SPR-0001`, `SALARY_PAYMENT` → `SAL-0001`) and register their unique constraints in `isRetryableTransactionError()`.
6. `src/server/audit/index.ts` — Add Phase 5 `AUDIT_ACTIONS` (`FINANCIAL_ACCOUNT_CREATED`, `FINANCIAL_ACCOUNT_UPDATED`, `FINANCIAL_ACCOUNT_ARCHIVED`, `FINANCIAL_ACCOUNT_RESTORED`, `OPENING_BALANCE_RECORDED`, `OPENING_BALANCE_ADJUSTED`, `COMPANY_EXPENSE_CREATED`, `COMPANY_EXPENSE_VOIDED`, `COMPANY_INCOME_CREATED`, `COMPANY_INCOME_VOIDED`, `ACCOUNT_TRANSFER_CREATED`, `ACCOUNT_TRANSFER_VOIDED`, `CLIENT_REFUND_RECORDED`, `EMPLOYEE_CREATED`, `EMPLOYEE_UPDATED`, `EMPLOYEE_STATUS_CHANGED`, `SALARY_REVISION_CREATED`, `SALARY_PERIOD_CREATED`, `SALARY_PERIOD_UPDATED`, `SALARY_PAYMENT_CREATED`, `SALARY_PAYMENT_VOIDED`) and strict allowlist metadata builders (`buildSafeCompanyFinanceAuditMetadata`, `buildSafeEmployeeSalaryAuditMetadata`).

### Files to Create
- `src/db/migrations/0004_phase5_company_finance_salaries.sql` + `0004_snapshot.json` (generated via `pnpm db:generate --name phase5_company_finance_salaries`).
- `src/lib/validators/company-finance.ts` — Zod schemas for accounts, opening balances, opening balance adjustments, operating expenses, other income, client refunds, internal transfers, and cash-register/report filters.
- `src/lib/validators/employees.ts` — Zod schemas for employees, salary revisions, salary periods, batch payroll generation, and salary payments/voids.

### Stage 1 Verification Gate
- `tests/migrations-phase5.test.ts` passes (verifies `0000`–`0003` untouched, `0004` TiDB-safe).
- `pnpm db:migrate` applies cleanly to dev TiDB and passes immediate idempotency re-run.
- `pnpm typecheck` and existing Phase 1–4 `pnpm test` pass 100%.

---

## Stage 2 — Authoritative Ledger Engine, Accounts, Opening Balance, Transfers & Phase 4 Sync

**Goal:** Build the central cash-register engine and connect existing Phase 4 project payments/expenses 1:1 into `company_ledger_entries` with zero double-counting.

### Files to Create
- `src/server/services/company-ledger.ts` — Internal transactional posting primitives (always executed inside caller's `tx`):
  - `ensureDefaultFinancialAccountsTx(tx, actor)` — Idempotently guarantees Default Bank & Default Cash accounts exist.
  - `resolveAccountForTransactionTx(tx, accountPublicId, paymentMethod)` — Resolves explicit `accountPublicId` (asserting `ACTIVE` status) or falls back cleanly (`CASH` → Default Cash Drawer, else → Default Bank Account).
  - `postPrimaryLedgerEntryTx(tx, payload)` — Inserts `PRIMARY` row with `LDG-000001` code protected by `uq_company_ledger_source_entry`.
  - `postReversalLedgerEntryTx(tx, payload)` — Looks up original `PRIMARY` entry under `FOR UPDATE`, appends linked `REVERSAL` entry (`reverses_entry_id = primary.id`, opposite sign) protected by `uq_company_ledger_source_entry`.
  - `syncUnpostedProjectEntriesService(actor, ctx)` — Idempotent backfill utility for any pre-Phase-5 active `project_payments` / `project_expenses` and Phase 1 `system_settings.company_opening_balance`.
- `src/server/services/company-accounts.ts` — Public services:
  - `createFinancialAccountService`, `updateFinancialAccountService`, `archiveFinancialAccountService`, `restoreFinancialAccountService`
  - `recordAccountOpeningBalanceService` (allows `₹0.00` explicitly; blocks duplicate `PRIMARY` opening balance)
  - `adjustAccountOpeningBalanceService` (immutable positive/negative adjustment with mandatory `reason`)
  - `createAccountTransferService`, `voidAccountTransferService` (2 atomic legs / 2 atomic reversals)
  - `recordClientRefundService` (actual client refund cash outflow distinct from voiding)

### Files to Modify
- `src/lib/validators/finance.ts` — Add optional `accountPublicId` to `createProjectPaymentSchema` and `createProjectExpenseSchema`.
- `src/server/services/finance.ts` — Inside existing `db.transaction()` blocks:
  - `createProjectPaymentService`: resolve `accountId`, save on `project_payments`, call `postPrimaryLedgerEntryTx(...)`.
  - `voidProjectPaymentService`: after guarded void update, call `postReversalLedgerEntryTx(...)`.
  - `createProjectExpenseService`: resolve `accountId`, save on `project_expenses`, call `postPrimaryLedgerEntryTx(...)`.
  - `voidProjectExpenseService`: after guarded void update, call `postReversalLedgerEntryTx(...)`.
- `src/server/actions/admin.ts` — Retire destructive overwrite in `updateOpeningBalanceAction` (reject with guidance to use immutable Opening Balance adjustment once Phase 5 ledger is active, preserving safety for any stale client).

### Stage 2 Verification Gate
- Re-run Phase 4 `tests/phase4-tidb-integration.test.ts` (verifying backward compatibility when `accountPublicId` is omitted and confirming every Phase 4 payment/expense/void syncs 1:1 with `company_ledger_entries`).

---

## Stage 3 — Company Operating Expenses & Other Company Income Services

**Goal:** Implement append-only sub-ledgers for operating expenses and non-project receipts, each atomically synchronized with `company_ledger_entries` and `audit_logs`.

### Files to Create
- `src/server/services/company-expenses.ts`:
  - `createCompanyExpenseService` (blocks `"Salary"` / `"Salaries"` category server-side; validates optional Cloudinary receipt reference when supplied; inserts `company_expenses` + `company_ledger_entries` `PRIMARY` `OUTFLOW` + `COMPANY_EXPENSE_CREATED` audit log atomically).
  - `voidCompanyExpenseService` (row-locked `FOR UPDATE` + guarded `WHERE voided_at IS NULL` + `affectedRows === 1` + appends `company_ledger_entries` `REVERSAL` `INFLOW` + `COMPANY_EXPENSE_VOIDED` audit log atomically).
- `src/server/services/company-income.ts`:
  - `createCompanyOtherIncomeService` (inserts `company_other_incomes` + `company_ledger_entries` `PRIMARY` `INFLOW` + `COMPANY_INCOME_CREATED` audit log atomically).
  - `voidCompanyOtherIncomeService` (row-locked guarded void + appends `company_ledger_entries` `REVERSAL` `OUTFLOW` + `COMPANY_INCOME_VOIDED` audit log atomically).
- `src/server/actions/company-finance.ts` — `"use server"` actions calling `requireMemberAccess()`, capturing `RequestContext`, invoking Stage 2 & Stage 3 services, and revalidating `/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/reports`, `/audit`, and `/`.

---

## Stage 4 — Employees, Salary Revisions, Salary Periods & Salary Payments

**Goal:** Implement the complete decoupled staff model, immutable effective-dated salary history, monthly accrual obligations, and concurrency-safe salary disbursements.

### Files to Create
- `src/server/services/employees.ts`:
  - `createEmployeeService` — Generates `EMP-0001`, validates optional `linkedUserPublicId` uniqueness (never requires a login user), optionally creates the initial `employee_salary_revisions` row inside the **same transaction**, and writes `EMPLOYEE_CREATED` (+ `SALARY_REVISION_CREATED` if provided).
  - `updateEmployeeService` — Updates contact/designation/department/exit date/status/optional linked user with `EMPLOYEE_UPDATED` / `EMPLOYEE_STATUS_CHANGED` audit logs.
  - `createSalaryRevisionService` — Locks parent `employees` row (`FOR UPDATE`), verifies non-overlapping date range (`effective_from > latest.effective_from`), automatically sets `effective_to = addCalendarDays(effectiveFrom, -1)` on any open prior revision, appends the new immutable revision row, and logs `SALARY_REVISION_CREATED`.
- `src/server/services/salaries.ts`:
  - `createOrGenerateSalaryPeriodsService` — Generates `salary_periods` (`SPR-0001`) for a single employee or batch for all `ACTIVE` eligible employees for `periodKey` (`YYYY-MM`), resolving each employee's exact historical `employee_salary_revisions` row, skipping already-existing `(employee_id, period_key)` rows cleanly (idempotent), and posting **zero** cash ledger rows.
  - `updateSalaryPeriodDeductionsService` — Locks `salary_periods` row, verifies `newNetPayable >= alreadyPaidTowardBase` (cannot reduce net payable below cash already paid!), updates `deductions_paise`, `deduction_reason`, and `net_payable_paise`, and logs `SALARY_PERIOD_UPDATED`.
  - `createSalaryPaymentService` — Locks `salary_periods` (if period-linked) and `employees`, validates `payment_kind` rules (`REGULAR` / `PARTIAL` / `ADJUSTMENT` cannot exceed `remainingPayablePaise`; duplicate full `REGULAR` blocked; `ADVANCE` and `BONUS` supported cleanly), validates active `account_id`, allocates `SAL-0001`, inserts `salary_payments`, posts 1 `PRIMARY` `OUTFLOW` to `company_ledger_entries`, and logs `SALARY_PAYMENT_CREATED` atomically.
  - `voidSalaryPaymentService` — Locks `salary_payments` row (`FOR UPDATE`), asserts relational ownership (`employeeId`), executes guarded `WHERE voided_at IS NULL` (`affectedRows === 1`), posts 1 `REVERSAL` `INFLOW` to `company_ledger_entries`, and logs `SALARY_PAYMENT_VOIDED` atomically.
- `src/server/actions/employees.ts` — `"use server"` actions for employee directory & salary revisions.
- `src/server/actions/salaries.ts` — `"use server"` actions for salary periods, deductions, payouts, and voids (revalidating `/finance/salaries`, `/employees`, `/employees/[publicId]`, `/finance`, `/finance/cash-register`, `/finance/reports`, `/audit`, `/`).

---

## Stage 5 — Queries, Financial Reports, Navigation & Responsive UI

**Goal:** Deliver all 8 Phase 5 UI routes, update navigation and dashboard cards, and convert Phase 1 placeholders to clean redirects.

### Query Layer to Create
- `src/server/queries/company-finance.ts` — `getCompanyFinanceDashboard()`, `listFinancialAccountsWithBalances()`, `listCashRegisterEntries()`, `listCompanyExpenses()`, `listDistinctCompanyExpenseCategories()`, `listCompanyOtherIncomes()`, `listAccountTransfers()`.
- `src/server/queries/employees.ts` — `listEmployees()`, `getEmployeeProfileWithSalaryHistory(publicId)`, `listUnlinkedUsersForEmployeeSelect()`.
- `src/server/queries/salaries.ts` — `getMonthlySalaryWorkspace(periodKey)`, `listEmployeeSalaryHistory(employeePublicId)`.
- `src/server/queries/reports.ts` — `getFinancialReports(filter)` returning strictly separated datasets:
  1. Actual Cash Flow Report (Monthly / Quarterly / Yearly / Custom range, opening & closing cash reconciliation)
  2. Project Profitability Report (Accrual / Contractual — reusing Phase 4 metrics)
  3. Company Operating Expenses Report (Category & Account breakdown)
  4. Salary Accrual vs. Disbursement Report (Accrued, Paid, Unpaid Payable, Advances, Bonuses)

### UI Pages & Loading Skeletons to Create
- `src/app/(dashboard)/finance/{page,loading}.tsx` — Company Finance Dashboard (`/finance`)
- `src/app/(dashboard)/finance/company-expenses/{page,loading}.tsx` — Company Operating Expenses
- `src/app/(dashboard)/finance/income/{page,loading}.tsx` — Other Company Income
- `src/app/(dashboard)/finance/cash-register/{page,loading}.tsx` — Daily Cash Register, Accounts, Opening Balance & Transfers
- `src/app/(dashboard)/finance/salaries/{page,loading}.tsx` — Monthly Salary Management
- `src/app/(dashboard)/finance/reports/{page,loading}.tsx` — Financial Reports
- `src/app/(dashboard)/employees/{page,loading}.tsx` — Employee Directory
- `src/app/(dashboard)/employees/[publicId]/{page,loading,not-found}.tsx` — Employee Profile & Salary Revision History

### UI Components to Create
- `src/components/company-finance/` — `CompanyFinanceDashboardClient.tsx`, `CompanyExpensesClient.tsx`, `AddCompanyExpenseModal.tsx`, `CompanyIncomeClient.tsx`, `AddCompanyIncomeModal.tsx`, `CashRegisterClient.tsx`, `AccountFormModal.tsx`, `OpeningBalanceModal.tsx`, `OpeningBalanceAdjustmentModal.tsx`, `AccountTransferModal.tsx`, `ClientRefundModal.tsx`, `VoidCompanyEntryModal.tsx`, `FinancialReportsClient.tsx`.
- `src/components/employees/` — `EmployeesDirectoryClient.tsx`, `EmployeeFormModal.tsx`, `EmployeeDetailClient.tsx`, `AddSalaryRevisionModal.tsx`.
- `src/components/salaries/` — `SalariesWorkspaceClient.tsx`, `GeneratePayrollModal.tsx`, `EditSalaryDeductionsModal.tsx`, `RecordSalaryPaymentModal.tsx`, `VoidSalaryPaymentModal.tsx`.

### Existing UI Files to Update Cleanly
- `src/lib/navigation.ts` & `src/components/layout/AppShell.tsx` — Add `exact?: boolean` active-link matching for `/finance`; add `Employees` (`/employees`) and full `Finance` sub-navigation without `phaseLabel: "Phase 5"`.
- `src/app/(dashboard)/finance/company/page.tsx` → `redirect("/finance")`.
- `src/app/(dashboard)/salaries/page.tsx` → `redirect("/finance/salaries")`.
- `src/app/(dashboard)/reports/page.tsx` → `redirect("/finance/reports")`.
- `src/app/(dashboard)/page.tsx` — Upgrade Dashboard cash card to display live Consolidated Cash Balance & Opening Balance from Phase 5 queries.
- `src/app/(dashboard)/settings/page.tsx` & `src/components/settings/AdminSettingsPanels.tsx` — Replace destructive Opening Balance overwrite form with read-only summary + link to `/finance/cash-register`.
- `src/app/(dashboard)/audit/page.tsx` — Add badge tone styling for new Phase 5 actions (`OPENING_BALANCE`, `TRANSFER`, `SALARY`, `REFUND`).
- `src/components/finance/AddPaymentModal.tsx` & `src/components/finance/AddExpenseModal.tsx` (optional per Decision #6) — Add optional `Account` dropdown defaulting cleanly by `paymentMethod`.

---

## Stage 6 — Automated Testing, Regression Suite, Bundle Scan & Responsive QA

1. Author and run all Phase 5 unit tests and live TiDB integration tests detailed in [PHASE_5_TEST_PLAN.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/PHASE_5_TEST_PLAN.md).
2. Run full Phases 1–5 regression suite:
   - `pnpm typecheck` (0 errors)
   - `pnpm lint` (0 errors, 0 warnings)
   - `pnpm test` (default suite)
   - `RUN_TIDB_INTEGRATION_TESTS=true pnpm test` (full live TiDB suite with guaranteed zero residue cleanup)
   - `pnpm build` (Next.js 16.5.3 Turbopack production build)
3. Run static `.next/static/**/*.js` client bundle leak scan (0 Drizzle/schema/DB/secret leaks).
4. Verify live responsive UI rendering and zero console/hydration errors at `375x812`, `768x1024`, and `1440x900`.
5. Update `PROJECT_STATUS.md` and produce `PHASE_5_COMPLETION_REPORT.md`.
