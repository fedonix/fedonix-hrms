# FEDONIX — Stage 8.2: Fresh Production Database Initialization Plan

**Status:** **PREPARED — AWAITING OWNER APPROVAL** (No database modifications executed)  
**Target Production Database:** `fedonix_hrms_prod`  
**Preserved Databases:** `fedonix_hrms_dev` (local dev), `fedonix_hrms` (legacy production — untouched)

---

## 1. Preflight Inspection Summary (Phase A)

### Migration Files & Execution Order
Verified in [meta/_journal.json](./src/db/migrations_simplified/meta/_journal.json):
1. `0000_familiar_charles_xavier.sql` (`idx: 0`, `when: 1798040014503`) — Creates all 12 application tables, 13 foreign key constraints, and 14 non-unique secondary indexes (plus primary keys and unique constraints).
2. `0001_opposite_mathemanic.sql` (`idx: 1`, `when: 1798040667584`) — Alters `projects.start_date` to nullable `date`; adds `project_expenses.notes`; adds `idempotency_key` and unique indexes `uq_pe_idempotency(project_id, idempotency_key)` and `uq_pp_idempotency(project_id, idempotency_key)`.
3. `0002_messy_blonde_phantom.sql` (`idx: 2`, `when: 1798041486014`) — Adds `company_expense_categories.is_active` (`boolean NOT NULL DEFAULT true`); adds `company_expenses.notes`; adds `company_expenses.idempotency_key` and unique index `uq_ce_idempotency(idempotency_key)`.

### Expected Production Schema (`13` Physical Tables)
- **12 Application Tables** (from [src/db/schema/simplified.ts](./src/db/schema/simplified.ts)):
  1. `users`
  2. `sessions`
  3. `projects`
  4. `project_custom_fields`
  5. `credentials`
  6. `credential_fields`
  7. `project_payments`
  8. `project_expenses`
  9. `company_expense_categories`
  10. `company_expenses`
  11. `audit_logs`
  12. `system_settings`
- **1 Drizzle Tracking Table:** `__drizzle_migrations`
- **Foreign Keys (`13`):**
  - `sessions.user_id -> users.id` (`ON DELETE CASCADE`)
  - `projects.created_by_user_id -> users.id` (`ON DELETE SET NULL`)
  - `project_custom_fields.project_id -> projects.id` (`ON DELETE CASCADE`)
  - `credentials.project_id -> projects.id` (`ON DELETE CASCADE`)
  - `credentials.created_by_user_id -> users.id` (`ON DELETE SET NULL`)
  - `credential_fields.credential_id -> credentials.id` (`ON DELETE CASCADE`)
  - `project_payments.project_id -> projects.id` (`ON DELETE CASCADE`)
  - `project_payments.created_by_user_id -> users.id` (`ON DELETE SET NULL`)
  - `project_expenses.project_id -> projects.id` (`ON DELETE CASCADE`)
  - `project_expenses.created_by_user_id -> users.id` (`ON DELETE SET NULL`)
  - `company_expenses.category_id -> company_expense_categories.id` (`ON DELETE RESTRICT`)
  - `company_expenses.created_by_user_id -> users.id` (`ON DELETE SET NULL`)
  - `audit_logs.actor_user_id -> users.id` (`ON DELETE SET NULL`)
- **Indexes:** 12 primary keys, 19 unique constraints/indexes (`uq_*`), and 14 non-unique secondary indexes (`idx_*`), plus MySQL/TiDB FK backing indexes.

### Why Existing Dev Scripts Are Unsafe for Production
- [src/db/migrate-simplified.ts](./src/db/migrate-simplified.ts) imports `@/db/load-env` (reads `.env.local`), uses `getPool()` (reads `DATABASE_URL`), and aborts unless `DATABASE() === 'fedonix_hrms_dev'`.
- [drizzle.simplified.config.ts](./drizzle.simplified.config.ts) imports `./src/db/load-env` and reads `DATABASE_URL`.
- [src/db/seed-simplified-dev.ts](./src/db/seed-simplified-dev.ts) inserts 6 hardcoded dev user accounts (`admin`, `unaiskuruniyan`, `mrithulm`, `bijulalp`, `muhammedjaseemkc`, `vyshnavmt`) with random dev passwords alongside the 7 system categories. **It must never be run in production.**

---

## 2. Production Initialization & Isolation Design (Phase B & C)

Created isolated production-only CLI scripts (no `.env.local` loading, no `@/db` import):
- [src/db/prod-connection.ts](./src/db/prod-connection.ts):
  - Reads `process.env.PRODUCTION_DATABASE_URL` directly and rejects any URL whose database path is not `fedonix_hrms_prod`.
  - Unconditionally enforces TLS (`minVersion: "TLSv1.2"`, `rejectUnauthorized: true`, optional `DATABASE_SSL_CA`).
  - Verifies `SELECT DATABASE()` === `fedonix_hrms_prod` and `SHOW SESSION STATUS` confirms active `Ssl_version` and `Ssl_cipher`.
  - Redacts `mysql://` URLs from any error output.
- [src/db/init-prod.ts](./src/db/init-prod.ts):
  - **Pre-flight empty-DB gate:** Queries `information_schema.TABLES` for `fedonix_hrms_prod`. If `COUNT > 0` (any existing or unexpected table, or partial `__drizzle_migrations`), aborts immediately without dropping, truncating, or altering anything.
  - Applies `src/db/migrations_simplified` (`0000`, `0001`, `0002`) via Drizzle `migrate()`.
  - Seeds **only** the 7 default system `company_expense_categories` (`isSystem: true`, `isActive: true`):
    1. `Salary`
    2. `Office rent`
    3. `Electricity`
    4. `Internet`
    5. `Travel`
    6. `Equipment`
    7. `Other`
  - Verifies post-migration state: `13` physical tables, `3` migrations, `13` foreign keys, `7` system categories, and `0` user rows.
- [src/db/create-prod-admin.ts](./src/db/create-prod-admin.ts):
  - Verifies `PRODUCTION_DATABASE_URL`, TLS, and `SELECT DATABASE() === 'fedonix_hrms_prod'`.
  - Aborts if `admin` or any `SUPER_ADMIN` already exists in `users`.
  - Requires an interactive TTY and reads + confirms the password via hidden raw-mode `stdin` prompt (never CLI args, env vars, or logs).
  - Validates against `strongPasswordSchema` (min 12 chars, max 128, >=1 lowercase, >=1 uppercase, >=1 number).
  - Hashes with `hashPassword()` from [src/server/auth/password.ts](./src/server/auth/password.ts) (Argon2id: `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`, `outputLen: 32`).
  - Inserts `username: "admin"`, `displayName: "Super Admin"`, `role: "SUPER_ADMIN"`, `isActive: true` with a fresh `ulid()`. No member accounts are created.

---

## 3. Risks & Blockers

- **Target Database State:** `fedonix_hrms_prod` must exist in TiDB Cloud and be completely empty (`0` tables) before running `init-prod.ts`.
- **Interactive TTY:** `create-prod-admin.ts` requires an interactive terminal (`process.stdin.isTTY`) for hidden password entry.
- **Credential & Session Secrets:** Application deployment (later stage) will also require production `SESSION_SECRET` and `CREDENTIAL_ENCRYPTION_KEY` in Vercel, though database initialization itself does not require them.
- **No blockers** for running `init-prod.ts` and `create-prod-admin.ts` once `PRODUCTION_DATABASE_URL` is provided in the shell session and owner approval is granted.

---

## 4. Exact Execution Commands (Run Only After Approval)

Set `PRODUCTION_DATABASE_URL` in the current PowerShell session only (never in `.env.local` or Git), verify read-only connectivity, initialize schema + 7 categories, and create the initial `SUPER_ADMIN`:

```powershell
# 1. Set production URL in current shell session only (do not save to .env.local)
$env:PRODUCTION_DATABASE_URL = "mysql://<user>:<password>@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms_prod"

# 2. Read-only connection + TLS verification
npx tsx src/db/verify-prod-connection.ts

# 3. Verify empty target, apply 0000-0002 migrations, seed 7 system categories
npx tsx src/db/init-prod.ts

# 4. Create initial SUPER_ADMIN 'admin' via hidden interactive password prompt
npx tsx src/db/create-prod-admin.ts

# 5. Clear production URL from shell session when done
Remove-Item Env:PRODUCTION_DATABASE_URL
```
