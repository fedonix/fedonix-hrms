# FEDONIX HRMS — Simplification Implementation Roadmap (Stage 0)

**Status:** Stage 0 Planning Only — Awaiting Owner Approval to Begin Stage 1

---

## Stage Overview & Dependencies

```
Stage 0 (Current: Audit & Plan)
   │
   ▼  [Owner Approval + Dev/Prod DB Separation]
Stage 1: Backup, DB Separation & Minimal 12-Table Schema
   │
   ▼
Stage 2: Auth (Cached), Users Management & App Shell (5 Nav Items)
   │
   ▼
Stage 3: Projects + Dynamic Custom Fields + Project Finance
   │
   ▼
Stage 4: Simplified Credentials (AES-256-GCM) + Handover Note Generator
   │
   ▼
Stage 5: Company Finance (Aggregated Reports + Expenses + Salary Entries)
   │
   ▼
Stage 6: Cleanup, Performance Verification, Tests & Production Cutover
```

---

## Stage 1 — Backup, Environment Separation & Minimal Schema
- **Dependencies:** Owner approval; separate TiDB dev database (`fedonix_hrms_dev`).
- **Tasks:**
  1. Take full logical backup of `fedonix_hrms` and verify restore in a test DB.
  2. Point `.env.local` to `fedonix_hrms_dev`.
  3. Replace `src/db/schema/index.ts` and `src/db/migrations/` with the clean 12-table schema.
  4. Seed the 6 existing user accounts (preserving identities/roles/passwords) and default `company_expense_categories`.
- **Exit Criteria:** `pnpm db:health` and `pnpm db:migrate` succeed on `fedonix_hrms_dev`; 6 users verified.

## Stage 2 — Auth Optimization, Users Module & 5-Item Navigation
- **Dependencies:** Stage 1.
- **Tasks:**
  1. Wrap `getCurrentUser()` in React `cache()` (`1` DB session query per request).
  2. Update `src/lib/navigation.ts` to 5 items: `Dashboard`, `Projects`, `Credentials`, `Company Finance`, `Users`.
  3. Build `/users` (`SUPER_ADMIN` only: create user, set initial password, reset password, enable/disable).
  4. Remove unused routes (`/clients`, `/employees`, `/portfolio`, `/handovers`, `/work`, `/s/[token]`, `/salaries`, `/finance/cash-register`, `/finance/income`, `/settings`, etc.).
- **Exit Criteria:** All 6 users can log in; `SUPER_ADMIN` can manage users; auth runs 1x per request.

## Stage 3 — Projects, Custom Fields & Project Finance
- **Dependencies:** Stage 2.
- **Tasks:**
  1. Build `/projects` and `/projects/[id]` without `clients` or `project_assignments`.
  2. Implement inline `project_custom_fields` (Add / Edit / Delete without full-page refresh).
  3. Implement Project Finance tab/section inside `/projects/[id]`: contract amount, payments, expenses (including `Commission` with optional recipient & payment date), integer paise calculations (`pending`, `profit`, `available cash`).
- **Exit Criteria:** Project CRUD, custom fields, and project finance calculations verified with unit + integration tests.

## Stage 4 — Simplified Credentials & Handover Note Generator
- **Dependencies:** Stage 3.
- **Tasks:**
  1. Implement direct AES-256-GCM encryption/decryption using `CREDENTIAL_ENCRYPTION_KEY` (replacing KEK/DEK envelope complexity).
  2. Build `/projects/[id]` Credentials section and `/credentials` global quick-lookup: dynamic name/value fields, show/hide toggle, one-click copy, quick add/edit/delete.
  3. Build `Generate Handover Note` modal inside `/projects/[id]`: field selection, sensitive values excluded by default with explicit confirmation + WhatsApp risk warning, editable preview, Copy, and `wa.me` link (no phone number persistence).
- **Exit Criteria:** Secrets encrypted in DB, one-click copy works, handover note excludes secrets by default.

## Stage 5 — Company Finance & Dashboard
- **Dependencies:** Stage 3 & Stage 4.
- **Tasks:**
  1. Build `/company-finance` aggregating `project_payments`, `project_expenses`, and `company_expenses` without duplicate ledger rows.
  2. Support default + custom `company_expense_categories`, optional custom fields, and simple `Salary` entries (`employee_name`, `salary_month`).
  3. Build monthly & overall summaries + unified transaction history.
  4. Build lean `/` Dashboard (minimal parallel queries).
- **Exit Criteria:** Zero double-counting between Project Finance and Company Finance; all metrics distinct.

## Stage 6 — Cleanup, Performance Benchmark & Production Cutover
- **Dependencies:** Stage 5.
- **Tasks:**
  1. Remove all dead Phase 2–7 code, unused validators, unused components, and excess `loading.tsx` files.
  2. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and measure query counts per page.
  3. Cut over production using fresh TiDB database (`fedonix_hrms_v2` or verified reset of `fedonix_hrms` after off-site backup).
- **Exit Criteria:** All checks green, query count <= 3 per page, fast interactive UX.
