# FEDONIX HRMS — Stage 7 Manual Browser QA Report

**Date:** 2026-12-23  
**Final Classification:** **READY FOR OWNER ACCEPTANCE**

---

## 1. Browser & Environment Used

- **Browser:** Google Chrome (driven via Chrome DevTools MCP)
- **Application Server:** Local production-compiled Next.js 16.5.3 (`pnpm.cmd start`) at `http://localhost:3000`
- **Database:** `fedonix_hrms_dev` on TiDB Cloud (`fedonix_hrms` untouched at `30` tables)

---

## 2. Workflows Tested & PASS / FAIL Results

| Workflow | Steps Verified | Initial Run | Post-Fix Re-Test |
| :--- | :--- | :---: | :---: |
| **Authentication & Users** | `SUPER_ADMIN` login, Dashboard access, create `qa.member`, reset password, disable/re-enable, `MEMBER` sidebar hiding & `/users` access restriction, logout/login | **PASS** *(hydration warning #418)* | **PASS** *(0 console errors)* |
| **Projects & Custom Fields** | Create project (`₹1,00,000.00`), search & status filter, edit overview, add/edit/delete custom fields | **PASS** | **PASS** |
| **Project Finance** | Add payment (`₹60,000.00`), normal expense (`₹20,000.00`), commission (`₹5,000.00`), verify all 7 summary cards, edit expense, delete temp expense with confirmation | **PASS** | **PASS** |
| **Credentials** | Create credential (`Username` + sensitive `DummyToken`), default masking (`••••••••••••`), reveal/hide, individual copy & Copy All | **PASS** | **PASS** |
| **Handover Note** | Generate Handover Note modal, selective credential/field inclusion, sensitive field excluded by default, security warning + explicit confirmation, editable preview, `wa.me` URL encoding | **PASS** | **PASS** |
| **Company Finance** | `/company-finance` load, Salary expense (`₹15,000.00`), Office rent (`₹5,000.00`), custom category (`QA Food`), Transaction History (`5` unique entries), Monthly Summaries (`2026-12`), month filter (`2026-12` vs `All Time`) | **FAIL** *(HTTP 500 `ONLY_FULL_GROUP_BY`)* | **PASS** *(0 console errors)* |
| **Dashboard** | Totals match Company Finance (`₹60,000.00` receipts, `₹25,000.00` proj exp, `₹20,000.00` comp exp, `₹15,000.00` net cash movement), Recent Projects & Recent Transactions | **PASS** | **PASS** |

---

## 3. Issues Found & Fixed During QA

1. **`/company-finance` HTTP 500 (`ER_WRONG_FIELD_WITH_GROUP` / `ONLY_FULL_GROUP_BY`):**
   - **Cause:** Drizzle monthly summary queries in [src/server/queries/simplified-company-finance.ts](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/src/server/queries/simplified-company-finance.ts) emitted unqualified `DATE_FORMAT(payment_date, '%Y-%m')` in `SELECT` vs table-qualified in `GROUP BY`.
   - **Fix:** Aliased `DATE_FORMAT(..., '%Y-%m') AS month_key` and grouped by `sql.raw("month_key")`. Rebuilt and verified HTTP 200 with 0 errors in Chrome.
2. **`/users` React Hydration Mismatch (#418):**
   - **Cause:** `new Date(u.lastLoginAt).toLocaleDateString()` in [src/components/users/UsersManagementClient.tsx](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/src/components/users/UsersManagementClient.tsx) differed between SSR and browser locale.
   - **Fix:** Formatted deterministically via `u.lastLoginAt.slice(0, 10)` (`YYYY-MM-DD`). Verified 0 console errors in Chrome.

---

## 4. Responsive Viewport Checks (`375px` / `768px` / `1440px`)

- **`1440x900` (Desktop):** Persistent sidebar, multi-column KPI cards, Project Workspace tabs, Handover modal, Company Finance, and Users pages rendered cleanly without horizontal overflow.
- **`768x1024` (Tablet):** Sidebar collapsed to top-bar hamburger menu; KPI grids and tabs reflowed cleanly.
- **`375x812` (Mobile):** Mobile drawer opened cleanly over content; Dashboard, Project Workspace tabs, Handover modal, Company Finance, and Users stacked cleanly within 375px.
- **Visual Evidence (no passwords exposed):** Browser recordings (`recording.mp4`, `recording_2.mp4`) and viewport screenshots captured in the browser QA artifact folder (`c1173e28-0070-4500-82fc-c9e7fceb4185`).

---

## 5. Runtime & Console Errors

- **Resolved during QA:** `/company-finance` 500 error and `/users` React hydration #418 are both fixed and verified clean (`0` errors on `/`, `/users`, `/projects`, `/projects/[publicId]`, `/company-finance`).
- **Remaining minor console item:** `GET /favicon.ico` returned `404` on `/login` (cosmetic; no impact on functionality).

---

## 6. Actual Performance Observations

- Server startup (`pnpm.cmd start`): `592ms`–`625ms`.
- Page transitions and server actions (user CRUD, project CRUD, custom fields, payments/expenses, credential encrypt/reveal, Company Finance filtering) felt responsive (~200–600ms per action) with immediate toast feedback and zero full-page skeleton flashes on tab switches.

---

## 7. Test-Data Cleanup & Final Automated Verification

- **Cleanup Verified on `fedonix_hrms_dev`:**
  - Deleted `QA Demo Project` (cascading to test custom fields, payments, expenses, and credentials), `QA Salary`, `QA Rent`, `QA Food`, and `qa.member`.
  - Confirmed `projects = 0`, `company_expenses = 0`, `credentials = 0`, `company_expense_categories = 7`, and **6 original seeded user identities** (`admin`, `unaiskuruniyan`, `mrithulm`, `bijulalp`, `muhammedjaseemkc`, `vyshnavmt`) intact.
  - Confirmed production `fedonix_hrms` untouched (`30` tables).
- **Post-Fix Automated Checks:**
  - `pnpm.cmd typecheck`: **PASS** (exit 0)
  - `pnpm.cmd lint`: **PASS** (exit 0)
  - `pnpm.cmd test` (`RUN_STAGE2..6_DEV_DB_TESTS=1`): **PASS** (`37` files / `173` tests passed; `10` legacy TiDB integration files / `17` tests skipped).

---

## 8. Remaining Risks & Limitations

- `admin` in `fedonix_hrms_dev` has the local QA password set for dev testing; production `fedonix_hrms` and `fedonix_hrms_v2` are untouched.
- `/favicon.ico` returns 404 until an icon file is placed in `src/app/favicon.ico` or `public/`.
- Production cutover (`fedonix_hrms_v2`, Vercel env vars, deployment) remains **HOLD** pending your explicit approval.
