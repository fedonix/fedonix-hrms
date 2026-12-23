# FEDONIX HRMS — Database Reset & Backup Plan (Stage 0)

**Status:** Stage 0 Planning Only — **NO DESTRUCTIVE OPERATIONS AUTHORIZED IN STAGE 0**

> [!CAUTION]
> **CRITICAL FINDING:** `.env.local` on localhost currently sets `DATABASE_URL` to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms`, which is the **shared TiDB Cloud database**. Running any reset, drop, truncate, or migration locally right now would directly alter the shared/production database.

---

## 1. Environments Pointing to the Shared Database

1. **Local Development (`.env.local`):** Points to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms` (`DATABASE_SSL=true`).
2. **Production / Vercel Target:** Configured (or intended) to point to the same TiDB Cloud `fedonix_hrms` database.
3. **Existing Local Backups (`backups/`):**
   - `backups/phase7-baseline-2026-12-23T10-00-24-849Z.json`
   - `backups/phase7-baseline-2026-12-23T10-18-24-090Z.json`
   - `backups/phase7-pre-migration-2026-12-23T10-00-24-849Z.sql`
   - `backups/phase7-pre-migration-2026-12-23T10-18-24-090Z.sql`

---

## 2. Affected Tables & Records

All **29 existing tables** in `fedonix_hrms` (plus Drizzle's `__drizzle_migrations` table) will be affected by the rebuild:
- **Must Preserve / Export Before Reset:**
  - `users` (6 accounts: 1 `SUPER_ADMIN` + 5 `MEMBER`, including `public_id`, `username`, `display_name`, `password_hash`, `role`, `is_active`)
  - `credentials` & `credential_fields` (any live secrets encrypted with `CREDENTIAL_MASTER_KEY_V1`, exported/decrypted only during an authorized offline migration if needed)
  - `projects`, `project_payments`, `project_expenses`, `company_expenses`, `audit_logs`, `system_settings` (archived in logical backup for historical reference)
- **Will Be Dropped in Rebuild (19 tables):** `clients`, `project_assignments`, `code_sequences`, `financial_accounts`, `project_payment_refunds`, `company_ledger_entries`, `company_other_incomes`, `account_transfers`, `employees`, `employee_salary_revisions`, `salary_periods`, `salary_payments`, `financial_attachments`, `portfolio_projects`, `portfolio_images`, `portfolio_shares`, `portfolio_share_items`, `project_handovers`, `handover_items`.

---

## 3. Step-by-Step Safe Reset & Separation Procedure (For Stage 1+, After Approval)

### Step 1: Separate Development and Production Databases FIRST
1. In TiDB Cloud Console, create a **separate development database/cluster** (e.g., `fedonix_hrms_dev`) OR a dedicated local MySQL 8 / TiDB dev branch.
2. Update `.env.local` to point `DATABASE_URL` **exclusively** to `fedonix_hrms_dev`.
3. Keep production `DATABASE_URL` (`fedonix_hrms`) strictly in Vercel production environment variables (never in `.env.local`).
4. Verify with `pnpm db:health` that local dev connects to `fedonix_hrms_dev`, not `fedonix_hrms`.

### Step 2: Create Complete Logical Backup of `fedonix_hrms`
Before any destructive action on `fedonix_hrms`:
1. Export full logical SQL dump (schema + data) using `mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF` (or TiDB `dumpling`) into a timestamped file:
   `backups/pre-simplification-full-YYYY-MM-DDTHH-MM-SSZ.sql`
2. Also export a JSON snapshot of `users` (6 accounts) and `system_settings` to verify user identities/password hashes independently.
3. Copy the backup to **an independent external location** (encrypted cloud drive / offline storage outside the project workspace) so it cannot be overwritten or deleted by git/workspace operations.

### Step 3: Verify Backup Integrity & Restore Procedure
1. Check file size, line count, and presence of `CREATE TABLE` + `INSERT INTO` statements for all 29 tables.
2. Test-restore the SQL backup into a temporary disposable database (`fedonix_hrms_restore_test`) and verify row counts (`users = 6`, `projects`, `credentials`, `audit_logs`, etc.) before dropping anything in `fedonix_hrms`.

### Step 4: Controlled Reset & Migration Sequence (Dev First, Then Prod)
1. **On `fedonix_hrms_dev` first:**
   - Apply the new minimal 12-table Drizzle schema (`0000_simplified_init.sql`).
   - Run bootstrap/seed script to restore the **6 preserved user accounts** (preserving `username`, `display_name`, `role`, `password_hash`, `is_active`) and default `company_expense_categories` (`Salary`, `Office rent`, `Electricity`, `Internet`, `Travel`, `Equipment`, `Other`).
   - Run full test suite & manual verification against `fedonix_hrms_dev`.
2. **On `fedonix_hrms` (production) only after Stage 1–5 verification & explicit owner approval:**
   - Confirm fresh verified backup from Step 2–3 exists off-site.
   - Put app in maintenance / hold deployments.
   - Recreate schema cleanly (or swap to a fresh `fedonix_hrms_v2` database in TiDB Cloud and update Vercel `DATABASE_URL` — **database swap is even safer than in-place DROP** because `fedonix_hrms` remains intact as an instant rollback!).
   - Verify 6 users login, `CREDENTIAL_ENCRYPTION_KEY` is configured in Vercel, and run smoke tests.
