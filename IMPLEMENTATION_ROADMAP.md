# FEDONIX – Business Solutions: Implementation Roadmap

> **Delivery Strategy:** Straightforward, security-first vertical slices inside a **single Next.js App Router application**. Every phase concludes with automated tests, security checks, and responsive mobile-first verification before advancing.

---

## 1. Phase Overview & Dependency Graph

```mermaid
flowchart LR
    P0["Phase 0 / 0.1\nDiscovery & Aligned\nArchitecture (Current)"] --> P1["Phase 1\nSingle Next.js App,\nTiDB, 6-Account Auth\n& Design System"]
    P1 --> P2["Phase 2\nClients & Projects\nWorkspace"]
    P2 --> P3["Phase 3\nEncrypted Credential\nVault & Audit History"]
    P2 --> P4["Phase 4\nProject Finance\nLedger & Metrics"]
    P4 --> P5["Phase 5\nCompany Finance,\nEmployees & Salaries"]
    P2 --> P6["Phase 6\nPortfolio, Cloudinary\n& WhatsApp Generator"]
    P3 --> P7["Phase 7\nClient Handover &\nEncrypted PDF Export"]
    P5 --> P8["Phase 8\nExecutive Dashboard,\nSecurity QA & Launch"]
    P6 --> P8
    P7 --> P8
```

---

## 2. Detailed Phase Breakdown

### Phase 1: Single Next.js App Bootstrap, TiDB Setup, 6-Account Auth & Design System
**Dependencies:** Phase 0.1 approval; FEDONIX logo assets; TiDB Cloud Starter dev cluster; local `.env.local` values.
- **Deliverables:**
  - Initialize Git repo and single Next.js App Router + TypeScript strict + Tailwind CSS v4 project (`output: 'standalone'` ready for portable hosting).
  - Configure `src/db/index.ts` (`mysql2` + TLS 1.2+ + `globalThis` singleton pool) and Drizzle schema for `users`, `sessions`, `accounts`, `verifications`, `audit_logs` (plus Better Auth `two_factors` & `rate_limit` tables).
  - Integrate **Better Auth** (Email+Password `scrypt`, public signup disabled, optional TOTP `twoFactor`, DB-backed sessions & rate limiting) and simple server guards (`requireAuth()` and `requireSuperAdmin()`).
  - Implement one-time env-driven `SUPER_ADMIN` bootstrap CLI (`src/db/seed-super-admin.ts` — fails safely if a `SUPER_ADMIN` already exists; zero hardcoded credentials).
  - Build centralized dark-navy/violet UI primitives (`src/components/ui/`) and mobile-first App Shell (Desktop Sidebar + Mobile Drawer + Topbar + original FEDONIX logo).
  - Build `/settings` (`Account & 2FA` for all 6 users; `Users & System Settings` for `SUPER_ADMIN` only to create/deactivate the 5 `MEMBER` accounts).
- **Testing & Acceptance Criteria:**
  - `pnpm tsc --noEmit` and lint pass with zero errors.
  - TiDB TLS connection & foreign key enforcement smoke test passes.
  - Public registration is disabled; deactivated user session is rejected immediately; `MEMBER` receives `403` on user-management & system-settings actions.
  - Responsive layout verified at `375px`, `768px`, and `1440px`.

---

### Phase 2: Client & Project Management Core
**Dependencies:** Phase 1.
- **Deliverables:**
  - Drizzle schemas & migrations for `clients` and `projects` (no `project_members` table; all 6 accounts manage every project seamlessly).
  - Server Queries (RSC) + Server Actions with Zod validation, pagination, archive support, and `requireAuth()`.
  - Client directory & detail views; Project list with status filters (`LEAD` through `ARCHIVED`) and auto-generated `project_code` (`FDX-YYYY-NNN`).
  - Unified Project Workspace with tabs: **Overview**, **Credentials**, **Finance**, **Handover**, and **Activity**.
- **Testing & Acceptance Criteria:**
  - Both `SUPER_ADMIN` and `MEMBER` accounts can create, edit, and archive clients and projects with full audit logging.
  - Archiving preserves all linked records and hides archived rows from default active views.

---

### Phase 3: Flexible Credential Vault & Audit History
**Dependencies:** Phase 2.
- **Deliverables:**
  - Drizzle schemas & migrations for `credential_groups` and `credential_fields`.
  - `src/server/crypto/vault.ts`: AES-256-GCM encryption/decryption (`node:crypto`), 96-bit random IV per write, 128-bit auth tag, AAD binding, and versioned key ring (`CREDENTIAL_ENCRYPTION_KEY_V1`, `CREDENTIAL_ACTIVE_KEY_VERSION`).
  - Server Actions for dynamic group/field CRUD & reordering; Route Handler `POST /api/credentials/fields/[id]/reveal` (`requireAuth()` + rate limit + `Cache-Control: no-store` + `CREDENTIAL_REVEALED` audit entry).
  - Vault UI inside Project Workspace: arbitrary platform creation, dynamic field builder (add/edit/reorder/delete), default masked display (`••••••••`), controlled reveal with 30-second auto-hide timer, and secure one-click copy.
  - Read-only Audit History page (`/audit`) accessible to all 6 authenticated users with filters by user, project, action, and date range.
- **Testing & Acceptance Criteria:**
  - **Unit Tests:** Encrypt/decrypt roundtrip, unique IV per write, tampered ciphertext/authTag/AAD failure, multi-version key rotation decryption.
  - **Security Checks:** Confirm default page HTML & queries contain zero plaintext secrets and zero ciphertext blobs; confirm `audit_logs` records individual `actor_user_id` with scrubbed metadata; confirm no `UPDATE`/`DELETE` endpoint exists for `audit_logs`.

---

### Phase 4: Project Finance Module
**Dependencies:** Phase 2.
- **Deliverables:**
  - `src/lib/money.ts`: string-safe INR-to-paise integer parser, paise-to-INR formatter (`en-IN`), and canonical project calculation helpers.
  - Drizzle schemas & migrations for `project_payments` and `project_expenses`.
  - Server Actions for recording and voiding payments/expenses (voiding requires `voidReason` and logs to `audit_logs` inside `db.transaction()`).
  - Project Finance tab displaying **Contract Amount**, **Total Received**, **Outstanding Amount**, **Project Expenses**, **Available Project Cash**, and **Project Profit**, plus Payment History and Expense History tables.
- **Testing & Acceptance Criteria:**
  - **Automated Tests:** Verify exact reference case (`₹15,000` contract, `₹2,000` advance, `₹500` expense → Received `₹2,000`, Outstanding `₹13,000`, Available Cash `₹1,500`, Expenses `₹500`, Profit `₹14,500`).
  - Voiding recalculates totals immediately while retaining full historical visibility.
  - Zero floating-point drift on fractional paise inputs.

---

### Phase 5: Company Finance, Employees & Salary Management
**Dependencies:** Phase 4.
- **Deliverables:**
  - Drizzle schemas & migrations for `employees`, `salary_payments`, and `company_expenses`.
  - Employee roster management (5 initial members, designation, monthly base salary in paise, active/exited status).
  - Salary payout workflow (`REGULAR`, `PARTIAL`, `ADVANCE`, `BONUS`, `SETTLEMENT`) with per-month (`YYYY-MM`) pending salary and advance balance computation.
  - **Atomic Anti-Double-Counting Sync:** Recording/voiding a `salary_payments` row atomically inserts/voids its 1:1 linked `company_expenses` row (`category = 'SALARY'`, `UNIQUE(salary_payment_id)`). Server blocks manual `SALARY` entries in Company Expenses.
  - Company Expenses ledger and **three separate reporting pages/views** (Monthly / Quarterly / Yearly):
    1. Project Profitability Report
    2. Actual Cash Flow Report
    3. Company Operating Expenses Report
- **Testing & Acceptance Criteria:**
  - **TiDB Transaction Test:** Record a `₹25,000` salary payout → verify exactly 1 linked `company_expenses` row → verify Cash Flow deducts `₹25,000` once → void salary payout → verify linked `company_expenses` row is atomically voided.

---

### Phase 6: Website Portfolio, Cloudinary Direct Upload & WhatsApp Generator
**Dependencies:** Phase 2.
- **Deliverables:**
  - Drizzle schema & migration for `portfolio_items` (free-text `category`, preset + custom `project_type`, `visibility`).
  - Route Handler `POST /api/uploads/cloudinary/sign` + reusable `CloudinaryImageUploader` component (direct browser upload; server-side `destroy(public_id)` cleanup; also wired into optional expense receipts).
  - Portfolio directory with combined search across `projectName`, `projectType`, `category`, `description`, `technologies`, and `tagsText`, supporting combined filters (`E-commerce + Dresses`, `Business Website + Dresses`, `All + Dresses`).
  - **WhatsApp Portfolio Generator** supporting All / Selected / Filtered items with formatted preview and one-click copy.
- **Testing & Acceptance Criteria:**
  - Confirm Network tab sends image binary strictly to `api.cloudinary.com` and never to Next.js `/api/*`.
  - Verify combined filter queries (`E-commerce + Dresses`, `Business Website + Dresses`, `All + Dresses`) return accurate matches.
  - Verify WhatsApp output includes Project Name, Website URL, Project Type, and Category and copies cleanly on desktop and mobile.

---

### Phase 7: Client Project Handover & Branded Encrypted PDF Generation
**Dependencies:** Phase 3.
- **Deliverables:**
  - Drizzle schema & migration for `project_handovers`.
  - `src/server/pdf/handover-pdf.ts`: in-memory **PDFKit** generator with FEDONIX branding, client/project summary, website URL, selected credential groups/fields, handover date, notes, and optional **AES-256 PDF password protection** (`userPassword`, random `ownerPassword`).
  - Route Handler `POST /api/projects/[id]/handovers/export` (`requireAuth()` + rate limit + audit log + `Cache-Control: no-store, private` PDF stream).
  - Handover Wizard UI: select credential groups, set handover date/notes, configure optional PDF password, copy non-secret WhatsApp Handover Greeting, and download PDF directly.
- **Testing & Acceptance Criteria:**
  - Password-protected PDF prompts for password in Chrome, Edge, and Adobe Acrobat and unlocks cleanly.
  - Generated PDF is never uploaded to Cloudinary or written to disk.
  - Default WhatsApp Handover Greeting contains zero raw passwords or API keys.

---

### Phase 8: Executive Dashboard, Hardening, QA & Production Launch
**Dependencies:** Phases 4, 5, 6, 7.
- **Deliverables:**
  - Executive Dashboard (`/`) uniting Operations, Project Finance (Accrual & Cash), Company Finance, Salary Obligations, Current Cash Position, and Monthly Financial Performance charts (Recharts) with strict visual separation.
  - Final security audit: CSP/HSTS headers, rate-limit verification, log redaction check, backup script & restore drill, and `SUPER_ADMIN` vs `MEMBER` guard tests.
  - Mobile-first QA across phone/tablet/desktop viewports.
  - Production deployment to chosen commercially permitted host + TiDB production migration + one-time `SUPER_ADMIN` bootstrap + provisioning of the 5 `MEMBER` accounts.
- **Testing & Acceptance Criteria:**
  - All unit, transactional, and authorization tests pass.
  - Full end-to-end smoke test in production: login with individual account + 2FA, create project, encrypt/reveal credential, record payment/expense/salary, direct Cloudinary upload, and download password-protected handover PDF.

---

## 3. Testing Strategy Summary

| Layer | Tooling | Mandatory Coverage |
| :--- | :--- | :--- |
| **Unit Tests** | Vitest | `money.ts` (paise math & ₹15k reference case), `vault.ts` (AES-256-GCM + AAD + key rotation), `whatsapp.ts` (portfolio & handover templates), Zod schemas. |
| **Integration Tests** | Vitest against TiDB Dev | Transactional salary → company expense 1:1 sync & void cascade; `requireAuth()` vs `requireSuperAdmin()` guards; masked vault reads vs audited single-field reveal. |
| **Manual / Mobile QA** | Browser + Mobile Emulation | Direct Cloudinary upload verification, PDFKit AES-256 password check, mobile drawer/card-table ergonomics at `375px`. |

---

## 4. Technical & Operational Risk Register

| Risk | Severity | Mitigation |
| :--- | :---: | :--- |
| **Vercel Hobby Commercial ToS Conflict** | High | Documented explicitly in [FREE_TIER_OPTIMIZATION.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/FREE_TIER_OPTIMIZATION.md); Next.js `output: 'standalone'` keeps production portable to Oracle Always Free VM (\$0), ~\$5 VPS Docker, or Vercel Pro. |
| **Loss of `CREDENTIAL_ENCRYPTION_KEY_V1`** | Critical | Offline encrypted key escrow by `SUPER_ADMIN` separate from DB backups + versioned key rotation runbook. |
| **TiDB Free Quota Hard Connection Denial** | Medium | Pooled connections (`limit: 5`), indexed SQL aggregations, mandatory pagination, TiDB console usage alerts, zero polling loops. |
| **PDFKit Font / Asset Bundling in Production** | Medium | `serverExternalPackages: ['pdfkit']`, bundled `.ttf` font + print logo in `src/assets/brand/`, early deployment smoke test in Phase 7. |
| **Cloudinary Free Credit Drain** | Low–Med | 5 MB client cap, 2 fixed transformation URLs only (`w_800` & `w_1400`), immediate `destroy(public_id)` cleanup on replace/delete. |
| **Local Windows PowerShell ExecutionPolicy** | Low | Use `pnpm.cmd` or configure `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` during Phase 1 setup. |
