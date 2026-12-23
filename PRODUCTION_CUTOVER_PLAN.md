# FEDONIX HRMS — Production Cutover Plan (Non-Executing)

**Status:** Plan Only — **Do NOT execute without explicit owner approval.**

---

## 1. Recommended Cutover Strategy (Zero-Risk Database Swap)

Rather than running `DROP TABLE` on `fedonix_hrms`, provision a **fresh production database** (`fedonix_hrms_v2`) in TiDB Cloud so `fedonix_hrms` remains untouched as an instant rollback target.

---

## 2. Step-by-Step Cutover Sequence

### Phase A: Pre-Cutover Backup & Verification
1. Take a fresh full logical backup of `fedonix_hrms` outside the repository (e.g., `D:\Ekodrx 2.0\FEDONIX\fedonix_hrms_backups\`).
2. Verify restore integrity in a disposable database (`0` row-count mismatches across all 30 tables).
3. Verify off-site backup copy exists.

### Phase B: Production Key & Environment Setup (Vercel)
Generate and store in Vercel Production Environment Variables (never commit to Git):
- `NODE_ENV=production`
- `APP_URL=https://<production-domain>`
- `DATABASE_URL=mysql://<user>:<password>@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms_v2`
- `DATABASE_SSL=true`
- `DATABASE_POOL_LIMIT=5`
- `DATABASE_QUERY_TIMEOUT_MS=10000`
- `SESSION_SECRET` (new 64-char hex secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `SESSION_MAX_AGE_DAYS=7`
- `CREDENTIAL_ENCRYPTION_KEY` (new 256-bit base64 key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) — **escrow offline in password manager + encrypted backup before any user adds credentials.**

### Phase C: Schema Migration & Six-User Account Setup
1. Provision `fedonix_hrms_v2` in TiDB Cloud.
2. Point a temporary migration session at `fedonix_hrms_v2` and apply `src/db/migrations_simplified/` (`0000`, `0001`, `0002` — 12 app tables + `__drizzle_migrations`).
3. Seed the 7 default `company_expense_categories` (`Salary`, `Office rent`, `Electricity`, `Internet`, `Travel`, `Equipment`, `Other`).
4. Seed the 6 existing user identities (`admin` as `SUPER_ADMIN`, plus `unaiskuruniyan`, `mrithulm`, `bijulalp`, `muhammedjaseemkc`, `vyshnavmt` as `MEMBER`) using a secure one-time bootstrap script (either preserving verified production password hashes if explicitly approved, or generating temporary one-time passwords distributed securely to each user and rotated immediately via `/users`).

### Phase D: Deployment, Health Checks & Post-Deployment Verification
1. Deploy the simplified Next.js build to Vercel.
2. Verify `GET /api/health` returns `200 OK` (`database: ok`).
3. Verify unauthenticated `GET /`, `/projects`, `/credentials`, `/company-finance`, `/users` redirect to `/login`.
4. Sign in as `admin` (`SUPER_ADMIN`), verify `/users` lists all 6 accounts, and verify `MEMBER` accounts cannot access `/users`.
5. Smoke test: create 1 test project -> add custom field -> add payment & expense -> add credential -> reveal/copy -> verify Company Finance & Dashboard totals -> delete test project.

### Phase E: Rollback Strategy
If any critical issue occurs post-cutover:
1. Revert Vercel `DATABASE_URL` back to `fedonix_hrms` and redeploy the previous production Git commit.
2. Because `fedonix_hrms` was never altered, rollback takes < 2 minutes with zero data loss.

---

## 3. Production Security Checklist
- [ ] `fedonix_hrms` backed up & restore-verified off-site
- [ ] `CREDENTIAL_ENCRYPTION_KEY` generated & escrowed offline
- [ ] `SESSION_SECRET` generated uniquely for production
- [ ] `fedonix_hrms_v2` migrated (`3` simplified migrations, `13` tables)
- [ ] 6 user identities active (`1 SUPER_ADMIN`, `5 MEMBER`)
- [ ] `/api/health` passing & unauthenticated redirects verified
