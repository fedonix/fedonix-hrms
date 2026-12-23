# FEDONIX HRMS — Phase 4: Test Plan & Acceptance Criteria

**Test Runner:** Vitest `4.1.0` (`vitest.config.ts`, Node environment, `@/` alias)  
**Commands:**
- Unit & static regression suite: `pnpm test`
- Full live TiDB Cloud integration suite: `RUN_TIDB_INTEGRATION_TESTS=true pnpm test`
- Static gates: `pnpm typecheck`, `pnpm lint`, `pnpm build`

All Phase 4 integration tests follow the Phase 2/3 hygiene contract (`tests/phase2-tidb-integration.test.ts`, `tests/phase3-tidb-integration.test.ts`): gated behind `RUN_TIDB_INTEGRATION_TESTS=true`, using real bootstrapped accounts, cleaning up all synthetic records in `afterAll`, closing the pool with `closeDbPool()`, and leaving zero residue in TiDB.

---

## 1. Unit Test Specifications

### 1.1 `tests/money-phase4.test.ts` — Precision Parsing, Formatting & Financial Formulas

| Test Group | Test Cases | Expected Result |
| :--- | :--- | :--- |
| **INR-to-Paise Parsing** | `"15000"`, `"2000"`, `"500"`, `"0"` (`allowZero: true`), `"0.01"`, `"0.5"`, `"0.50"`, `"199.99"`, `"19.99"`, `"100000000.99"` | Exact integer paise: `1_500_000`, `200_000`, `50_000`, `0`, `1`, `50`, `50`, `19_999`, `1_999`, `10_000_000_099` with zero IEEE-754 float drift (`19.99` → `1999`, `0.29` → `29`, `1.005` rejected). |
| **Invalid & Out-of-Range Rejection** | `""`, `"   "`, `"-1"`, `"-0.01"`, `"0"` (`allowZero: false`), `"0.00"` (`allowZero: false`), `"199.999"` (3 decimals), `"12.3.4"`, `"1e5"`, `"abc"`, `"₹15000"` (unless stripped explicitly—rejected by strict parser), `"999999999999.99"` (> cap), `"99999999999999999"` (overflow) | Throws / returns validation error; never coerces, rounds, or overflows. |
| **Paise-to-INR Formatting** | `0`, `1`, `50`, `19_999`, `50_000`, `150_000`, `200_000`, `1_300_000`, `1_450_000`, `1_500_000`, `10_000_000` (₹1 Lakh), `1_000_000_000` (₹1 Crore), `-50_000`, `-1`, `-0` | Indian grouping + `₹`: `₹0.00`, `₹0.01`, `₹0.50`, `₹199.99`, `₹500.00`, `₹1,500.00`, `₹2,000.00`, `₹13,000.00`, `₹14,500.00`, `₹15,000.00`, `₹1,00,000.00`, `₹1,00,00,000.00`, `-₹500.00`, `-₹0.01`, `₹0.00` (never `-₹0.00`). Rejects non-integer `12.5`, `NaN`, `Infinity`. |
| **Paise-to-Input String** | `0`, `1`, `19_999`, `1_500_000` | `"0.00"`, `"0.01"`, `"199.99"`, `"15000.00"` using integer division only. |
| **Canonical ₹15,000 Example** | Contract `1_500_000`, Payments `[200_000]`, Expenses `[50_000]` | `totalReceivedPaise = 200_000` (`₹2,000.00`), `outstandingAmountPaise = 1_300_000` (`₹13,000.00`), `projectExpensesPaise = 50_000` (`₹500.00`), `availableProjectCashPaise = 150_000` (`₹1,500.00`), `projectProfitPaise = 1_450_000` (`₹14,500.00`). |
| **Multiple Payments & Fractional Paise** | Contract `1_500_000`, Payments `[200_001, 300_099, 19_999]`, Expenses `[50_001, 19_999]` | `totalReceived = 520_099`, `outstanding = 979_901`, `expenses = 70_000`, `availableCash = 450_099`, `profit = 1_430_000`. |
| **Overpayment Edge Case** | Contract `1_000_000`, Payments `[600_000, 600_000]`, Expenses `[100_000]` | `totalReceived = 1_200_000`, `outstanding = 0` (`max(0, ...)` floor), `overpaid = 200_000`, `availableCash = 1_100_000`, `profit = 900_000`. |
| **Negative Cash & Negative Profit Edge Cases** | Case A: Contract `1_500_000`, Payments `[0]` (`[]`), Expenses `[250_000]` → `availableCash = -250_000`, `profit = 1_250_000`. Case B: Contract `500_000`, Payments `[500_000]`, Expenses `[650_000]` → `availableCash = -150_000`, `profit = -150_000`. | Both signed values computed accurately and distinctly without clamping to `0`. |

### 1.2 `tests/validators-phase4.test.ts` — Zod Input Validation
- `createProjectPaymentSchema`: accepts valid `ADVANCE`, `MILESTONE`, `PARTIAL`, `FINAL`, `OTHER`; validates `paymentDate` via `isValidCalendarDate` (rejects `2026-02-31`); rejects `0` or negative `amountInr`; enforces max lengths on `referenceNumber`, `description`, `notes`.
- `createProjectExpenseSchema`: requires non-empty `category` (`2–80` chars) and `description` (`2–500` chars); rejects `0` or negative `amountInr`; rejects invalid `expenseDate`; validates `vendorName` and `paymentMethod`.
- `voidProjectPaymentSchema` & `voidProjectExpenseSchema`: requires valid 26-char `projectPublicId` + 26-char entry `publicId`; **rejects empty, whitespace-only, or `< 5`-char `voidReason`**; enforces max 500 chars.
- `updateProjectContractSchema`: allows `"0"` and positive INR strings; rejects negative or `> 2` decimal places.
- Optional Cloudinary receipt fields: rejects partial pairs (`receiptUrl` without `receiptPublicId` or vice versa) and rejects non-Cloudinary / wrong-folder URLs.

### 1.3 `tests/migrations-phase4.test.ts` — TiDB DDL Safety
- Confirms `0000_spooky_bullseye.sql`, `0001_phase2_clients_projects.sql`, and `0002_phase3_credential_vault.sql` remain byte-for-byte untouched.
- Confirms `0003_phase4_project_finance.sql` exists and is registered in `meta/_journal.json`.
- Scans all `.sql` files to assert zero `DEFAULT (now())`, `CREATE TRIGGER`, `CREATE PROCEDURE`, `FULLTEXT`, `DROP TABLE/COLUMN/INDEX`, or `TRUNCATE`.
- Confirms `0003_phase4_project_finance.sql` defines:
  - `ALTER TABLE \`projects\` ADD \`contract_amount_paise\` bigint NOT NULL DEFAULT 0;`
  - `CREATE TABLE \`project_payments\`` and `CREATE TABLE \`project_expenses\`` with signed `amount_paise bigint NOT NULL`, `ON DELETE restrict` on `project_id`, `ON DELETE set null` on user FKs, and all planned composite indexes.

### 1.4 `tests/phase4-authorization-audit.test.ts` — RBAC, IDOR & Audit Contracts
- Verifies all **six accounts** (`1 SUPER_ADMIN` + `5 MEMBER`) pass `assertMemberAccess()`.
- Verifies unauthenticated (`null`) and deactivated (`isActive: false`) accounts fail with `AuthError(401, "UNAUTHORIZED")`.
- Verifies `SUPER_ADMIN`-only controls remain blocked for `MEMBER` (`403 FORBIDDEN`).
- Verifies `AUDIT_ACTIONS` contains `PROJECT_CONTRACT_UPDATED`, `PAYMENT_CREATED`, `PAYMENT_VOIDED`, `EXPENSE_CREATED`, `EXPENSE_VOIDED`.
- Verifies `buildSafeFinanceAuditMetadata()` preserves `voidReason`, `amountPaise`, `paymentCode`/`expenseCode`, `projectCode`, while `scrubAuditMetadata()` still redacts any secret-like keys.

---

## 2. Live TiDB Integration Test Specifications (`tests/phase4-tidb-integration.test.ts`)

Gated by `RUN_TIDB_INTEGRATION_TESTS === "true"`. Creates isolated test client(s) and project(s), runs against real TiDB Cloud, and cleans up every inserted row in `afterAll`.

1. **All Six Users Equal Operational Access (Unassigned Member Included):**
   - Query all 6 active bootstrapped users (`1 SUPER_ADMIN` + `5 MEMBER`).
   - Create a project assigned to **only 1** user (or 0 users).
   - Verify **every one of the 6 users** (including unassigned `MEMBER`s) can read project finance, update contract amount, record a payment, record an expense, and void an entry.
2. **Canonical ₹15,000 End-to-End Acceptance Scenario:**
   - Set contract amount to `"15000"` (`1_500_000` paise).
   - Record Advance payment `"2000"` (`200_000` paise) via `createProjectPaymentService`.
   - Record Project expense `"500"` (`50_000` paise) via `createProjectExpenseService`.
   - Query `getProjectFinanceWorkspace(projectPublicId)` and assert exact server-calculated totals:
     - `contractAmountPaise === 1_500_000`
     - `totalReceivedPaise === 200_000`
     - `outstandingAmountPaise === 1_300_000`
     - `projectExpensesPaise === 50_000`
     - `availableProjectCashPaise === 150_000`
     - `projectProfitPaise === 1_450_000`
3. **Multiple Payments, Multiple Expenses & Fractional Paise Precision:**
   - Add milestone (`"3500.50"`), partial (`"1499.50"`), and fractional (`"199.99"`, `"0.01"`) payments; verify previous payment rows are preserved untouched (append-only) and totals match exact paise sums.
   - Add multiple expenses across distinct categories (`"Domain"`, `"Hosting"`, `"Plugin / License"`) including `"199.99"` and `"0.01"`; verify exact sums.
4. **Transactional Voiding, Mandatory Reason & Immediate Recalculation:**
   - Reject voiding a payment or expense with blank / `< 5`-char reason; verify row stays active and zero void audit log is written.
   - Void one payment with valid reason (`"Duplicate UPI entry recorded in error"`):
     - Original row remains in `project_payments` with `voided_at IS NOT NULL`, `voided_by_user_id = actor.id`, `void_reason` saved.
     - `Total Received`, `Outstanding Amount`, and `Available Project Cash` recalculate immediately.
     - `PAYMENT_VOIDED` audit row exists in `audit_logs` with `project_public_id` and `voidReason`.
   - Void one expense with valid reason:
     - Original row preserved with void metadata.
     - `Project Expenses`, `Available Project Cash`, and `Project Profit` recalculate immediately.
     - `EXPENSE_VOIDED` audit row exists.
5. **Duplicate / Concurrent Voiding Prevention:**
   - Attempt to void the already-voided payment again → rejected with clear conflict error, original `voided_at` / `voided_by_user_id` / `void_reason` unchanged, zero second `PAYMENT_VOIDED` audit log.
   - Fire **5 simultaneous `Promise.all` void calls** against a single active payment → **exactly 1 succeeds**, **4 fail cleanly**, and **exactly 1** `PAYMENT_VOIDED` audit log is written.
6. **Concurrent Ledger Writes:**
   - Fire **4 simultaneous payment creations** and **4 simultaneous expense creations** on the same project via `Promise.all`.
   - Verify all 8 succeed, all `payment_code` (`PAY-*`) and `expense_code` (`PEX-*`) values are unique, and post-operation SQL totals equal the exact sum of all 4 payments and all 4 expenses.
7. **IDOR Prevention (Cross-Project Isolation):**
   - Create Project A and Project B; record Payment P1 on Project A and Expense E1 on Project A.
   - Attempt `voidProjectPaymentService` passing `{ projectPublicId: projectB.publicId, paymentPublicId: P1.publicId, voidReason: "IDOR attempt" }` → **rejected** (`ok: false`, payment P1 remains active on Project A, zero void audit log).
   - Repeat for `voidProjectExpenseService` across Project B / E1 → **rejected**.
8. **Archived Project Read-Only Enforcement:**
   - Mark project `COMPLETED` and archive it.
   - Verify `getProjectFinanceWorkspace()` still returns full KPIs and ledger histories.
   - Verify `updateProjectContractAmountService`, `createProjectPaymentService`, `createProjectExpenseService`, `voidProjectPaymentService`, and `voidProjectExpenseService` all fail with read-only error.
   - Restore project and confirm writes work again.
9. **Audit Log Integrity:**
   - Query `audit_logs` by `project_public_id` and confirm presence of `PROJECT_CONTRACT_UPDATED`, `PAYMENT_CREATED`, `PAYMENT_VOIDED`, `EXPENSE_CREATED`, `EXPENSE_VOIDED`, each with accurate `actor_user_id`, `actor_username`, `actor_role`, `entity_type`, `entity_id`, and clean `metadata_json`.

---

## 3. Regression & Quality Verification Matrix

| Gate | Scope | Pass Criterion |
| :--- | :--- | :--- |
| **Phase 1–3 Unit & Security Regression** | `tests/auth.test.ts`, `authorization.test.ts`, `bootstrap.test.ts`, `foundation.test.ts`, `migrations-phase2.test.ts`, `validators-phase2.test.ts`, `phase2-authorization-audit.test.ts`, `migrations-phase3.test.ts`, `crypto-vault.test.ts`, `validators-phase3.test.ts`, `phase3-security-routes.test.ts` | 100% pass with zero skipped unit tests. |
| **Phase 2–4 Live TiDB Integration** | `RUN_TIDB_INTEGRATION_TESTS=true pnpm test` | 100% pass across Phase 2, Phase 3, and Phase 4 suites; post-run DB audit confirms zero test rows left behind. |
| **TypeScript & Lint** | `pnpm typecheck` & `pnpm lint` | 0 TypeScript errors, 0 ESLint errors/warnings. |
| **Production Build & Bundle Scan** | `pnpm build` + static scan of `.next/static/**/*.js` | Build succeeds; 0 Drizzle/schema/crypto/secret tokens in client JS chunks. |
| **Responsive UI Verification** | Browser inspection at `375px` (mobile), `768px` (tablet), `1440px` (desktop) | Zero horizontal overflow on `/projects/[publicId]/finance` and `/finance/projects`; KPI cards, mobile ledger cards, desktop tables, and all 4 modals usable with keyboard and touch (`min-h-10` targets); zero console errors. |
| **Security & Caching Verification** | Unauthenticated GET `/projects/[id]/finance` and `/finance/projects` | Redirects to `/login`; Server Actions reject unauthenticated callers with `Authentication required.`. |

---

## 4. Phase 4 Definition of Done (Acceptance Checklist)

- [ ] `src/lib/money.ts` enforces integer paise math with zero floating-point arithmetic and passes all fractional, negative, overflow, and Indian grouping tests.
- [ ] Canonical ₹15,000 / ₹2,000 / ₹500 acceptance scenario passes in unit tests, live TiDB integration tests, and live UI walkthrough.
- [ ] `0003_phase4_project_finance.sql` applies cleanly and idempotently to TiDB without modifying `0000`–`0002`.
- [ ] Payments and expenses are strictly append-only; permanent deletion is impossible; voiding requires a reason, preserves history, logs to `audit_logs`, prevents duplicate voiding, and recalculates KPIs immediately.
- [ ] All 6 users (`1 SUPER_ADMIN` + `5 MEMBER`) have equal operational finance access regardless of `project_assignments`.
- [ ] Cross-project IDOR void attempts and browser-supplied total tampering are blocked server-side.
- [ ] Project Finance tab integrates cleanly into `ProjectWorkspaceHeader` and works seamlessly at `375px`, `768px`, and `1440px`.
- [ ] All Phase 1, 2, 3, and 4 automated tests pass cleanly.
