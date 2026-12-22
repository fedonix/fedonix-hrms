# FEDONIX – Business Solutions: Database Architecture & Schema Plan

> **Phase 1 Schema Alignment Update:** Phase 1 implements the 4 core foundation tables in `src/db/schema/index.ts` (`users`, `sessions`, `audit_logs`, `system_settings`) using **`BIGINT UNSIGNED AUTO_INCREMENT`** internal primary keys, **`CHAR(26)` ULID `public_id`** unique public identifiers, strict UTC **`TIMESTAMP DEFAULT CURRENT_TIMESTAMP`** (explicitly avoiding Drizzle `.defaultNow()` which emits TiDB-incompatible `DEFAULT (now())`), explicit foreign keys, and composite indexes. Unused OAuth/email tables (`accounts`, `verifications`, `two_factors`) were omitted because authentication is strictly username + password without email/2FA. `system_settings` stores `bootstrap_state`, `company_opening_balance` (integer paise, `countsAsRevenue: false`, `countsAsProjectIncome: false`), and `security_policy`. Subsequent business tables (`clients`, `projects`, `credential_groups`, `credential_fields`, finance, salaries, portfolio, handovers) will be added in Phases 2–7 following this exact PK + ULID + TiDB convention.

> **Database Engine:** TiDB Cloud Starter (MySQL 8.0-compatible distributed SQL)  
> **ORM & Driver:** Drizzle ORM (`drizzle-orm/mysql2`, `drizzle-kit`) + `mysql2` over TLS 1.2+  
> **Scope:** Simplified, normalized **16-table schema** tailored for a 6-account internal company platform (no multi-tenancy, no permission engine tables, no project-assignment gates)  
> **Primary Keys:** `VARCHAR(36)` UUIDv4/ULID strings (distributed hotspot-free & aligns with Better Auth)  
> **Monetary Storage:** `BIGINT` integer **paise** (`₹1.00 = 100 paise`)

---

## 1. Phase 0.1 Simplifications Applied

Compared to the initial draft, three unnecessary enterprise tables were intentionally removed to match FEDONIX's two-role internal model:
- **Removed `roles` & `role_permissions`:** Replaced with a single authoritative column `users.role ENUM('SUPER_ADMIN', 'MEMBER') NOT NULL DEFAULT 'MEMBER'`.
- **Removed `project_members`:** All 6 accounts (`1 SUPER_ADMIN` + `5 MEMBER`) have full operational access to every project and its credentials/finances, eliminating unnecessary project-level access gates.

All financial integrity guarantees, dynamic credential vault flexibility, foreign keys, indexes, and append-only audit logging remain fully intact.

---

## 2. TiDB Cloud Compatibility Evaluation

TiDB is wire-compatible with MySQL 8.0, **not** identical to single-node InnoDB. Every schema and ORM decision below respects TiDB behavior:

| MySQL Feature | TiDB Behavior | FEDONIX Architectural Rule |
| :--- | :--- | :--- |
| **Triggers & Stored Procedures** | **Not supported** in TiDB. | All multi-table invariants (salary → company expense 1:1 sync, void cascades, audit log writes) execute inside explicit TypeScript `db.transaction(...)` blocks. |
| **`CHECK` Constraints** | Parsed, but enforcement depends on `tidb_enable_check_constraint` (often off by default). | Never rely solely on SQL `CHECK` constraints. Enforce positive amounts, valid enums, and sensitivity invariants in Zod + server code. |
| **Foreign Keys** | Supported and enforced in modern TiDB (TiDB Cloud Starter). | Define explicit `FOREIGN KEY` constraints on all relations, use `ON DELETE RESTRICT` on financial ledgers, and verify `foreign_key_checks=ON` during Phase 1 DB smoke tests. |
| **`AUTO_INCREMENT` PKs** | Monotonic integers can cause TiKV write hotspots and leak sequential IDs. | Use application-generated `VARCHAR(36)` UUIDv4/ULID primary keys across all tables (matches Better Auth's string IDs). |
| **`FULLTEXT` Indexes** | InnoDB `FULLTEXT` behaves differently / is not standard on TiDB Starter. | Implement Portfolio search using indexed structured filters (`project_type`, `visibility`) + case-insensitive `LOWER(...) LIKE ?` across text columns (sub-10ms for hundreds to thousands of items). |
| **Transactions** | Pessimistic transactions (default) with Snapshot Isolation. | Use `db.transaction()` for every multi-write operation (`salary_payments` + `company_expenses`, credential writes + audit log, voiding + audit log). |
| **JSON Columns** | Supported (`JSON` type). | Use `JSON` only for auxiliary arrays/metadata (`technologies_json`, `included_group_ids_json`, `metadata_json`). Keep searchable portfolio tags in `tags_text VARCHAR(500)`. |
| **TLS Connections** | Mandatory on TiDB Cloud Starter. | Always configure `mysql2` with `ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true }`. |
| **Character Set** | `utf8mb4` supported. | Standardize all tables on `utf8mb4` for `₹` symbols, WhatsApp emojis, and client names. |

---

## 3. Entity-Relationship Overview (16 Canonical Tables)

```mermaid
erDiagram
    users ||--o{ sessions : owns
    users ||--o{ accounts : authenticates
    users ||--o| employees : linked_profile
    users ||--o{ audit_logs : performs

    clients ||--o{ projects : commissions
    projects ||--o{ credential_groups : secures
    credential_groups ||--o{ credential_fields : contains
    projects ||--o{ project_payments : receives
    projects ||--o{ project_expenses : incurs
    projects ||--o{ project_handovers : delivers
    projects ||--o| portfolio_items : showcased_in

    employees ||--o{ salary_payments : paid_via
    salary_payments ||--|| company_expenses : syncs_1_to_1
```

---

## 4. Complete Table Specifications

### 4.1 Authentication Domain (Better Auth + Two-Role Model)

#### 1. `users`
Stores the **6 provisioned internal accounts** (`1 SUPER_ADMIN` + `5 MEMBER`).

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | Better Auth user ID |
| `name` | `VARCHAR(120)` | `NOT NULL` | Individual full name |
| `email` | `VARCHAR(191)` | `UNIQUE NOT NULL` | Individual login email (no shared logins) |
| `email_verified` | `TINYINT(1)` | `NOT NULL DEFAULT 1` | Provisioned internally |
| `image` | `VARCHAR(512)` | `NULL` | Optional Cloudinary avatar URL |
| `role` | `ENUM('SUPER_ADMIN','MEMBER')` | `NOT NULL DEFAULT 'MEMBER'` | Authoritative two-role enum |
| `is_active` | `TINYINT(1)` | `NOT NULL DEFAULT 1` | Setting `0` immediately blocks login & invalidates access |
| `two_factor_enabled` | `TINYINT(1)` | `NOT NULL DEFAULT 0` | Better Auth `twoFactor` TOTP state |
| `last_login_at` | `TIMESTAMP` | `NULL` | Security visibility |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | UTC |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `uq_users_email (email)`, `idx_users_role_active (role, is_active)`

#### 2. `sessions` (Better Auth)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | |
| `user_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE CASCADE) NOT NULL` | |
| `token` | `VARCHAR(191)` | `UNIQUE NOT NULL` | Opaque session token |
| `expires_at` | `TIMESTAMP` | `NOT NULL` | Session expiration |
| `ip_address` | `VARCHAR(45)` | `NULL` | IPv4/IPv6 |
| `user_agent` | `VARCHAR(255)` | `NULL` | Device context |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_sessions_user (user_id)`, `idx_sessions_expires (expires_at)`

#### 3. `accounts` (Better Auth)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | |
| `user_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE CASCADE) NOT NULL` | |
| `account_id` | `VARCHAR(191)` | `NOT NULL` | Provider account identifier |
| `provider_id` | `VARCHAR(64)` | `NOT NULL` | `'credential'` for email/password |
| `password` | `VARCHAR(255)` | `NULL` | Salted `scrypt` hash (never plaintext) |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_accounts_user (user_id)`, `uq_accounts_provider (provider_id, account_id)`

#### 4. `verifications` (Better Auth)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | |
| `identifier` | `VARCHAR(191)` | `NOT NULL` | Email / user ID |
| `value` | `TEXT` | `NOT NULL` | Hashed verification payload |
| `expires_at` | `TIMESTAMP` | `NOT NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_verifications_identifier (identifier)`, `idx_verifications_expires (expires_at)`

> **Better Auth Plugin Tables Note:** When Better Auth's `twoFactor` plugin and DB rate limiter are enabled in Phase 1, Better Auth's Drizzle adapter also manages two small support tables (`two_factors` and `rate_limit`) automatically generated via CLI—requiring zero external Redis infrastructure.

---

### 4.2 Client & Project Management Domain

#### 5. `clients`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `name` | `VARCHAR(120)` | `NOT NULL` | Primary contact person |
| `company_name` | `VARCHAR(160)` | `NULL` | Business/brand name |
| `email` | `VARCHAR(191)` | `NULL` | Contact email |
| `phone` | `VARCHAR(32)` | `NULL` | Primary phone |
| `whatsapp_number` | `VARCHAR(32)` | `NULL` | E.164 or Indian mobile format |
| `address` | `TEXT` | `NULL` | Billing/business address |
| `notes` | `TEXT` | `NULL` | Internal CRM notes |
| `is_archived` | `TINYINT(1)` | `NOT NULL DEFAULT 0` | Soft archive |
| `created_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_clients_archived_name (is_archived, name)`, `idx_clients_company (company_name)`

#### 6. `projects`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_code` | `VARCHAR(24)` | `UNIQUE NOT NULL` | Human-readable code, e.g., `FDX-2026-001` |
| `client_id` | `VARCHAR(36)` | `FK -> clients.id (ON DELETE RESTRICT) NOT NULL` | |
| `name` | `VARCHAR(160)` | `NOT NULL` | Project title |
| `description` | `TEXT` | `NULL` | Scope & deliverables |
| `website_url` | `VARCHAR(512)` | `NULL` | Live or staging URL |
| `status` | `ENUM('LEAD','PLANNING','IN_PROGRESS','REVIEW','COMPLETED','ON_HOLD','ARCHIVED')` | `NOT NULL DEFAULT 'PLANNING'` | Lifecycle status |
| `contract_amount_paise` | `BIGINT` | `NOT NULL DEFAULT 0` | Agreed contract value in paise (`>= 0`) |
| `start_date` | `DATE` | `NULL` | `YYYY-MM-DD` |
| `target_delivery_date` | `DATE` | `NULL` | Planned delivery |
| `actual_delivery_date` | `DATE` | `NULL` | Actual completion/handover date |
| `created_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `archived_at` | `TIMESTAMP` | `NULL` | Soft archive timestamp |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `uq_projects_code (project_code)`, `idx_projects_client (client_id)`, `idx_projects_status_archived (status, archived_at)`, `idx_projects_delivery (target_delivery_date)`

---

### 4.3 Dynamic Credential Vault Domain

> **Design Guarantee:** Zero hardcoded service schemas. Every platform (GitHub, Gmail, Domain Registrar, Hosting, Cloudinary, Supabase, cPanel, etc.) is modeled dynamically as `Project → Credential Group → Custom Fields`.

#### 7. `credential_groups`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_id` | `VARCHAR(36)` | `FK -> projects.id (ON DELETE CASCADE) NOT NULL` | Parent project |
| `platform_name` | `VARCHAR(120)` | `NOT NULL` | Free-text platform name (e.g., `GitHub`, `Hostinger`, `Gmail`) |
| `category_tag` | `VARCHAR(64)` | `NULL` | Optional grouping label (`Hosting`, `Domain`, `Email`, `Cloud`, `Other`) |
| `login_url` | `VARCHAR(512)` | `NULL` | Optional quick-launch portal URL |
| `notes_encrypted` | `TEXT` | `NULL` | Optional AES-256-GCM encrypted notes (base64) |
| `notes_iv` | `VARCHAR(32)` | `NULL` | Base64 12-byte IV |
| `notes_auth_tag` | `VARCHAR(32)` | `NULL` | Base64 16-byte GCM auth tag |
| `notes_key_version` | `SMALLINT` | `NULL` | Encryption key version |
| `sort_order` | `INT` | `NOT NULL DEFAULT 0` | Reorder support |
| `created_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `updated_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `deleted_at` | `TIMESTAMP` | `NULL` | Soft delete for safe recovery |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_cred_groups_project_order (project_id, deleted_at, sort_order)`

#### 8. `credential_fields`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `group_id` | `VARCHAR(36)` | `FK -> credential_groups.id (ON DELETE CASCADE) NOT NULL` | Parent group |
| `label` | `VARCHAR(120)` | `NOT NULL` | Arbitrary label (`Email`, `Password`, `Recovery Email`, `API Key`, etc.) |
| `field_type` | `ENUM('TEXT','EMAIL','USERNAME','PASSWORD','SECRET','API_KEY','URL','MULTILINE')` | `NOT NULL DEFAULT 'TEXT'` | Drives UI rendering & default sensitivity |
| `is_sensitive` | `TINYINT(1)` | `NOT NULL DEFAULT 1` | When `1`, value is strictly encrypted; NEVER stored in `plain_value` |
| `plain_value` | `TEXT` | `NULL` | Populated ONLY when `is_sensitive = 0` |
| `encrypted_value` | `TEXT` | `NULL` | Base64 AES-256-GCM ciphertext; populated ONLY when `is_sensitive = 1` |
| `iv` | `VARCHAR(32)` | `NULL` | Base64 96-bit (12-byte) CSPRNG IV; unique per write |
| `auth_tag` | `VARCHAR(32)` | `NULL` | Base64 128-bit (16-byte) GCM auth tag |
| `key_version` | `SMALLINT` | `NULL` | Key version (`1`, `2`, ...) for rotation |
| `sort_order` | `INT` | `NOT NULL DEFAULT 0` | User-controlled order |
| `updated_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_cred_fields_group_order (group_id, sort_order)`, `idx_cred_fields_key_version (key_version)`
- **Server-Enforced Invariant:** `field_type IN ('PASSWORD', 'SECRET', 'API_KEY')` always forces `is_sensitive = 1` on the server regardless of client payload.

---

### 4.4 Project Finance Domain

#### 9. `project_payments`
Append-only client payment receipts (voidable to preserve financial history).

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_id` | `VARCHAR(36)` | `FK -> projects.id (ON DELETE RESTRICT) NOT NULL` | |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `payment_type` | `ENUM('ADVANCE','MILESTONE','FINAL','MAINTENANCE','OTHER')` | `NOT NULL` | |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `payment_date` | `DATE` | `NOT NULL` | Business receipt date |
| `reference_number` | `VARCHAR(120)` | `NULL` | UTR / UPI Ref / Cheque # |
| `notes` | `TEXT` | `NULL` | |
| `recorded_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Excludes record from active totals when non-null |
| `voided_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NULL` | |
| `void_reason` | `VARCHAR(255)` | `NULL` | Required when voiding |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_proj_pay_project_void (project_id, voided_at, payment_date)`, `idx_proj_pay_date (payment_date, voided_at)`

#### 10. `project_expenses`
Direct project-specific costs (strictly separate from `company_expenses`).

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_id` | `VARCHAR(36)` | `FK -> projects.id (ON DELETE RESTRICT) NOT NULL` | |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `category` | `VARCHAR(64)` | `NOT NULL` | e.g., `DOMAIN`, `HOSTING`, `PLUGIN`, `THEME`, `SUBCONTRACTOR`, `API`, `OTHER` |
| `description` | `VARCHAR(500)` | `NOT NULL` | |
| `expense_date` | `DATE` | `NOT NULL` | |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL DEFAULT 'UPI'` | |
| `vendor_name` | `VARCHAR(120)` | `NULL` | |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary `secure_url` |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Cloudinary `public_id` for cleanup |
| `recorded_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | |
| `voided_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NULL` | |
| `void_reason` | `VARCHAR(255)` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_proj_exp_project_void (project_id, voided_at, expense_date)`, `idx_proj_exp_date (expense_date, voided_at)`

---

### 4.5 Employees, Salaries & Company Finance Domain

#### 11. `employees`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `user_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE SET NULL) UNIQUE NULL` | Optional link to internal login account |
| `employee_code` | `VARCHAR(24)` | `UNIQUE NOT NULL` | e.g., `EMP-001` |
| `full_name` | `VARCHAR(120)` | `NOT NULL` | |
| `email` | `VARCHAR(191)` | `NULL` | |
| `phone` | `VARCHAR(32)` | `NULL` | |
| `designation` | `VARCHAR(100)` | `NOT NULL` | |
| `monthly_salary_paise` | `BIGINT` | `NOT NULL DEFAULT 0` | Monthly base salary in paise |
| `joining_date` | `DATE` | `NOT NULL` | |
| `exit_date` | `DATE` | `NULL` | |
| `status` | `ENUM('ACTIVE','INACTIVE','EXITED')` | `NOT NULL DEFAULT 'ACTIVE'` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_employees_status (status)`

#### 12. `salary_payments`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `employee_id` | `VARCHAR(36)` | `FK -> employees.id (ON DELETE RESTRICT) NOT NULL` | |
| `salary_month` | `CHAR(7)` | `NOT NULL` | `YYYY-MM` (e.g., `2026-12`) |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `payment_kind` | `ENUM('REGULAR','PARTIAL','ADVANCE','BONUS','SETTLEMENT')` | `NOT NULL` | |
| `payment_date` | `DATE` | `NOT NULL` | Cash disbursement date |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `reference_number` | `VARCHAR(120)` | `NULL` | |
| `notes` | `TEXT` | `NULL` | |
| `recorded_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Voiding atomically voids linked `company_expenses` row |
| `voided_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NULL` | |
| `void_reason` | `VARCHAR(255)` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_salary_emp_month (employee_id, salary_month, voided_at)`, `idx_salary_pay_date (payment_date, voided_at)`

#### 13. `company_expenses`
Company-wide operating costs (strictly separate from `project_expenses`).

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` |
| `category` | `ENUM('SALARY','RENT','INTERNET','ELECTRICITY','SOFTWARE','MARKETING','EQUIPMENT','GENERAL','TAX_LEGAL','OTHER')` | `NOT NULL` | |
| `description` | `VARCHAR(500)` | `NOT NULL` | Auto-populated for linked salary rows |
| `expense_date` | `DATE` | `NOT NULL` | Matches `salary_payments.payment_date` when linked |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | |
| `vendor_name` | `VARCHAR(120)` | `NULL` | Employee name or vendor |
| `reference_number` | `VARCHAR(120)` | `NULL` | |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary receipt URL |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Cloudinary `public_id` |
| `salary_payment_id` | `VARCHAR(36)` | `FK -> salary_payments.id (ON DELETE RESTRICT) UNIQUE NULL` | **1:1 Anti-Double-Counting Link** |
| `recorded_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `voided_at` | `TIMESTAMP` | `NULL` | Synced atomically with `salary_payments` when linked |
| `voided_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NULL` | |
| `void_reason` | `VARCHAR(255)` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
- **Indexes:** `uq_company_exp_salary (salary_payment_id)`, `idx_company_exp_date_cat (expense_date, category, voided_at)`

---

### 4.6 Portfolio, Handover & Audit Domains

#### 14. `portfolio_items`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_id` | `VARCHAR(36)` | `FK -> projects.id (ON DELETE SET NULL) NULL` | Optional link to internal project |
| `project_name` | `VARCHAR(160)` | `NOT NULL` | |
| `website_url` | `VARCHAR(512)` | `NOT NULL` | Live URL (`https://...`) |
| `project_type` | `VARCHAR(64)` | `NOT NULL` | Presets: `E-commerce`, `Business Website`, `Other` + free custom type |
| `category` | `VARCHAR(120)` | `NOT NULL` | **Free-text category** (NO hardcoded category table) |
| `description` | `TEXT` | `NULL` | |
| `technologies_json` | `JSON` | `NULL` | Optional string array |
| `tags_text` | `VARCHAR(500)` | `NULL` | Searchable keywords/tags |
| `image_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary `secure_url` |
| `image_public_id` | `VARCHAR(255)` | `NULL` | Cloudinary `public_id` |
| `visibility` | `ENUM('INTERNAL','CLIENT_SHAREABLE','ARCHIVED')` | `NOT NULL DEFAULT 'CLIENT_SHAREABLE'` | |
| `created_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `updated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_portfolio_vis_type (visibility, project_type)`, `idx_portfolio_category (category)`, `idx_portfolio_created (created_at)`

#### 15. `project_handovers`
Stores handover metadata and non-secret WhatsApp greeting only. **Never stores plaintext passwords or generated PDFs.**

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `project_id` | `VARCHAR(36)` | `FK -> projects.id (ON DELETE RESTRICT) NOT NULL` | |
| `handover_date` | `DATE` | `NOT NULL` | |
| `client_recipient_name` | `VARCHAR(120)` | `NOT NULL` | |
| `website_url_snapshot` | `VARCHAR(512)` | `NULL` | |
| `whatsapp_greeting_text` | `TEXT` | `NOT NULL` | Zero raw passwords by default |
| `included_group_ids_json` | `JSON` | `NOT NULL` | Array of `credential_groups.id` included in export |
| `is_password_protected` | `TINYINT(1)` | `NOT NULL DEFAULT 1` | |
| `additional_notes` | `TEXT` | `NULL` | |
| `generated_by_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE RESTRICT) NOT NULL` | |
| `generated_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
| `download_count` | `INT` | `NOT NULL DEFAULT 1` | |
- **Indexes:** `idx_handovers_project (project_id, generated_at)`

#### 16. `audit_logs`
Append-only security and financial trail (readable by all 6 authenticated users; zero `UPDATE`/`DELETE` endpoints).

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(36)` | `PK` | UUID |
| `actor_user_id` | `VARCHAR(36)` | `FK -> users.id (ON DELETE SET NULL) NULL` | Individual user ID (proves why shared logins are banned) |
| `actor_role` | `VARCHAR(32)` | `NULL` | `'SUPER_ADMIN'` or `'MEMBER'` snapshot |
| `action` | `VARCHAR(64)` | `NOT NULL` | e.g., `CREDENTIAL_REVEALED`, `HANDOVER_PDF_EXPORTED`, `PAYMENT_VOIDED` |
| `entity_type` | `VARCHAR(64)` | `NOT NULL` | |
| `entity_id` | `VARCHAR(36)` | `NULL` | |
| `project_id` | `VARCHAR(36)` | `NULL` | |
| `metadata_json` | `JSON` | `NULL` | Strictly scrubbed of all secret values |
| `ip_address` | `VARCHAR(45)` | `NULL` | |
| `user_agent` | `VARCHAR(255)` | `NULL` | |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | |
- **Indexes:** `idx_audit_created (created_at)`, `idx_audit_actor (actor_user_id, created_at)`, `idx_audit_project (project_id, created_at)`, `idx_audit_action (action, created_at)`

---

## 5. Financial Data Model & Anti-Double-Counting Guarantees

### 5.1 Integer Paise Precision
- Every monetary column uses `_paise` suffix and `BIGINT` (`mode: 'number'` in Drizzle; safe up to `₹90 trillion`).
- User input is parsed with string-safe decimal parsing (avoiding IEEE-754 floating-point drift).

### 5.2 Authoritative Calculations (Filtering `voided_at IS NULL`)

#### Per-Project Finance
| Metric | Formula | Example (`₹15,000` contract, `₹2,000` advance, `₹500` expenses) |
| :--- | :--- | :--- |
| **Contract Amount** | `projects.contract_amount_paise` | `₹15,000` (`1,500,000` paise) |
| **Total Payments Received** | `SUM(project_payments.amount_paise)` | `₹2,000` (`200,000` paise) |
| **Outstanding Amount** | `Contract Amount - Total Payments Received` | `₹13,000` (`1,300,000` paise) |
| **Total Project Expenses** | `SUM(project_expenses.amount_paise)` | `₹500` (`50,000` paise) |
| **Available Project Cash** | `Total Payments Received - Total Project Expenses` | `₹1,500` (`150,000` paise) |
| **Project Profit** | `Contract Amount - Total Project Expenses` | `₹14,500` (`1,450,000` paise) |

#### Company-Wide Finance (3 Strictly Separate Reports)
1. **Project Profitability Report (Accrual / Contractual View):** `Total Contracted Value` vs. `Total Direct Project Expenses` → `Gross Project Profit`. Never mixes company overhead or unpaid receivables with cash.
2. **Actual Cash Flow Report (Cash-Basis View):** `SUM(project_payments)` − `SUM(project_expenses)` − `SUM(company_expenses)` = `Net Cash Flow` (period or cumulative). Because salaries are stored once inside `company_expenses` via `UNIQUE(salary_payment_id)`, salaries are deducted **exactly once**.
3. **Company Operating Expenses Report:** Category breakdown of `company_expenses` across Monthly (`YYYY-MM`), Quarterly (`YYYY-Q#`), and Yearly (`YYYY`) windows.

#### Salary-to-Company-Expense Sync Rule
- Recording a `salary_payments` entry inside `db.transaction()` automatically creates one linked `company_expenses` row (`category = 'SALARY'`, `salary_payment_id = salary_payment.id`).
- Voiding a `salary_payments` entry atomically voids its linked `company_expenses` row.
- Direct manual entry/voiding of `category = 'SALARY'` rows in the Company Expenses form/action is blocked on the server so salary payouts can never be double-counted.

#### Employee Pending Salary Formula (Per Month `YYYY-MM`)
- `Paid Toward Base Salary` = `SUM(salary_payments.amount_paise)` for `(employee_id, salary_month)` where `voided_at IS NULL` and `payment_kind IN ('REGULAR', 'PARTIAL', 'ADVANCE', 'SETTLEMENT')`.
- `Bonuses Paid` = `SUM(salary_payments.amount_paise)` where `payment_kind = 'BONUS'` (tracked separately so bonuses do not falsely reduce base salary owed).
- `Pending Salary` = `MAX(0, employees.monthly_salary_paise - Paid Toward Base Salary)`.
- `Advance / Overpaid Balance` = `MAX(0, Paid Toward Base Salary - employees.monthly_salary_paise)`.
