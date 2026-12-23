# FEDONIX HRMS — Simplified Database Plan (Stage 1 Reconciled)

**Status:** Stage 1 Reconciled Database Plan  
**Target Engine:** TiDB Cloud (MySQL 8.0 compatible) via Drizzle ORM + `mysql2`

---

## 1. Reconciled Table Inventory (29 Existing -> 12 Target Tables)

### Summary Math
- **Existing `fedonix_hrms` database:** **29** application tables (defined in `src/db/schema/index.ts` across migrations `0000`–`0006`) + **1** Drizzle metadata table (`__drizzle_migrations`) = **30 physical tables**.
- **Tables Removed:** **19** existing application tables.
- **Tables Retained & Simplified:** **10** existing application tables (`29 - 19 = 10`).
- **New Tables Added:** **2** tables (`project_custom_fields`, `company_expense_categories`).
- **Target Schema:** `10 + 2 =` **12 application tables** (plus `__drizzle_migrations` = **13 physical tables**).

### Complete 29-Table Audit Inventory

| # | Existing Table | Migration | Decision | Target Table / Notes |
| :---: | :--- | :---: | :--- | :--- |
| 1 | `users` | `0000` | **Retain** | `users` (6 accounts: 1 `SUPER_ADMIN`, 5 `MEMBER`) |
| 2 | `sessions` | `0000` | **Retain** | `sessions` (opaque HMAC-SHA256 token hashes) |
| 3 | `audit_logs` | `0000` | **Retain (Simplify)** | `audit_logs` (streamlined metadata & indexes) |
| 4 | `system_settings` | `0000` | **Retain (Minimal)** | `system_settings` (key/value app config) |
| 5 | `clients` | `0001` | **Remove** | Projects created directly without clients |
| 6 | `projects` | `0001` | **Retain (Simplify)** | `projects` (remove `client_id`, `project_code`, `expected_delivery_date`, `internal_notes`, `is_archived`) |
| 7 | `project_assignments` | `0001` | **Remove** | All 6 users have equal operational access |
| 8 | `code_sequences` | `0001` | **Remove** | ULID `public_id` replaces sequential codes |
| 9 | `credentials` | `0002` | **Retain (Simplify)** | `credentials` (belongs directly to `project_id`; remove `client_id`, DEK wrapping columns) |
| 10 | `credential_fields` | `0002` | **Retain (Simplify)** | `credential_fields` (dynamic `field_name`, `is_sensitive`, AES-256-GCM via `CREDENTIAL_ENCRYPTION_KEY`) |
| 11 | `project_payments` | `0003` | **Retain (Simplify)** | `project_payments` (remove `account_id`, `receipt_url`, `payment_code`, `payment_type`) |
| 12 | `project_expenses` | `0003` | **Retain (Simplify)** | `project_expenses` (add `recipient` for `Commission`; remove `account_id`, `receipt_url`) |
| 13 | `financial_accounts` | `0004` | **Remove** | No multi-account cash register |
| 14 | `project_payment_refunds` | `0004` | **Remove** | Out of scope for simplified finance |
| 15 | `company_ledger_entries` | `0004` | **Remove** | Company Finance aggregates directly; zero duplicate ledger rows |
| 16 | `company_expenses` | `0004` | **Retain (Simplify)** | `company_expenses` (FK to `company_expense_categories`, `employee_name`, `salary_month`, `custom_fields_json`; no Cloudinary `receipt_url`) |
| 17 | `company_other_incomes` | `0004` | **Remove** | Company income comes from `project_payments` |
| 18 | `account_transfers` | `0004` | **Remove** | No multi-account transfers |
| 19 | `employees` | `0004` | **Remove** | Salaries recorded as simple `company_expenses` entries |
| 20 | `employee_salary_revisions` | `0004` | **Remove** | Complex HR/payroll removed |
| 21 | `salary_periods` | `0004` | **Remove** | Complex HR/payroll removed |
| 22 | `salary_payments` | `0004` | **Remove** | Replaced by `company_expenses` (`Salary` category) |
| 23 | `financial_attachments` | `0005` | **Remove** | Cloudinary receipt uploads removed per Stage 1 decision |
| 24 | `portfolio_projects` | `0006` | **Remove** | Public portfolio removed |
| 25 | `portfolio_images` | `0006` | **Remove** | Public portfolio removed |
| 26 | `portfolio_shares` | `0006` | **Remove** | Public portfolio sharing removed |
| 27 | `portfolio_share_items` | `0006` | **Remove** | Public portfolio sharing removed |
| 28 | `project_handovers` | `0006` | **Remove** | Replaced by stateless `Generate Handover Note` action |
| 29 | `handover_items` | `0006` | **Remove** | Replaced by stateless `Generate Handover Note` action |
| +1 | `project_custom_fields` | *New* | **Add** | Dynamic key/value custom fields per project |
| +2 | `company_expense_categories` | *New* | **Add** | Default + user-added company expense categories |

---

## 2. Design Principles

1. **Single Source of Truth for Finance:** Company Finance aggregates directly from `project_payments`, `project_expenses`, and `company_expenses` — guaranteeing zero double-counting.
2. **Integer Paise Only:** All monetary columns use `BIGINT UNSIGNED` storing integer paise (`₹1.00 = 100 paise`).
3. **Direct Project Ownership:** `credentials` and `project_custom_fields` reference `projects.id` directly (`ON DELETE CASCADE`).
4. **No Cloudinary / File Attachments:** `receipt_url` and `financial_attachments` are completely removed.
5. **Simple AES-256-GCM Encryption:** Sensitive `credential_fields` are encrypted server-side using `CREDENTIAL_ENCRYPTION_KEY` (32-byte base64 key in environment variables).

---

## 3. Target 12-Table Schema Specification

### 3.1 `users`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `username` `VARCHAR(64) UNIQUE NOT NULL`
- `display_name` `VARCHAR(120) NOT NULL`
- `password_hash` `VARCHAR(255) NOT NULL` (Argon2id)
- `role` `ENUM('SUPER_ADMIN', 'MEMBER') NOT NULL DEFAULT 'MEMBER'`
- `is_active` `BOOLEAN NOT NULL DEFAULT TRUE`
- `last_login_at`, `deactivated_at`, `created_at`, `updated_at`
- **Indexes:** `uq_users_public_id`, `uq_users_username`, `idx_users_role_active(role, is_active)`

### 3.2 `sessions`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `user_id` `BIGINT UNSIGNED NOT NULL FK -> users.id ON DELETE CASCADE`
- `token_hash` `CHAR(64) UNIQUE NOT NULL`
- `expires_at` `TIMESTAMP NOT NULL`
- `ip_address`, `user_agent`, `revoked_at`, `created_at`, `updated_at`
- **Indexes:** `uq_sessions_public_id`, `uq_sessions_token_hash`, `idx_sessions_user_revoked(user_id, revoked_at)`, `idx_sessions_expires(expires_at)`

### 3.3 `projects`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `name` `VARCHAR(160) NOT NULL`
- `status` `ENUM('PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE'`
- `start_date` `DATE NOT NULL`
- `completion_date` `DATE NULL`
- `description` `TEXT NULL`
- `website_url` `VARCHAR(500) NULL`
- `contract_amount_paise` `BIGINT UNSIGNED NOT NULL DEFAULT 0`
- `created_by_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `created_at`, `updated_at`
- **Indexes:** `uq_projects_public_id`, `idx_projects_status_created(status, created_at)`

### 3.4 `project_custom_fields`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `project_id` `BIGINT UNSIGNED NOT NULL FK -> projects.id ON DELETE CASCADE`
- `field_name` `VARCHAR(120) NOT NULL`
- `field_value` `TEXT NOT NULL`
- `sort_order` `INT NOT NULL DEFAULT 0`
- `created_at`, `updated_at`
- **Indexes:** `uq_pcf_public_id`, `idx_pcf_project_sort(project_id, sort_order)`

### 3.5 `credentials`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `project_id` `BIGINT UNSIGNED NOT NULL FK -> projects.id ON DELETE CASCADE`
- `name` `VARCHAR(160) NOT NULL`
- `login_url` `VARCHAR(500) NULL`
- `created_by_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `created_at`, `updated_at`
- **Indexes:** `uq_credentials_public_id`, `idx_credentials_project(project_id)`

### 3.6 `credential_fields`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `credential_id` `BIGINT UNSIGNED NOT NULL FK -> credentials.id ON DELETE CASCADE`
- `field_name` `VARCHAR(120) NOT NULL`
- `is_sensitive` `BOOLEAN NOT NULL DEFAULT FALSE`
- `plain_value` `TEXT NULL`
- `encrypted_value` `TEXT NULL`
- `iv` `VARCHAR(32) NULL`
- `auth_tag` `VARCHAR(32) NULL`
- `key_version` `SMALLINT UNSIGNED NOT NULL DEFAULT 1`
- `sort_order` `INT NOT NULL DEFAULT 0`
- `created_at`, `updated_at`
- **Indexes:** `uq_cf_public_id`, `idx_cf_credential_sort(credential_id, sort_order)`

### 3.7 `project_payments`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `project_id` `BIGINT UNSIGNED NOT NULL FK -> projects.id ON DELETE CASCADE`
- `amount_paise` `BIGINT UNSIGNED NOT NULL`
- `payment_date` `DATE NOT NULL`
- `description` `VARCHAR(500) NULL`
- `payment_method` `VARCHAR(40) NULL`
- `reference_number` `VARCHAR(120) NULL`
- `created_by_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `created_at`, `updated_at`
- **Indexes:** `uq_pp_public_id`, `idx_pp_project_date(project_id, payment_date)`, `idx_pp_date(payment_date)`

### 3.8 `project_expenses`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `project_id` `BIGINT UNSIGNED NOT NULL FK -> projects.id ON DELETE CASCADE`
- `category` `VARCHAR(80) NOT NULL`
- `amount_paise` `BIGINT UNSIGNED NOT NULL`
- `expense_date` `DATE NOT NULL`
- `description` `VARCHAR(500) NOT NULL`
- `recipient` `VARCHAR(160) NULL`
- `created_by_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `created_at`, `updated_at`
- **Indexes:** `uq_pe_public_id`, `idx_pe_project_date(project_id, expense_date)`, `idx_pe_date_category(expense_date, category)`

### 3.9 `company_expense_categories`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `name` `VARCHAR(80) UNIQUE NOT NULL`
- `is_system` `BOOLEAN NOT NULL DEFAULT FALSE`
- `created_at`
- **Indexes:** `uq_cec_public_id`, `uq_cec_name`

### 3.10 `company_expenses`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `category_id` `BIGINT UNSIGNED NOT NULL FK -> company_expense_categories.id ON DELETE RESTRICT`
- `amount_paise` `BIGINT UNSIGNED NOT NULL`
- `expense_date` `DATE NOT NULL`
- `description` `VARCHAR(500) NOT NULL`
- `employee_name` `VARCHAR(120) NULL`
- `salary_month` `CHAR(7) NULL`
- `custom_fields_json` `JSON NULL`
- `created_by_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `created_at`, `updated_at`
- **Indexes:** `uq_ce_public_id`, `idx_ce_date_cat(expense_date, category_id)`

### 3.11 `audit_logs`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `actor_user_id` `BIGINT UNSIGNED NULL FK -> users.id ON DELETE SET NULL`
- `actor_username` `VARCHAR(64) NULL`
- `action` `VARCHAR(64) NOT NULL`
- `entity_type` `VARCHAR(64) NOT NULL`
- `entity_id` `VARCHAR(64) NULL`
- `metadata_json` `JSON NULL`
- `created_at` `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`
- **Indexes:** `uq_audit_logs_public_id`, `idx_audit_created(created_at)`, `idx_audit_entity(entity_type, entity_id)`

### 3.12 `system_settings`
- `id` `BIGINT UNSIGNED PK AUTO_INCREMENT`
- `public_id` `CHAR(26) UNIQUE NOT NULL`
- `setting_key` `VARCHAR(120) UNIQUE NOT NULL`
- `setting_value_json` `JSON NOT NULL`
- `updated_at` `TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`
- **Indexes:** `uq_system_settings_public_id`, `uq_system_settings_key`
