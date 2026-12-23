# FEDONIX HRMS — Phase 5: Database & Migration Plan

**Database Engine:** TiDB Cloud Starter (MySQL 8.0-compatible distributed SQL, TLS 1.2+)  
**ORM & Migrator:** Drizzle ORM `0.45.4` (`drizzle-orm/mysql2`) + `drizzle-kit 0.31.11` (`src/db/migrate.ts`)  
**Existing Applied Migrations (Byte-for-Byte Untouched):**
1. `0000_spooky_bullseye.sql` — Phase 1 (`users`, `sessions`, `audit_logs`, `system_settings`)
2. `0001_phase2_clients_projects.sql` — Phase 2 (`clients`, `projects`, `project_assignments`, `code_sequences`, `audit_logs.project_public_id`)
3. `0002_phase3_credential_vault.sql` — Phase 3 (`credentials`, `credential_fields`, `audit_logs.credential_public_id`)
4. `0003_phase4_project_finance.sql` — Phase 4 (`projects.contract_amount_paise`, `project_payments`, `project_expenses`)

**Proposed Phase 5 Migration:** `0004_phase5_company_finance_salaries.sql` — strictly additive, zero `DROP`/`TRUNCATE`, zero triggers/procedures, zero `DEFAULT (now())`.

---

## 1. Adherence to Actual Codebase Schema Conventions

Verified directly against `src/db/schema/index.ts` and `tests/migrations-phase4.test.ts`:

| Convention | Actual Implemented Standard | Applied in Phase 5 |
| :--- | :--- | :--- |
| **Internal Primary Key** | `bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey()` | Applied on all 9 new Phase 5 tables. |
| **Public Identifier** | `char("public_id", { length: 26 }).notNull()` (ULID) + `uniqueIndex` | Applied on all 9 new Phase 5 tables. |
| **Human-Readable Code** | `varchar(..., { length: 24 }).notNull()` allocated via `code_sequences` | Applied on accounts (`ACC-0001`), ledger (`LDG-000001`), operating expenses (`CEX-0001`), other income (`INC-0001`), transfers (`TRF-0001`), employees (`EMP-0001`), salary periods (`SPR-0001`), salary payments (`SAL-0001`). |
| **Monetary Storage** | **Signed** `bigint("..._paise", { mode: "number" }).notNull()` | Signed `BIGINT` everywhere so negative deltas, signed ledger entries, and SQL subtractions never raise TiDB `ERROR 1690`. |
| **Business Calendar Dates** | `date("...", { mode: "string" })` (`YYYY-MM-DD`, evaluated in `Asia/Kolkata`) | Used for all transaction, effective, joining, exit, and payment dates. |
| **Timestamps (TiDB-Safe)** | `timestamp("...", { mode: "date" }).notNull().default(sql\`CURRENT_TIMESTAMP\`)` — never `.defaultNow()` | Strictly enforced on every `created_at` / `updated_at` column. |
| **Foreign Key Actions** | Business parents: `ON DELETE RESTRICT`; user actor links (`*_by_user_id`, `linked_user_id`): `ON DELETE SET NULL` | Strictly enforced across all FKs. |
| **TiDB Compatibility** | Zero triggers, zero stored procedures, zero `FULLTEXT`, zero SQL `CHECK` reliance | All invariants enforced in Zod + `db.transaction()`. |

---

## 2. Entity-Relationship Diagram (Phase 5 Additions & Phase 4 Bridge)

```mermaid
erDiagram
    users ||--o| employees : optional_login_link
    employees ||--o{ employee_salary_revisions : salary_history
    employees ||--o{ salary_periods : monthly_accrual
    employee_salary_revisions ||--o{ salary_periods : snapshot_revision
    employees ||--o{ salary_payments : disbursements
    salary_periods ||--o{ salary_payments : settles

    financial_accounts ||--o{ project_payments : receives_into
    financial_accounts ||--o{ project_expenses : pays_from
    financial_accounts ||--o{ company_expenses : pays_from
    financial_accounts ||--o{ company_other_incomes : receives_into
    financial_accounts ||--o{ salary_payments : pays_from
    financial_accounts ||--o{ account_transfers : from_or_to
    financial_accounts ||--o{ company_ledger_entries : account_movements

    company_ledger_entries ||--o| company_ledger_entries : reverses_entry
```

---

## 3. Proposed Enum Additions (`src/lib/constants/enums.ts`)

All enums are defined in `src/lib/constants/enums.ts` and re-exported by `src/db/schema/index.ts` to preserve client bundle isolation:

```ts
export const FINANCIAL_ACCOUNT_TYPES = ["BANK", "CASH", "UPI"] as const;
export type FinancialAccountType = (typeof FINANCIAL_ACCOUNT_TYPES)[number];

export const FINANCIAL_ACCOUNT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type FinancialAccountStatus = (typeof FINANCIAL_ACCOUNT_STATUSES)[number];

export const LEDGER_ENTRY_DIRECTIONS = ["INFLOW", "OUTFLOW"] as const;
export type LedgerEntryDirection = (typeof LEDGER_ENTRY_DIRECTIONS)[number];

export const LEDGER_SOURCE_TYPES = [
  "OPENING_BALANCE",
  "OPENING_BALANCE_ADJUSTMENT",
  "PROJECT_PAYMENT",
  "PROJECT_EXPENSE",
  "COMPANY_EXPENSE",
  "OTHER_INCOME",
  "SALARY_PAYMENT",
  "ACCOUNT_TRANSFER",
  "CLIENT_REFUND",
  "LEDGER_ADJUSTMENT",
] as const;
export type LedgerSourceType = (typeof LEDGER_SOURCE_TYPES)[number];

export const LEDGER_ENTRY_ROLES = [
  "PRIMARY",
  "REVERSAL",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "TRANSFER_REVERSAL_IN",
  "TRANSFER_REVERSAL_OUT",
] as const;
export type LedgerEntryRole = (typeof LEDGER_ENTRY_ROLES)[number];

export const OTHER_INCOME_TYPES = [
  "SERVICE_INCOME",
  "VENDOR_REFUND",
  "COMMISSION",
  "INTEREST",
  "OTHER_RECEIPT",
] as const;
export type OtherIncomeType = (typeof OTHER_INCOME_TYPES)[number];

export const EMPLOYEE_STATUSES = [
  "ACTIVE",
  "ON_LEAVE",
  "INACTIVE",
  "EXITED",
] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const SALARY_PAYMENT_KINDS = [
  "REGULAR",
  "PARTIAL",
  "ADVANCE",
  "BONUS",
  "ADJUSTMENT",
] as const;
export type SalaryPaymentKind = (typeof SALARY_PAYMENT_KINDS)[number];
```

---

## 4. Additive Changes to Existing Tables (Zero Data Loss)

### 4.1 `project_payments` (Existing Phase 4 Table)
Add a single nullable foreign key linking each project payment receipt to the cash/bank account that received the funds:

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `account_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Nullable for backward compatibility with pre-Phase-5 rows; Phase 5 `createProjectPaymentService` always resolves and persists `account_id` (defaulting `CASH` → Default Cash Drawer, others → Default Bank Account). |

- **New Index:** `idx_proj_payments_account_date (account_id, payment_date)`

### 4.2 `project_expenses` (Existing Phase 4 Table)
Add a single nullable foreign key linking each direct project expense to the cash/bank account that paid it:

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `account_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Nullable for backward compatibility; Phase 5 `createProjectExpenseService` always resolves and persists `account_id`. |

- **New Index:** `idx_proj_expenses_account_date (account_id, expense_date)`

### 4.3 Existing Tables Untouched
- `users`, `sessions`, `audit_logs`, `system_settings`, `code_sequences`, `clients`, `projects`, `project_assignments`, `credentials`, `credential_fields` require **zero** DDL changes.
- Note on `audit_logs`: Existing `entity_type VARCHAR(64)` and `entity_id VARCHAR(64)` already support all Phase 5 entity types (`FINANCIAL_ACCOUNT`, `COMPANY_LEDGER`, `COMPANY_EXPENSE`, `OTHER_INCOME`, `ACCOUNT_TRANSFER`, `EMPLOYEE`, `SALARY_REVISION`, `SALARY_PERIOD`, `SALARY_PAYMENT`).

---

## 5. New Phase 5 Tables (9 Tables)

### Table 13: `financial_accounts`
Company cash, bank, and optional UPI business accounts.

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | Internal PK |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `account_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`ACC-0001`) |
| `name` | `VARCHAR(120)` | `NOT NULL` | e.g., `Primary Bank Account`, `Company Cash Drawer` |
| `account_type` | `ENUM('BANK','CASH','UPI')` | `NOT NULL` | Drives Cash vs. Bank/UPI summary grouping |
| `institution_name` | `VARCHAR(120)` | `NULL` | Optional bank/provider name (e.g., HDFC Bank) |
| `account_mask` | `VARCHAR(32)` | `NULL` | Optional non-sensitive last-4 digits or UPI handle label (never full credentials/PINs) |
| `is_default_cash` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Default account for `CASH` payment method |
| `is_default_bank` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Default account for non-`CASH` payment methods |
| `status` | `ENUM('ACTIVE','ARCHIVED')` | `NOT NULL DEFAULT 'ACTIVE'` | Archived accounts remain in consolidated balance & history, read-only for new txns |
| `notes` | `TEXT` | `NULL` | Optional internal remarks |
| `created_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `updated_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `archived_at` | `TIMESTAMP` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_financial_accounts_public_id (public_id)`, `uq_financial_accounts_code (account_code)`, `idx_financial_accounts_type_status (account_type, status)`.

---

### Table 14: `company_ledger_entries` (Authoritative Company Cash Register)
Strictly append-only, immutable cash/bank movement ledger. **Zero UPDATE or DELETE endpoints exist.**

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | Internal PK & chronological tie-breaker |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `entry_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`LDG-000001`) |
| `account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Affected cash/bank/UPI account |
| `entry_date` | `DATE` | `NOT NULL` | Business accounting date (`YYYY-MM-DD`, IST) |
| `direction` | `ENUM('INFLOW','OUTFLOW')` | `NOT NULL` | Movement direction |
| `amount_paise` | `BIGINT` | `NOT NULL` | Non-negative magnitude (`>= 0`; `0` allowed only for explicit ₹0.00 `OPENING_BALANCE`) |
| `signed_amount_paise` | `BIGINT` | `NOT NULL` | `+amount_paise` for `INFLOW`, `-amount_paise` for `OUTFLOW` (simplifies indexed `SUM`) |
| `source_type` | `ENUM('OPENING_BALANCE','OPENING_BALANCE_ADJUSTMENT','PROJECT_PAYMENT','PROJECT_EXPENSE','COMPANY_EXPENSE','OTHER_INCOME','SALARY_PAYMENT','ACCOUNT_TRANSFER','CLIENT_REFUND','LEDGER_ADJUSTMENT')` | `NOT NULL` | Authoritative origin domain |
| `source_id` | `BIGINT UNSIGNED` | `NULL` | Internal PK of source row (`project_payments.id`, `company_expenses.id`, `financial_accounts.id` for `OPENING_BALANCE`, etc.) |
| `source_public_id` | `CHAR(26)` | `NULL` | Public ULID of source record for safe drill-down links |
| `source_code` | `VARCHAR(24)` | `NULL` | Snapshot of human-readable source code (`PAY-0001`, `PEX-0001`, `CEX-0001`, `SAL-0001`, `TRF-0001`) |
| `entry_role` | `ENUM('PRIMARY','REVERSAL','TRANSFER_OUT','TRANSFER_IN','TRANSFER_REVERSAL_IN','TRANSFER_REVERSAL_OUT')` | `NOT NULL DEFAULT 'PRIMARY'` | Prevents duplicate primary postings and duplicate reversals |
| `reverses_entry_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> company_ledger_entries(id) ON DELETE RESTRICT` | Points to the exact `PRIMARY` / transfer leg entry being reversed |
| `project_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> projects(id) ON DELETE RESTRICT` | Optional project linkage for project receipts/expenses/client refunds |
| `category` | `VARCHAR(80)` | `NULL` | Category label for filtering/reporting (e.g., `Office Rent`, `Domain`, `Salary`) |
| `description` | `VARCHAR(500)` | `NOT NULL` | Human-readable cash register description |
| `counterparty_name` | `VARCHAR(160)` | `NULL` | Client, vendor, or employee display name snapshot |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NULL` | Null allowed for opening balance / adjustment |
| `reference_number` | `VARCHAR(120)` | `NULL` | UTR / Invoice / Cheque / Transfer reference |
| `reason` | `VARCHAR(500)` | `NULL` | Mandatory for `REVERSAL`, `OPENING_BALANCE_ADJUSTMENT`, `LEDGER_ADJUSTMENT`, `CLIENT_REFUND` |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | Actor who posted this entry |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Immutable UTC posting timestamp |

**Critical Constraints & Indexes (`company_ledger_entries`):**
- `uq_company_ledger_public_id UNIQUE (public_id)`
- `uq_company_ledger_code UNIQUE (entry_code)`
- **`uq_company_ledger_source_entry UNIQUE (source_type, source_id, entry_role)`** — **Database-enforced anti-double-counting & idempotency guarantee!** (Note: in MySQL/TiDB, `NULL` `source_id` allows multiple standalone `OPENING_BALANCE_ADJUSTMENT` / `LEDGER_ADJUSTMENT` / `CLIENT_REFUND` rows, while every synced sub-ledger row supplies a non-null `source_id` so `(PROJECT_PAYMENT, 42, PRIMARY)` or `(SALARY_PAYMENT, 15, REVERSAL)` can NEVER be inserted twice!)
- `idx_company_ledger_account_date (account_id, entry_date, id)` — Fast account-wise balance and chronological running-balance register.
- `idx_company_ledger_date_source (entry_date, source_type, entry_role)` — Fast monthly/quarterly/yearly Cash Flow reporting.
- `idx_company_ledger_reverses (reverses_entry_id)` — Fast lookup of whether an entry has been reversed.
- `idx_company_ledger_project (project_id, entry_date)` — Project-linked cash movement traceability.

---

### Table 15: `company_expenses` (Company Operating Expenses — Strictly Non-Project, Non-Salary)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `expense_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`CEX-0001`) |
| `category` | `VARCHAR(80)` | `NOT NULL` | Presets (`Office Rent`, `Electricity`, `Internet`, `Software Subscriptions`, `Tools & Equipment`, `Marketing`, `Travel`, `Stationery`, `Maintenance`, `Other`) + custom; server blocks `"Salary"` / `"Salaries"` to prevent double-counting |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `expense_date` | `DATE` | `NOT NULL` | Business date (`YYYY-MM-DD`, IST) |
| `description` | `VARCHAR(500)` | `NOT NULL` | |
| `vendor_name` | `VARCHAR(160)` | `NULL` | Payee / vendor |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Paying cash/bank account |
| `reference_number` | `VARCHAR(120)` | `NULL` | Invoice / UTR / reference |
| `notes` | `TEXT` | `NULL` | Internal notes |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary URL (no live upload UI in Phase 5) |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Optional Cloudinary public ID |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Voiding atomically posts `REVERSAL` in `company_ledger_entries` |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `void_reason` | `VARCHAR(500)` | `NULL` | Mandatory when voided |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_company_expenses_public_id (public_id)`, `uq_company_expenses_code (expense_code)`, `idx_company_expenses_date_void (expense_date, voided_at)`, `idx_company_expenses_cat_date (category, expense_date, voided_at)`, `idx_company_expenses_account_date (account_id, expense_date)`.

---

### Table 16: `company_other_incomes` (Non-Project Company Receipts & Vendor Refunds)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `income_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`INC-0001`) |
| `income_type` | `ENUM('SERVICE_INCOME','VENDOR_REFUND','COMMISSION','INTEREST','OTHER_RECEIPT')` | `NOT NULL` | Distinguishes operating income vs. vendor refunds |
| `category` | `VARCHAR(80)` | `NOT NULL` | Custom/suggested label (e.g., `Consulting`, `Hosting Refund`, `Bank Interest`) |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `receipt_date` | `DATE` | `NOT NULL` | Business receipt date (`YYYY-MM-DD`, IST) |
| `description` | `VARCHAR(500)` | `NOT NULL` | |
| `payer_name` | `VARCHAR(160)` | `NULL` | Source / payer / refunding vendor |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Receiving cash/bank account |
| `reference_number` | `VARCHAR(120)` | `NULL` | UTR / reference |
| `notes` | `TEXT` | `NULL` | |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary receipt URL |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Optional Cloudinary public ID |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Voiding atomically posts `REVERSAL` in `company_ledger_entries` |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `void_reason` | `VARCHAR(500)` | `NULL` | Mandatory when voided |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_company_other_incomes_public_id (public_id)`, `uq_company_other_incomes_code (income_code)`, `idx_company_other_incomes_date_void (receipt_date, voided_at)`, `idx_company_other_incomes_type_date (income_type, receipt_date, voided_at)`, `idx_company_other_incomes_account_date (account_id, receipt_date)`.

---

### Table 17: `account_transfers` (Internal Cash/Bank Movements)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `transfer_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`TRF-0001`) |
| `from_account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Source account (`!= to_account_id` server-enforced) |
| `to_account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Destination account |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `transfer_date` | `DATE` | `NOT NULL` | Business date (`YYYY-MM-DD`, IST) |
| `reference_number` | `VARCHAR(120)` | `NULL` | Optional ATM slip / UTR / cheque # |
| `description` | `VARCHAR(500)` | `NOT NULL` | e.g., `Cash withdrawal for office petty cash` |
| `notes` | `TEXT` | `NULL` | |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Voiding posts 2 atomic reversal legs in `company_ledger_entries` |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `void_reason` | `VARCHAR(500)` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_account_transfers_public_id (public_id)`, `uq_account_transfers_code (transfer_code)`, `idx_account_transfers_date_void (transfer_date, voided_at)`, `idx_account_transfers_from (from_account_id, transfer_date)`, `idx_account_transfers_to (to_account_id, transfer_date)`.

---

### Table 18: `employees` (Decoupled Staff Directory)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `employee_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`EMP-0001`) |
| `linked_user_id` | `BIGINT UNSIGNED` | `NULL UNIQUE`, `FK -> users(id) ON DELETE SET NULL` | Optional 1:0..1 link to existing login account |
| `full_name` | `VARCHAR(120)` | `NOT NULL` | |
| `designation` | `VARCHAR(100)` | `NOT NULL` | e.g., `Full-Stack Developer`, `UI/UX Designer` |
| `department` | `VARCHAR(80)` | `NULL` | Optional grouping (e.g., `Engineering`, `Design`, `Operations`) |
| `email` | `VARCHAR(191)` | `NULL` | Optional contact email |
| `phone` | `VARCHAR(32)` | `NULL` | Optional phone |
| `whatsapp_number` | `VARCHAR(32)` | `NULL` | Optional WhatsApp number |
| `address` | `TEXT` | `NULL` | Optional address |
| `employment_status` | `ENUM('ACTIVE','ON_LEAVE','INACTIVE','EXITED')` | `NOT NULL DEFAULT 'ACTIVE'` | |
| `joining_date` | `DATE` | `NOT NULL` | Business date (`YYYY-MM-DD`) |
| `exit_date` | `DATE` | `NULL` | Must be `>= joining_date` when provided |
| `notes` | `TEXT` | `NULL` | Internal HR notes |
| `created_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `updated_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_employees_public_id (public_id)`, `uq_employees_code (employee_code)`, `uq_employees_linked_user (linked_user_id)`, `idx_employees_status_name (employment_status, full_name)`.

---

### Table 19: `employee_salary_revisions` (Immutable Effective-Dated Salary History)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `employee_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> employees(id) ON DELETE RESTRICT` | |
| `monthly_salary_paise` | `BIGINT` | `NOT NULL` | `>= 0`; never overwritten once created |
| `effective_from` | `DATE` | `NOT NULL` | Inclusive start date (`YYYY-MM-DD`) |
| `effective_to` | `DATE` | `NULL` | Inclusive end date (`NULL` = current active rate); auto-closed when a newer revision is appended |
| `revision_reason` | `VARCHAR(300)` | `NOT NULL` | e.g., `Initial joining salary`, `Annual increment` |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Indexes:** `uq_emp_sal_rev_public_id (public_id)`, `uq_emp_sal_rev_emp_from UNIQUE (employee_id, effective_from)`, `idx_emp_sal_rev_emp_range (employee_id, effective_from, effective_to)`.

---

### Table 20: `salary_periods` (Monthly Accrued Salary Obligation — Non-Cash Liability)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `period_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`SPR-0001`) |
| `employee_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> employees(id) ON DELETE RESTRICT` | |
| `salary_year` | `SMALLINT UNSIGNED` | `NOT NULL` | e.g., `2026` |
| `salary_month` | `TINYINT UNSIGNED` | `NOT NULL` | `1`–`12` |
| `period_key` | `CHAR(7)` | `NOT NULL` | Canonical `'YYYY-MM'` (e.g., `'2026-12'`) |
| `salary_revision_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> employee_salary_revisions(id) ON DELETE RESTRICT` | Traceable link to the historical salary revision |
| `gross_salary_paise` | `BIGINT` | `NOT NULL` | `>= 0` |
| `deductions_paise` | `BIGINT` | `NOT NULL DEFAULT 0` | `>= 0` and `<= gross_salary_paise` |
| `deduction_reason` | `VARCHAR(300)` | `NULL` | Required when `deductions_paise > 0` |
| `net_payable_paise` | `BIGINT` | `NOT NULL` | Server-computed `gross_salary_paise - deductions_paise` (`>= 0`) |
| `notes` | `TEXT` | `NULL` | |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `updated_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |

- **Constraints & Indexes:**
  - `uq_salary_periods_public_id UNIQUE (public_id)`
  - `uq_salary_periods_code UNIQUE (period_code)`
  - **`uq_salary_periods_emp_period UNIQUE (employee_id, period_key)`** — Guarantees exactly one monthly obligation per employee per month.
  - `idx_salary_periods_period_key (period_key, employee_id)` — Fast monthly payroll dashboard queries.

---

### Table 21: `salary_payments` (Append-Only Salary Disbursement Ledger — Cash Outflow)

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID |
| `payment_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential (`SAL-0001`) |
| `employee_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> employees(id) ON DELETE RESTRICT` | |
| `salary_period_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> salary_periods(id) ON DELETE RESTRICT` | Required for `REGULAR`, `PARTIAL`, `ADJUSTMENT`; optional for standalone `ADVANCE` / `BONUS` |
| `salary_year` | `SMALLINT UNSIGNED` | `NOT NULL` | |
| `salary_month` | `TINYINT UNSIGNED` | `NOT NULL` | |
| `period_key` | `CHAR(7)` | `NOT NULL` | `'YYYY-MM'` |
| `payment_kind` | `ENUM('REGULAR','PARTIAL','ADVANCE','BONUS','ADJUSTMENT')` | `NOT NULL` | |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `payment_date` | `DATE` | `NOT NULL` | Actual cash disbursement date (`YYYY-MM-DD`, IST) |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `account_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> financial_accounts(id) ON DELETE RESTRICT` | Paying cash/bank account |
| `reference_number` | `VARCHAR(120)` | `NULL` | UTR / bank reference |
| `notes` | `TEXT` | `NULL` | |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Voiding atomically posts `REVERSAL` in `company_ledger_entries` |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | |
| `void_reason` | `VARCHAR(500)` | `NULL` | Mandatory when voided |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |

- **Indexes:**
  - `uq_salary_payments_public_id UNIQUE (public_id)`
  - `uq_salary_payments_code UNIQUE (payment_code)`
  - `idx_salary_payments_period_void (salary_period_id, voided_at, payment_kind)` — Fast remaining-payable calculation under lock.
  - `idx_salary_payments_emp_period_void (employee_id, period_key, voided_at)` — Employee payment history.
  - `idx_salary_payments_date_void (payment_date, voided_at)` — Monthly cash-outflow reporting.
  - `idx_salary_payments_account_date (account_id, payment_date)`.

---

## 6. Migration Execution, Seeding & Zero-Downtime Backfill Strategy

### 6.1 Generating & Verifying `0004_phase5_company_finance_salaries.sql`
1. Update `src/lib/constants/enums.ts` and `src/db/schema/index.ts`.
2. Generate SQL via `pnpm db:generate --name phase5_company_finance_salaries` (updates `src/db/migrations/meta/_journal.json` and creates `0004_snapshot.json`).
3. Audit generated SQL with `tests/migrations-phase5.test.ts` to assert:
   - `0000`, `0001`, `0002`, and `0003` remain byte-for-byte unchanged.
   - Zero `DEFAULT (now())`, `CREATE TRIGGER`, `CREATE PROCEDURE`, `FULLTEXT`, `DROP`, or `TRUNCATE`.
   - All monetary columns are signed `bigint`.
   - `uq_company_ledger_source_entry`, `uq_salary_periods_emp_period`, and `uq_employees_linked_user` exist.
4. Apply via `pnpm db:migrate` and re-run `pnpm db:migrate` immediately to confirm idempotency.

### 6.2 Idempotent Default Accounts & Phase 1–4 Backfill Helper
After migration applies, an idempotent server bootstrapper (`ensureDefaultFinancialAccountsAndSync()`):
1. **Default Accounts:** Checks `financial_accounts` inside a transaction; if empty, creates `ACC-0001` (`Primary Bank Account`, `BANK`, `is_default_bank = true`) and `ACC-0002` (`Company Cash Drawer`, `CASH`, `is_default_cash = true`).
2. **Phase 1 Opening Balance Carryover:** If `system_settings.company_opening_balance` has `amountPaise > 0` and no `OPENING_BALANCE` row exists in `company_ledger_entries`, posts 1 `PRIMARY` `OPENING_BALANCE` ledger entry on `Primary Bank Account` using the setting's `effectiveDate` and `description`.
3. **Phase 4 Project Ledger Sync Backfill:** Scans any active `project_payments` and `project_expenses` lacking a `PRIMARY` row in `company_ledger_entries` (note: live TiDB currently has `0` rows, but staging/production may have rows prior to Phase 5 rollout!), assigns `account_id` (`CASH` → Cash Drawer, else → Primary Bank), and inserts `PRIMARY` ledger entries protected by `uq_company_ledger_source_entry`. Re-running is a guaranteed no-op.

---

## 7. Query Efficiency & TiDB Free-Tier Guardrails

1. **Account Balances & Consolidated Balance:** Single grouped query `SELECT account_id, COALESCE(SUM(signed_amount_paise), 0) FROM company_ledger_entries GROUP BY account_id` — returns 2–10 rows in `<5ms`.
2. **Cash Register Pagination:** Paginated (`pageSize = 25`, max `50`) ordered by `entry_date DESC, id DESC` using `idx_company_ledger_account_date` or `idx_company_ledger_date_source`. Running balance for the visible window is computed via one lightweight SQL sum of prior entries (`WHERE entry_date < firstRowDate OR (entry_date = firstRowDate AND id < firstRowId)`), avoiding loading the entire ledger into Node memory.
3. **Monthly Reports:** Uses date-bounded SQL `GROUP BY` aggregations (`entry_date >= 'YYYY-MM-01' AND entry_date <= 'YYYY-MM-31'`) against indexed columns rather than scanning full history.
4. **No N+1 Queries:** Actor user lookups (`recordedBy`, `voidedBy`), employee names, and account labels use batched `inArray(...)` maps matching Phase 4's `src/server/queries/finance.ts` pattern.
