# FEDONIX HRMS — Phase 5: Comprehensive Verification & Test Plan

**Testing Framework:** Vitest `4.1.0` (`vitest.config.ts`)  
**Existing Test Baseline (Must Remain 100% Green):** 18 test suites (15 default unit/security/migration suites + 3 gated live TiDB integration suites for Phases 2, 3, and 4 = 82 passing tests).  
**Safety Mandate:** Live TiDB tests are strictly gated behind `RUN_TIDB_INTEGRATION_TESTS=true`, create uniquely prefixed QA records only, track every created ID/sequence, and delete **only** their own QA test records in `afterAll()` — **never** running `TRUNCATE` or touching real company data, the 6 existing accounts, or prior production records.

---

## 1. Proposed Phase 5 Test Suites

| Test File | Execution Mode | Scope |
| :--- | :--- | :--- |
| `tests/money-phase5.test.ts` | Default (`pnpm test`) | Integer-paise precision (`₹0.01`, `₹199.99`, max cap, negatives), Cash/Bank/Consolidated math, Period Cash Flow, Salary Accrual/Payable/Advance/Bonus math, internal transfer zero-sum invariance. |
| `tests/validators-phase5.test.ts` | Default (`pnpm test`) | Zod schemas for accounts, opening balance & signed adjustments, operating expenses (blocking `"Salary"` category), other income, transfers (blocking `from === to`), employees, salary revisions, salary periods, salary payments, receipt pairs, calendar dates, and tampered-total stripping. |
| `tests/migrations-phase5.test.ts` | Default (`pnpm test`) | Verifies `0000`–`0003` remain byte-for-byte untouched, `0004_phase5_company_finance_salaries.sql` is registered in `_journal.json`, contains zero TiDB-incompatible DDL (`DEFAULT (now())`, triggers, procedures, `FULLTEXT`, `DROP`, `TRUNCATE`), uses signed `BIGINT`, and defines all critical FKs & unique constraints. |
| `tests/phase5-authorization-audit.test.ts` | Default (`pnpm test`) | 6-user equal operational access (`1 SUPER_ADMIN` + `5 MEMBER`), unauthenticated/deactivated `401`, Super Admin governance isolation (`403` on user management), Phase 5 `AUDIT_ACTIONS` presence, allowlist metadata scrubbing (`voidReason` & `revisionReason` preserved; raw `notes`/secrets stripped). |
| `tests/phase5-tidb-integration.test.ts` | Live TiDB (`RUN_TIDB_INTEGRATION_TESTS=true`) | Full transactional integration against live TiDB covering every cash-register, double-counting, reversal, salary revision, payroll concurrency, transfer, report reconciliation, audit rollback, IDOR, and 6-user access scenario with zero post-test residue. |

---

## 2. Detailed Test Case Matrix (Covering All Section 12 Requirements)

### 2.1 Opening Balance Tests
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `OB-01` | Record initial opening balance `₹50,000.00` on Primary Bank and `₹5,000.00` on Cash Drawer with effective date & description | Posts 2 `OPENING_BALANCE` (`PRIMARY`) rows in `company_ledger_entries`, logs `OPENING_BALANCE_RECORDED`, consolidated opening = `₹55,000.00`, monthly revenue = `₹0.00`. |
| `OB-02` | Record explicit `₹0.00` opening balance on a new UPI account | Accepted cleanly; `hasOpeningBalanceEntry = true`, distinct from an unconfigured account (`hasOpeningBalanceEntry = false`). |
| `OB-03` | Attempt to record a second `PRIMARY` opening balance for the same account | Rejected cleanly by service & `uq_company_ledger_source_entry`. |
| `OB-04` | Correct opening balance via positive (`+₹2,500.00`) and negative (`-₹1,000.00`) `OPENING_BALANCE_ADJUSTMENT` with mandatory reason | Appends immutable adjustment entry; original `PRIMARY` row untouched; effective opening balance updates accurately; `OPENING_BALANCE_ADJUSTED` audited; blank reason rejected. |

### 2.2 Project Receipt & Expense Synchronization + Double-Counting Prevention
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `SYNC-01` | Create Phase 4 project payment (`₹2,000.00`, UPI) via `createProjectPaymentService` | Inserts 1 `project_payments` row (`PAY-*`) AND 1 `company_ledger_entries` row (`source_type = PROJECT_PAYMENT`, `entry_role = PRIMARY`, `signed_amount_paise = +200_000`) on Primary Bank atomically. |
| `SYNC-02` | Create Phase 4 project expense (`₹500.00`, Cash) via `createProjectExpenseService` | Inserts 1 `project_expenses` row (`PEX-*`) AND 1 `company_ledger_entries` row (`source_type = PROJECT_EXPENSE`, `entry_role = PRIMARY`, `signed_amount_paise = -50_000`) on Cash Drawer atomically. |
| `SYNC-03` | Idempotency / duplicate-posting check: re-run `syncUnpostedProjectEntriesService` and attempt direct duplicate `(PROJECT_PAYMENT, id, PRIMARY)` insert | Backfill is a strict no-op (0 new rows); direct duplicate insert fails with `ER_DUP_ENTRY` on `uq_company_ledger_source_entry`. Project payment appears **exactly once** in company income; project expense appears **exactly once** in company expenditure. |
| `SYNC-04` | Verify project contract amount (`₹15,000.00`) is **not** added to company cash receipts | Creating/updating `projects.contract_amount_paise` creates 0 rows in `company_ledger_entries` and does not change Cash Balance or Monthly Income. |

### 2.3 Project Payment & Expense Voiding / Reversals vs. Actual Refunds
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `REV-01` | Void an active `project_payments` entry with valid `voidReason` | Marks `project_payments.voided_at`, preserves original `PRIMARY` ledger row intact, and atomically appends 1 `REVERSAL` (`OUTFLOW`, `-amount`, `reverses_entry_id = primary.id`). Net cash effect = `0`; Phase 4 project summary recalculates immediately. |
| `REV-02` | Void an active `project_expenses` entry with valid `voidReason` | Marks `project_expenses.voided_at`, preserves original `PRIMARY` ledger row, and atomically appends 1 `REVERSAL` (`INFLOW`, `+amount`, `reverses_entry_id = primary.id`). Net cash effect = `0`. |
| `REV-03` | Record actual `VENDOR_REFUND` (in `company_other_incomes`) and `CLIENT_REFUND` (in `company_ledger_entries`) on a later date | Original genuine payment/expense remains active (`voided_at IS NULL`); refund movement posts cleanly on the actual refund date, matching bank cash flow. |
| `REV-04` | Attempt duplicate void on an already-voided payment or expense | Fails cleanly; zero second `REVERSAL` entry created (`uq_company_ledger_source_entry` + guarded `WHERE voided_at IS NULL`). |

### 2.4 Company Operating Expenses & Other Company Income
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `CEXP-01` | Create operating expense with preset category (`Office Rent`) and custom category (`Coworking Pass`) | Allocates sequential `CEX-0001`, `CEX-0002`; posts 1 `PRIMARY` `OUTFLOW` each in `company_ledger_entries`; logs `COMPANY_EXPENSE_CREATED`; completely excluded from Phase 4 project expenses & project profit. |
| `CEXP-02` | Attempt to create a `company_expenses` entry with category `"Salary"` or `"Salaries"` | Rejected server-side to enforce salary double-counting prevention. |
| `CEXP-03` | Void an active `company_expenses` entry | Marks `voided_at`/`void_reason`; appends 1 `REVERSAL` `INFLOW` in `company_ledger_entries`; logs `COMPANY_EXPENSE_VOIDED`; restores account & consolidated cash balance. |
| `INC-01` | Create & void `company_other_incomes` (`SERVICE_INCOME`, `VENDOR_REFUND`, `INTEREST`) | Allocates `INC-0001`; posts `PRIMARY` `INFLOW` on create and `REVERSAL` `OUTFLOW` on void; counted in Monthly Income when active and neutralized when voided. |

### 2.5 Employees, Salary Revisions, Accrual & Payments
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `EMP-01` | Create employee linked to an existing `MEMBER` user AND create a second employee with `linked_user_id = NULL` (no login) | Both succeed with sequential `EMP-0001`, `EMP-0002`. Attempting to link the same `user_id` to a second employee fails cleanly (`uq_employees_linked_user`). |
| `SAL-01` | Create initial salary revision (`₹20,000.00`, effective `2026-06-01`), then add raise (`₹25,000.00`, effective `2026-12-01`) | First revision automatically gets `effective_to = '2026-11-30'` without altering its `2_000_000` paise amount; second revision has `effective_to = NULL`. Querying `2026-11` resolves `₹20,000.00`; querying `2026-12` resolves `₹25,000.00`. |
| `SAL-02` | Attempt overlapping/backdated salary revision (`effective_from <= latest.effective_from`) | Rejected cleanly; existing revision history unchanged. |
| `SAL-03` | Generate monthly `salary_periods` for `2026-12` (`Gross ₹25,000`, `Deductions ₹1,000`, `Net Payable ₹24,000`) | Creates `SPR-0001` with status `UNPAID`, `Remaining Payable = ₹24,000`. Creates **0 rows** in `company_ledger_entries`; Consolidated Cash Balance is **completely unchanged**. |
| `SAL-04` | Partial salary payment workflow: pay `₹10,000` (`PARTIAL`), then pay `₹14,000` (`PARTIAL`) | After first payout: `Paid = ₹10,000`, `Remaining = ₹14,000`, status `PARTIALLY_PAID`, Cash reduced by `₹10,000`. After second payout: `Paid = ₹24,000`, `Remaining = ₹0.00`, status `PAID`, Cash reduced by total `₹24,000`. |
| `SAL-05` | Duplicate / overpayment prevention: attempt another `REGULAR` or `PARTIAL` payout once `Remaining = ₹0.00` (or attempt `amount > remainingPayable`) | Strictly rejected server-side; zero ledger movement written. |
| `SAL-06` | Salary advance + recovery workflow: pay `₹5,000` `ADVANCE`, apply `₹5,000` deduction on month's `salary_periods`, pay remaining `₹15,000` `REGULAR` | Cash outflows total `₹5,000 + ₹15,000 = ₹20,000` (exact, zero double-counting); period status becomes `PAID`. |
| `SAL-07` | Bonus payout (`BONUS`, `₹3,000`) on a period with `₹10,000` remaining base salary | Cash decreases by `₹3,000`; `Remaining Base Payable` stays `₹10,000` (bonus does not falsely reduce owed base salary). |
| `SAL-08` | Void a salary payment (`SAL-0001`) | Marks `salary_payments.voided_at`, appends `REVERSAL` `INFLOW` in `company_ledger_entries`, restores `Remaining Payable`, updates status from `PAID` back to `PARTIALLY_PAID` / `UNPAID`, and logs `SALARY_PAYMENT_VOIDED`. |

### 2.6 Cash & Bank Accounts, Internal Transfers & Monthly Reporting
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `ACC-01` | Create additional `BANK` and `UPI` accounts; post transactions across Cash, Bank, and UPI | Account-wise balances match each account's exact `SUM(signed_amount_paise)`; `Cash + Bank + UPI === Consolidated Balance`. |
| `TRF-01` | Internal transfer of `₹5,000.00` from Primary Bank → Cash Drawer | Creates `TRF-0001` + 2 linked ledger entries (`TRANSFER_OUT -500_000`, `TRANSFER_IN +500_000`). Primary Bank decreases by `₹5,000`, Cash Drawer increases by `₹5,000`, **Consolidated Balance delta = `₹0.00`**, Monthly Income & Expenditure delta = `₹0.00`. |
| `TRF-02` | Attempt transfer where `fromAccountPublicId === toAccountPublicId` | Rejected cleanly by Zod & service. |
| `TRF-03` | Void internal transfer `TRF-0001` | Appends 2 linked reversal legs (`+500_000` to Bank, `-500_000` to Cash); both account balances revert cleanly; Consolidated Balance stays invariant. |
| `RPT-01` | End-to-end worked numerical example (Section 6 of `PHASE_5_ACCOUNTING_RULES.md`) | Monthly Income (`₹2,200.00`), Monthly Expenditure (`₹20,800.00`), Net Cash Flow (`-₹18,600.00`), Bank (`₹29,700.00`), Cash (`₹6,700.00`), Consolidated (`₹36,400.00`), Salary Payable (`₹8,000.00`), Project Profit (`₹14,500.00`) all match to the exact paise. |

### 2.7 Financial Precision, Concurrency, Fail-Closed Audit, Auth & IDOR
| ID | Test Case | Expected Result |
| :--- | :--- | :--- |
| `PREC-01` | Fractional paise (`₹0.01`, `₹199.99`), large values (`₹99,99,99,99,999.99` cap + overflow rejection), negative net cash flow & negative balances | Zero float drift (`19999 + 1 === 20000` paise = `₹200.00`), formatting produces `-₹0.01` / `₹0.00` (never `-₹0.00`), `> 2` decimals rejected. |
| `CONC-01` | Fire 5 simultaneous `createSalaryPaymentService` requests (`REGULAR` full amount) for the same unpaid `salary_period` | **Exactly 1 succeeds**, 4 fail cleanly; **exactly 1** `salary_payments` row, **1** `company_ledger_entries` row, and **1** `SALARY_PAYMENT_CREATED` audit event exist. |
| `CONC-02` | Fire 5 simultaneous `voidCompanyExpenseService` (and 5 simultaneous `voidSalaryPaymentService`) calls against the same active entry | **Exactly 1 succeeds**, 4 fail cleanly; **exactly 1** `REVERSAL` ledger entry and **1** void audit event exist. |
| `CONC-03` | Fire concurrent operating expense, other income, transfer, and salary creates simultaneously | Unique sequential codes (`CEX-*`, `INC-*`, `TRF-*`, `SAL-*`, `LDG-*`) allocated without collision via `runWithSequenceRetry()`. |
| `AUD-01` | Inject failing `auditWriterOverride` into `createCompanyExpenseService`, `voidCompanyExpenseService`, `createSalaryPaymentService`, `voidSalaryPaymentService`, `createAccountTransferService`, and `recordAccountOpeningBalanceService` | Every transaction rolls back completely — **0** sub-ledger rows, **0** `company_ledger_entries` rows, **0** mutated `voided_at` flags. |
| `SEC-01` | Six-user operational authorization test (`1 SUPER_ADMIN` + `5 MEMBER`) + unauthenticated / deactivated `401` | All 6 active accounts succeed on every Phase 5 operational workflow regardless of `project_assignments`; null/deactivated accounts fail with `401 UNAUTHORIZED`; `MEMBER` remains blocked (`403`) on `SUPER_ADMIN` user governance. |
| `SEC-02` | Cross-entity IDOR attempts (voiding Employee B's salary payment using Employee A's `employeePublicId`; passing mismatched `salaryPeriodPublicId` for another employee; passing browser-spoofed `netPayablePaise` / `remainingPayablePaise` / `consolidatedBalancePaise`) | All IDOR attempts fail cleanly with no cross-entity mutation; spoofed totals stripped by Zod and ignored by services. |
| `REG-01` | Run complete Phases 1–4 test suites (`tests/auth.test.ts` through `tests/phase4-tidb-integration.test.ts`) + `pnpm typecheck` + `pnpm lint` + `pnpm build` + static `.next/static` bundle scan | **100% pass** with zero regressions, zero TypeScript/ESLint errors, and zero Drizzle/server leaks in client chunks. |

---

## 3. Manual & Responsive UI Verification Checklist (Stage 6)

- Unauthenticated requests to `/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, `/finance/reports`, `/employees`, `/employees/[id]` all redirect `HTTP 307 -> /login`.
- Legacy placeholder paths `/finance/company`, `/salaries`, `/reports` redirect cleanly to `/finance`, `/finance/salaries`, `/finance/reports`.
- Sidebar active highlighting accurately highlights only the current route (`/finance` does **not** remain active on `/finance/projects` or `/finance/salaries`).
- All 8 Phase 5 routes render cleanly without horizontal overflow, text truncation bugs, or console/hydration errors at `375x812` (mobile cards), `768x1024` (tablet), and `1440x900` (desktop tables).
- Confirm all confirmation dialogs (`VoidCompanyEntryModal`, `VoidSalaryPaymentModal`, `OpeningBalanceAdjustmentModal`) require explicit reason input before enabling destructive/corrective submit actions.
