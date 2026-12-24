# FEDONIX HRMS — Stage 1 Completion Report

**Stage:** Stage 1 — Safe Database Foundation  
**Status:** Complete & Verified — **STOPPED Awaiting Approval for Stage 2**

---

## 1. Reconciled Table Inventory

Full reconciliation is documented in [SIMPLIFIED_DATABASE_PLAN.md](./SIMPLIFIED_DATABASE_PLAN.md):
- **Existing `fedonix_hrms`:** **29** application tables (`0000`–`0006` migrations) + **1** Drizzle metadata table (`__drizzle_migrations`) = **30 physical tables**.
- **Removed:** **19** tables (`clients`, `project_assignments`, `code_sequences`, `financial_accounts`, `project_payment_refunds`, `company_ledger_entries`, `company_other_incomes`, `account_transfers`, `employees`, `employee_salary_revisions`, `salary_periods`, `salary_payments`, `financial_attachments`, `portfolio_projects`, `portfolio_images`, `portfolio_shares`, `portfolio_share_items`, `project_handovers`, `handover_items`).
- **Retained & Simplified:** **10** tables (`users`, `sessions`, `projects`, `credentials`, `credential_fields`, `project_payments`, `project_expenses`, `company_expenses`, `audit_logs`, `system_settings`).
- **Added:** **2** tables (`project_custom_fields`, `company_expense_categories`).
- **Math:** `29 - 19 + 2 = 12` target application tables (`13` physical tables in `fedonix_hrms_dev` including `__drizzle_migrations`).

---

## 2. Development / Production Database Separation Evidence

- **Local Development (`.env.local`):** Updated `DATABASE_URL` to point exclusively to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms_dev`.
- **Verification before migration:** `SELECT DATABASE()` returned `fedonix_hrms_dev` with `0` tables.
- **Production (`fedonix_hrms`):** Completely untouched. Verified `information_schema.TABLES` count in `fedonix_hrms` remains `30` tables. No Vercel production environment variables were modified.
- **Key Management:** Generated a 256-bit `CREDENTIAL_ENCRYPTION_KEY` in `.env.local` (not logged or committed) and documented in `.env.example`.

### `CREDENTIAL_ENCRYPTION_KEY` Backup & Recovery Procedure
1. **Generation:** 32-byte random key encoded as base64 (`crypto.randomBytes(32).toString("base64")`).
2. **Escrow:** Store a copy in the organization's password manager (e.g., 1Password/Bitwarden) and an offline encrypted backup. Never commit to Git or store in TiDB.
3. **Recovery:** If a server/deployment is recreated, restore `CREDENTIAL_ENCRYPTION_KEY` from escrow into the host environment variables (e.g., Vercel Environment Variables) before starting the application. Without this key, encrypted `credential_fields` cannot be decrypted.

---

## 3. Backup and Restore Verification (`fedonix_hrms`)

- **Backup File (outside repository):** `D:\Ekodrx 2.0\FEDONIX\fedonix_hrms_backups\fedonix_hrms_full_2026-12-23T15-32-00-552Z.sql`
- **Timestamp:** `2026-12-23T15:32:00Z`
- **File Size:** `93,223` bytes
- **Source Tables:** `30`
- **Restore Target:** Disposable database `fedonix_hrms_restore_test`
- **Restored Tables:** `30`
- **Row Count Mismatches:** `0` across all 30 tables (including `users: 6`, `credentials: 7`, `credential_fields: 7`, `projects: 1`, `project_payments: 2`, `project_expenses: 1`, `audit_logs: 34`, `__drizzle_migrations: 7`).
- **Cleanup:** Disposable database `fedonix_hrms_restore_test` dropped cleanly after verification.

---

## 4. Development Migration Results (`fedonix_hrms_dev`)

- **Schema File:** `src/db/schema/simplified.ts`
- **Drizzle Config:** `drizzle.simplified.config.ts`
- **Generated Migration:** `src/db/migrations_simplified/0000_familiar_charles_xavier.sql`
- **Safe Migrator:** `src/db/migrate-simplified.ts` (enforces `SELECT DATABASE() === 'fedonix_hrms_dev'`)
- **Verified Database State:**
  - `ACTIVE_DB`: `fedonix_hrms_dev`
  - `__drizzle_migrations`: `1` applied migration
  - `DEV_TABLES_COUNT`: `13` (`__drizzle_migrations` + 12 simplified tables)
  - `FOREIGN_KEYS_COUNT`: `13` referential constraints verified via `information_schema.REFERENTIAL_CONSTRAINTS`
  - `DISTINCT_INDEXES_COUNT`: `57` indexes verified via `information_schema.STATISTICS`

---

## 5. Six-User Seed Verification (`fedonix_hrms_dev`)

Seeded via `src/db/seed-simplified-dev.ts` using per-user random Argon2id hashes (no production password hashes copied):

| `public_id` | `username` | `display_name` | `role` | `is_active` |
| :--- | :--- | :--- | :--- | :---: |
| `01MAESP3PPZNZFCXT2RM3NB23B` | `admin` | Super Admin | `SUPER_ADMIN` | `1` |
| `01MAESP3PRYKY2EGTY3K151JGE` | `unaiskuruniyan` | Unais Kuruniyan | `MEMBER` | `1` |
| `01MAESP3PRW03G4B44VRFWKWJB` | `mrithulm` | Mrithul M | `MEMBER` | `1` |
| `01MAESP3PRKT4F9A5RBJZCJG34` | `bijulalp` | Bijulal P | `MEMBER` | `1` |
| `01MAESP3PR7V67HET8GWYEX8C3` | `muhammedjaseemkc` | Jaseem KC | `MEMBER` | `1` |
| `01MAESP3PRTAMGNHR3PWNY6W4P` | `vyshnavmt` | Vyshnav MT | `MEMBER` | `1` |

Also seeded `7` system `company_expense_categories`: `Salary`, `Office rent`, `Electricity`, `Internet`, `Travel`, `Equipment`, `Other`.

---

## 6. Typecheck, Lint, and Test Results

- `pnpm.cmd typecheck`: **PASS** (exit code `0`, 0 errors)
- `pnpm.cmd lint`: **PASS** (exit code `0`, 0 errors, 0 warnings)
- `pnpm.cmd test`: **PASS** (exit code `0`, `28` test files passed, `141` unit tests passed; `10` live TiDB integration test files / `17` tests skipped by default)

---

## 7. Outstanding Blockers / Notes for Stage 2

- **No blockers.**
- **Note for Stage 2:** `src/db/schema/simplified.ts` and `src/db/migrations_simplified/` were kept separate from legacy `src/db/schema/index.ts` during Stage 1 so existing application code continues to typecheck cleanly until Stage 2–5 rewrites replace the legacy modules.
- **Dev Logins:** Because production password hashes were not copied to `fedonix_hrms_dev`, Stage 2 will include a dev-only password reset or `SUPER_ADMIN` password set flow on `fedonix_hrms_dev` when testing local login.
