# FEDONIX HRMS — Phase 5: Accounting Rules, Formulas & Source-of-Truth Specification

**Scope:** Authoritative accounting definitions, integer-paise mathematical formulas, source-of-truth boundaries, double-counting prevention, reversal vs. refund treatment, and accrual-vs-cash separation for FEDONIX HRMS Phases 4 & 5.

---

## 1. Fundamental Accounting Principles

1. **Integer Paise Precision Only (`src/lib/money.ts`):**
   - Every monetary amount is stored in TiDB as a **signed `BIGINT`** representing exact integer paise (`₹1.00 = 100 paise`).
   - All parsing (`parseInrToPaise`), summation, subtraction, and Indian-grouped formatting (`formatPaiseToInr`) use `BigInt` intermediate arithmetic. JavaScript floating-point math (`number / 100`, `parseFloat`, `.toFixed(2)`) is strictly prohibited.
   - Single-entry maximum cap: `MAX_MONETARY_AMOUNT_PAISE = 9_999_999_999_999` (`₹99,99,99,99,999.99`).
   - Negative signed values are supported cleanly (`-₹500.00`, never `-₹0.00`) for net cash flow, negative project cash/profit, overdraft/negative cash balances, and negative opening-balance adjustments.
2. **Strict Separation of Financial Concepts (Never Conflated):**

| Concept | Accounting Basis | Authoritative Source | Includes Opening Balance? | Includes Unpaid Client Contracts? | Includes Unpaid Salaries? |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Project Profit** (Phase 4) | Accrual / Contractual | `projects.contract_amount_paise` − active `project_expenses` | No | Yes (agreed contract) | No |
| **Outstanding Client Receivables** (Phase 4) | Accrual / Contractual | `SUM(max(0, contract - active project_payments))` | No | Yes | No |
| **Company Cash Balance** (Cash / Bank / Consolidated) | **Cash Basis** | `SUM(company_ledger_entries.signed_amount_paise)` | **Yes** | **No** | **No** |
| **Net Monthly Cash Flow** | **Cash Basis** | Period Cash Inflows − Period Cash Outflows (excl. opening balances & internal transfers) | **No** | **No** | **No** |
| **Unpaid Salary Liability (Salary Payable)** | **Accrual Liability** | `SUM(salary_periods.net_payable_paise)` − active base `salary_payments` | No | No | **Yes** |
| **Company Net Operating Position (Cash-Basis Operating Surplus)** | **Cash Basis** | `(Project Receipts + Other Company Income) - (Project Expenses + Company Operating Expenses + Salary Paid + Client Refunds)` | **No** | **No** | **No** |
| **Company Accrual Profit Estimate (Informational)** | **Accrual Basis** | `(Total Project Profit + Other Company Income) - (Company Operating Expenses + Salary Accrued + Salary Bonuses)` | **No** | Yes | **Yes** |

> **Golden Rule:** Never add `projects.contract_amount_paise` to cash receipts, never count `OPENING_BALANCE` as revenue or monthly income, never treat unpaid `salary_periods` as cash outflows, and never treat internal `ACCOUNT_TRANSFER` movements as income or expenditure.

---

## 2. Source-of-Truth & Single-Entry Synchronization Matrix

Every financial event has **exactly one** authoritative operational entry point and **at most one** primary cash posting in `company_ledger_entries` enforced by `UNIQUE (source_type, source_id, entry_role)`:

| Event | Operational Entry Point (Source Table) | Posts to `company_ledger_entries`? | Ledger `source_type` | Ledger `entry_role` & `direction` | Duplicate Prevention Mechanism |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Project Contract Set / Updated** | `projects.contract_amount_paise` (Phase 4) | **NO** (Contractual only) | — | — | Not a cash event |
| **Client Project Payment** | `project_payments` (Phase 4) | **YES** (Atomic Tx) | `PROJECT_PAYMENT` | `PRIMARY` → `INFLOW` (`+amt`) | `UNIQUE(PROJECT_PAYMENT, pp.id, PRIMARY)` + generic `/finance/income` has no project-payment hook |
| **Void Project Payment** | `project_payments.voided_at` (Phase 4) | **YES** (Atomic Tx) | `PROJECT_PAYMENT` | `REVERSAL` → `OUTFLOW` (`-amt`) | `WHERE voided_at IS NULL` + `UNIQUE(PROJECT_PAYMENT, pp.id, REVERSAL)` |
| **Direct Project Expense** | `project_expenses` (Phase 4) | **YES** (Atomic Tx) | `PROJECT_EXPENSE` | `PRIMARY` → `OUTFLOW` (`-amt`) | `UNIQUE(PROJECT_EXPENSE, pe.id, PRIMARY)` |
| **Void Project Expense** | `project_expenses.voided_at` (Phase 4) | **YES** (Atomic Tx) | `PROJECT_EXPENSE` | `REVERSAL` → `INFLOW` (`+amt`) | `WHERE voided_at IS NULL` + `UNIQUE(PROJECT_EXPENSE, pe.id, REVERSAL)` |
| **Company Operating Expense** | `company_expenses` (Phase 5) | **YES** (Atomic Tx) | `COMPANY_EXPENSE` | `PRIMARY` → `OUTFLOW` (`-amt`) | `UNIQUE(COMPANY_EXPENSE, ce.id, PRIMARY)` + server blocks `"Salary"`/`"Salaries"` category |
| **Void Company Expense** | `company_expenses.voided_at` (Phase 5) | **YES** (Atomic Tx) | `COMPANY_EXPENSE` | `REVERSAL` → `INFLOW` (`+amt`) | `WHERE voided_at IS NULL` + `UNIQUE(COMPANY_EXPENSE, ce.id, REVERSAL)` |
| **Other Company Income / Vendor Refund** | `company_other_incomes` (Phase 5) | **YES** (Atomic Tx) | `OTHER_INCOME` | `PRIMARY` → `INFLOW` (`+amt`) | `UNIQUE(OTHER_INCOME, oi.id, PRIMARY)` |
| **Void Other Company Income** | `company_other_incomes.voided_at` (Phase 5) | **YES** (Atomic Tx) | `OTHER_INCOME` | `REVERSAL` → `OUTFLOW` (`-amt`) | `WHERE voided_at IS NULL` + `UNIQUE(OTHER_INCOME, oi.id, REVERSAL)` |
| **Salary Revision** | `employee_salary_revisions` (Phase 5) | **NO** (Rate history only) | — | — | `UNIQUE(employee_id, effective_from)` + range lock |
| **Monthly Salary Accrual** | `salary_periods` (Phase 5) | **NO** (Unpaid liability) | — | — | `UNIQUE(employee_id, period_key)` |
| **Salary Disbursement** | `salary_payments` (Phase 5) | **YES** (Atomic Tx) | `SALARY_PAYMENT` | `PRIMARY` → `OUTFLOW` (`-amt`) | `UNIQUE(SALARY_PAYMENT, sp.id, PRIMARY)` + row-locked remaining payable check (never duplicated into `company_expenses`) |
| **Void Salary Disbursement** | `salary_payments.voided_at` (Phase 5) | **YES** (Atomic Tx) | `SALARY_PAYMENT` | `REVERSAL` → `INFLOW` (`+amt`) | `WHERE voided_at IS NULL` + `UNIQUE(SALARY_PAYMENT, sp.id, REVERSAL)` |
| **Initial Account Opening Balance** | `company_ledger_entries` (Phase 5) | **YES** (Direct Post) | `OPENING_BALANCE` | `PRIMARY` → `INFLOW` (`+amt`, `>= 0`) | `UNIQUE(OPENING_BALANCE, account.id, PRIMARY)` |
| **Opening Balance Correction** | `company_ledger_entries` (Phase 5) | **YES** (Immutable Adj) | `OPENING_BALANCE_ADJUSTMENT` | `PRIMARY` → `INFLOW` (`+Δ`) or `OUTFLOW` (`-Δ`) | Mandatory `reason`; original entry preserved untouched |
| **Internal Account Transfer** | `account_transfers` (Phase 5) | **YES** (2 Atomic Legs) | `ACCOUNT_TRANSFER` | `TRANSFER_OUT` (`-amt`) + `TRANSFER_IN` (`+amt`) | `from_account_id !== to_account_id` + `UNIQUE(..., TRANSFER_OUT/IN)`; net consolidated cash delta `= 0` |
| **Void Internal Account Transfer** | `account_transfers.voided_at` (Phase 5) | **YES** (2 Atomic Reversals) | `ACCOUNT_TRANSFER` | `TRANSFER_REVERSAL_IN` (`+amt`) + `TRANSFER_REVERSAL_OUT` (`-amt`) | `WHERE voided_at IS NULL`; net consolidated cash delta `= 0` |
| **Client Refund Paid Out** | `company_ledger_entries` (Phase 5) | **YES** (Direct Post) | `CLIENT_REFUND` | `PRIMARY` → `OUTFLOW` (`-amt`) | Distinct from voiding; mandatory `reason` & optional `project_id` |

---

## 3. Voiding vs. Reversal vs. Actual Refund Rules

A critical accounting distinction enforced by Phase 5:

### 3.1 Scenario A — Cancelled / Erroneous Record (Data-Entry Mistake)
*Examples:* A ₹2,000 client payment was accidentally entered twice; an electricity bill of ₹1,850 was mistyped as ₹18,500; a salary payout was recorded against the wrong bank account.
- **Action:** **Void** the erroneous sub-ledger entry with a mandatory `voidReason` (min 5 chars), then record a fresh corrected entry if needed.
- **Database Effect (Single Transaction):**
  1. Source row receives `voided_at`, `voided_by_user_id`, `void_reason` (never deleted).
  2. Original `PRIMARY` entry in `company_ledger_entries` remains untouched and permanently visible in the Cash Register.
  3. A linked `REVERSAL` entry (`reverses_entry_id = primary.id`, opposite `direction`, exact negated `signed_amount_paise`, same `account_id`) is appended to `company_ledger_entries`.
  4. Account balance and consolidated cash balance immediately neutralize (`+X + (-X) = 0`).
- **Period-Date Treatment for Reversals (Important Accounting Rule):**
  - **Recommended Default (Immutable Closed-Period Accounting):** Post the `REVERSAL` entry with `entry_date = voidDate` (current IST business date).
    - If voided in the **same month** as the original entry, the month's net inflow/outflow is `0`.
    - If voided in a **later month** (e.g., Nov entry voided in Dec), November's historical cash report is not silently rewritten after the fact; December clearly shows the `REVERSAL` adjustment, and cumulative Cash Balance is exact at all times.
  - **Alternative Option (Owner Decision #3):** Date the `REVERSAL` on `originalEntry.entry_date` so prior-month reports retroactively restate to exclude the data-entry error. Both options keep cumulative balances 100% identical; owner approval selects the preferred reporting convention.

### 3.2 Scenario B — Actual Refund After Cash Moved (Real-World Money Returned)
*Examples:*
- **Vendor Refund Received:** Fedonix paid ₹500 for a hosting plan on 2 Dec; on 10 Dec the vendor actually refunds ₹500 (or ₹300 partial refund) to Fedonix's bank account.
  - **Rule:** Do **NOT** void the genuine 2 Dec expense! Record a new `company_other_incomes` entry with `income_type = 'VENDOR_REFUND'`, `receipt_date = '2026-12-10'`, and reference to the original expense. Cash reflects `-₹500` on 2 Dec and `+₹500` (or `+₹300`) on 10 Dec — matching the actual bank statement!
- **Client Refund Paid Out:** Client genuinely paid ₹10,000 advance on 1 Dec; project is later cancelled and Fedonix transfers ₹4,000 back on 18 Dec.
  - **Rule:** Do **NOT** void the genuine 1 Dec ₹10,000 payment receipt! Record an explicit `CLIENT_REFUND` cash outflow of `₹4,000` on `2026-12-18` (preserving the true bank statement trail of `+₹10,000` on 1 Dec and `-₹4,000` on 18 Dec).
  - *(See Unresolved Decision #4 regarding whether `CLIENT_REFUND` should remain strictly a Company Finance outflow or also adjust Phase 4 Project Finance `Total Received`.)*

---

## 4. Canonical Phase 5 Financial Formulas

All formulas below operate strictly on integer paise (`BigInt`) and are implemented as pure, unit-tested functions in `src/lib/money.ts`.

### 4.1 Opening Balance
- **Account Opening Balance** (`accountId`):
  $$\text{OpeningBalance}_{\text{acc}} = \sum_{\substack{e \in \text{ledger} \\ e.\text{accountId} = \text{acc} \\ e.\text{sourceType} \in \{\text{OPENING\_BALANCE},\,\text{OPENING\_BALANCE\_ADJUSTMENT}\}}} e.\text{signedAmountPaise}$$
- **Consolidated Opening Balance:**
  $$\text{OpeningBalance}_{\text{total}} = \sum_{\text{acc} \in \text{all accounts}} \text{OpeningBalance}_{\text{acc}}$$
- **Configured Status Flag:**
  - `hasOpeningBalanceEntry(acc)` is `true` iff an `OPENING_BALANCE` (`PRIMARY`) row exists for `acc`. A configured `₹0.00` opening balance (`amountPaise = 0`) is strictly distinct from an unconfigured account (`hasOpeningBalanceEntry = false`).

### 4.2 Cash, Bank & Consolidated Balances (Point-in-Time `<= asOfDate` or All-Time)
- **Account Balance (`acc`):**
  $$\text{Balance}_{\text{acc}} = \sum_{\substack{e \in \text{ledger} \\ e.\text{accountId} = \text{acc}}} e.\text{signedAmountPaise}$$
- **Current Cash Balance:**
  $$\text{CashBalance} = \sum_{\text{acc.type} = \text{CASH}} \text{Balance}_{\text{acc}}$$
- **Current Bank Balance (and UPI Balance):**
  $$\text{BankBalance} = \sum_{\text{acc.type} = \text{BANK}} \text{Balance}_{\text{acc}}, \qquad \text{UpiBalance} = \sum_{\text{acc.type} = \text{UPI}} \text{Balance}_{\text{acc}}$$
- **Consolidated Company Balance:**
  $$\text{ConsolidatedBalance} = \text{CashBalance} + \text{BankBalance} + \text{UpiBalance} = \sum_{e \in \text{ledger}} e.\text{signedAmountPaise}$$
- **Reconciliation Identity (Always Verified in Tests & Reports):**
  $$\text{ConsolidatedBalance} \equiv \text{OpeningBalance}_{\text{total}} + \text{TotalProjectReceipts} + \text{OtherCompanyIncome} - \text{TotalProjectExpenses} - \text{CompanyOperatingExpenses} - \text{TotalSalaryPaid} - \text{TotalClientRefunds} + \text{NetManualAdjustments}$$
  *(Notice internal `ACCOUNT_TRANSFER` legs cancel out identically to `0`!)*

### 4.3 Period Cash Flow Metrics (For Any Month `YYYY-MM`, Quarter, Year, or Custom Date Range `[fromDate, toDate]`)
Let $L_{[a,b]}$ be all `company_ledger_entries` with `a <= entry_date <= b`.
Every metric below automatically nets `PRIMARY` entries with any `REVERSAL` entries in that window:

- **Period Project Receipts:**
  $$\text{ProjectReceipts}_{[a,b]} = \sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{PROJECT\_PAYMENT}}} e.\text{signedAmountPaise}$$
- **Period Other Company Income** (includes non-project services, vendor refunds, interest, commissions):
  $$\text{OtherIncome}_{[a,b]} = \sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{OTHER\_INCOME}}} e.\text{signedAmountPaise}$$
- **Period Total Cash Income (Excludes Opening Balances & Internal Transfers):**
  $$\text{MonthlyIncome}_{[a,b]} = \text{ProjectReceipts}_{[a,b]} + \text{OtherIncome}_{[a,b]}$$
- **Period Project Expenses (Cash Outflow Magnitude):**
  $$\text{ProjectExpenses}_{[a,b]} = -\sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{PROJECT\_EXPENSE}}} e.\text{signedAmountPaise}$$
- **Period Company Operating Expenses (Cash Outflow Magnitude):**
  $$\text{CompanyOperatingExpenses}_{[a,b]} = -\sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{COMPANY\_EXPENSE}}} e.\text{signedAmountPaise}$$
- **Period Salary Paid (Cash Outflow Magnitude):**
  $$\text{SalaryPaid}_{[a,b]} = -\sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{SALARY\_PAYMENT}}} e.\text{signedAmountPaise}$$
- **Period Client Refunds Paid (Cash Outflow Magnitude):**
  $$\text{ClientRefunds}_{[a,b]} = -\sum_{\substack{e \in L_{[a,b]} \\ e.\text{sourceType} = \text{CLIENT\_REFUND}}} e.\text{signedAmountPaise}$$
- **Period Total Cash Expenditure (Excludes Internal Transfers):**
  $$\text{MonthlyExpenditure}_{[a,b]} = \text{ProjectExpenses}_{[a,b]} + \text{CompanyOperatingExpenses}_{[a,b]} + \text{SalaryPaid}_{[a,b]} + \text{ClientRefunds}_{[a,b]}$$
- **Net Monthly Cash Flow (Signed — may be negative):**
  $$\text{NetMonthlyCashFlow}_{[a,b]} = \text{MonthlyIncome}_{[a,b]} - \text{MonthlyExpenditure}_{[a,b]}$$
- **Period Opening & Closing Cash Position:**
  $$\text{PeriodOpeningCash}_{a} = \sum_{\substack{e \in \text{ledger} \\ e.\text{entryDate} < a}} e.\text{signedAmountPaise}$$
  $$\text{PeriodClosingCash}_{b} = \text{PeriodOpeningCash}_{a} + \sum_{e \in L_{[a,b]}} e.\text{signedAmountPaise}$$

---

## 5. Salary Accrual, Payment, Advance & Payable Formulas

### 5.1 Historical Salary Revision Resolution (For Period `YYYY-MM`)
Let `monthStart = YYYY-MM-01` and `monthEnd = lastDayOfMonth(YYYY-MM)`.
- An employee is eligible for accrual in `YYYY-MM` if `joining_date <= monthEnd` and (`exit_date IS NULL OR exit_date >= monthStart`).
- Reference date `refDate = exit_date && exit_date < monthEnd ? exit_date : monthEnd`.
- Applicable revision = the single row in `employee_salary_revisions` where `employee_id = E` and `effective_from <= refDate` and (`effective_to IS NULL OR effective_to >= refDate`).
- **Immutability Guarantee:** Adding a future revision effective `2027-01-01` sets `effective_to = '2026-12-31'` on the prior revision. Querying `2026-12` forever resolves the `2026-12` revision; past `salary_periods` also retain `salary_revision_id` and `gross_salary_paise` snapshots.

### 5.2 Per-Employee Monthly Salary Period Formulas (`salary_periods` + active `salary_payments`)
For a given `salary_period` row $P$:
- **Gross Salary:** $G = P.\text{grossSalaryPaise} \ge 0$
- **Deductions:** $D = P.\text{deductionsPaise}$, where $0 \le D \le G$
- **Net Payable (Salary Accrued):**
  $$N = G - D \ge 0$$
- **Paid Toward Base Salary** (active `salary_payments` linked to $P$ where `voided_at IS NULL` and `payment_kind IN ('REGULAR', 'PARTIAL', 'ADJUSTMENT')`):
  $$P_{\text{base}} = \sum_{\substack{s \in \text{active payouts for } P \\ s.\text{paymentKind} \in \{\text{REGULAR},\,\text{PARTIAL},\,\text{ADJUSTMENT}\}}} s.\text{amountPaise}$$
- **Remaining Salary Payable (Unpaid Liability):**
  $$R = \max(0,\, N - P_{\text{base}})$$
- **Bonuses Paid for Period** (active `salary_payments` where `payment_kind = 'BONUS'`):
  $$P_{\text{bonus}} = \sum_{\substack{s \in \text{active payouts for } P \\ s.\text{paymentKind} = \text{BONUS}}} s.\text{amountPaise}$$
  *(Tracked separately so giving a ₹5,000 festival bonus never reduces the employee's remaining base salary payable!)*
- **Derived Period Payment Status:**
  - If $N = 0$ or $P_{\text{base}} = N$ → `PAID`
  - Else if $P_{\text{base}} = 0$ → `UNPAID`
  - Else if $0 < P_{\text{base}} < N$ → `PARTIALLY_PAID`
- **Duplicate & Overpayment Guard:**
  - Server locks $P$ (`SELECT ... FOR UPDATE`), computes $R = N - P_{\text{base}}$:
    - `REGULAR`: allowed ONLY if $P_{\text{base}} = 0$ and `amountPaise <= R`.
    - `PARTIAL` / `ADJUSTMENT`: allowed ONLY if `R > 0` and `amountPaise <= R`.
    - If $R = 0$, any additional `REGULAR` or `PARTIAL` payment against $P$ is **strictly rejected**.

### 5.3 Salary Advance Workflow (Zero Double-Counting)
When an employee takes a ₹5,000 mid-month salary advance on 10 Dec against their ₹20,000 Dec salary:
1. **10 Dec:** Record `salary_payments` with `payment_kind = 'ADVANCE'`, `amount_paise = 500_000` (₹5,000), `payment_date = '2026-12-10'`.
   - **Cash Effect:** `-₹5,000` posted immediately in `company_ledger_entries` on `2026-12-10`.
   - **Employee Advance Ledger:** Employee's tracked advance paid increases by ₹5,000.
2. **31 Dec (Payroll Settlement):** On the employee's `2026-12` `salary_periods` row (`Gross = ₹20,000`):
   - Set `deductions_paise = 500_000` (`₹5,000`), `deduction_reason = 'Recovery of salary advance SAL-0001'`.
   - `Net Payable` becomes `₹20,000 - ₹5,000 = ₹15,000`.
   - Record `REGULAR` payout of `₹15,000` on `2026-12-31`.
   - **Cash Effect:** `-₹15,000` posted on `2026-12-31`.
   - **Total Cash Outflow for Dec:** `₹5,000 + ₹15,000 = ₹20,000` — **exact, zero double-counting**, and bank statement dates match reality!

### 5.4 Company-Wide Salary KPIs (For Month `YYYY-MM` or All-Time)
- **Salary Accrued (`YYYY-MM`):** $\sum P.\text{netPayablePaise}$ across all `salary_periods` for `period_key = YYYY-MM`.
- **Salary Paid Toward Period (`YYYY-MM`):** $\sum P_{\text{base}}$ across all `salary_periods` for `period_key = YYYY-MM`.
- **Remaining Salary Payable (`YYYY-MM` / Cumulative):** $\sum R = \sum \max(0, P.\text{netPayablePaise} - P_{\text{base}})$.
- **Cash Salary Outflow in Month (`YYYY-MM`):** $\sum s.\text{amountPaise}$ across all active `salary_payments` (including `REGULAR`, `PARTIAL`, `ADVANCE`, `BONUS`, `ADJUSTMENT`) with `payment_date` in `YYYY-MM` (matches `company_ledger_entries` `SALARY_PAYMENT` outflow for that month!).
  - *Note why both metrics are displayed:* If December's salary is paid on `2027-01-02`, December shows `Salary Accrued = ₹1,00,000`, `Paid Toward Dec = ₹1,00,000` (after 2 Jan), while **Cash Outflow** correctly sits in **January** (`payment_date = 2027-01-02`), preserving exact cash-basis bank reconciliation!

---

## 6. Worked Numerical Verification Example

Assume FEDONIX configures:
1. **Opening Balance (01 Dec 2026):** Primary Bank = `₹50,000.00`, Cash Drawer = `₹5,000.00` → Consolidated Opening Balance = `₹55,000.00` (counts as cash baseline, **₹0.00** revenue).
2. **Project A (Phase 4):** Contract = `₹15,000.00`; Client Advance = `₹2,000.00` (UPI → Primary Bank, 05 Dec); Domain Expense = `₹500.00` (Card → Primary Bank, 06 Dec).
3. **Company Operating Expense:** Office Rent = `₹8,000.00` (Bank Transfer → Primary Bank, 07 Dec); Office Snacks = `₹300.00` (Cash → Cash Drawer, 08 Dec).
4. **Other Company Income:** Hosting Vendor Refund = `₹200.00` (Bank Transfer → Primary Bank, 09 Dec).
5. **Internal Transfer:** Bank → Cash Drawer = `₹2,000.00` (10 Dec).
6. **Salary (Employee 1, Dec 2026):** Gross = `₹20,000.00`, Deductions = `₹0.00`, Net Payable = `₹20,000.00`. Partial payout = `₹12,000.00` (Bank Transfer → Primary Bank, 25 Dec); Remaining `₹8,000.00` unpaid as of 31 Dec.

**Verified Metrics (All Exact Integer Paise):**
- **Project A (Phase 4 — Unchanged):** Contract `₹15,000.00` | Received `₹2,000.00` | Outstanding `₹13,000.00` | Project Expenses `₹500.00` | Available Project Cash `₹1,500.00` | Project Profit `₹14,500.00`.
- **Dec Monthly Cash Income:** `₹2,000.00 (Project) + ₹200.00 (Other) = ₹2,200.00` *(excludes ₹55,000 opening balance, excludes ₹13,000 unpaid contract, excludes ₹2,000 internal transfer)*.
- **Dec Monthly Cash Expenditure:** `₹500.00 (Project Exp) + ₹8,300.00 (Company Exp) + ₹12,000.00 (Salary Paid) = ₹20,800.00` *(excludes ₹8,000 unpaid salary, excludes ₹2,000 internal transfer)*.
- **Dec Net Monthly Cash Flow:** `₹2,200.00 − ₹20,800.00 = -₹18,600.00`.
- **Primary Bank Balance:** `₹50,000 + ₹2,000 - ₹500 - ₹8,000 + ₹200 - ₹2,000 (transfer out) - ₹12,000 = ₹29,700.00`.
- **Cash Drawer Balance:** `₹5,000 - ₹300 + ₹2,000 (transfer in) = ₹6,700.00`.
- **Consolidated Company Cash Balance:** `₹29,700.00 + ₹6,700.00 = ₹36,400.00` ≡ `₹55,000.00 (Opening) + (-₹18,600.00 Net Flow)`!
- **Salary Summary (Dec 2026):** Accrued `₹20,000.00` | Paid `₹12,000.00` | Remaining Salary Payable `₹8,000.00` (`PARTIALLY_PAID`).
