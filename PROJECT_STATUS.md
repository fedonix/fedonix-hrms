# FEDONIX – Business Solutions: Project Status

**Current Phase:** Phase 5 — Company Finance & Salary Management Implemented & Verified  
**Status:** Verified Against Live TiDB Cloud (`fedonix_hrms`) — Phases 1–5 Complete

---

## Phase 5 Verification Summary

| Deliverable | Status | Verified Result |
| :--- | :---: | :--- |
| TiDB Additive Schema & Migration (`0004_phase5_company_finance_salaries.sql`) | **Verified Live** | Applied cleanly to TiDB Cloud (`fedonix_hrms`) with idempotency confirmed; added 10 new tables (`financial_accounts`, `project_payment_refunds`, `company_ledger_entries`, `company_expenses`, `company_other_incomes`, `account_transfers`, `employees`, `employee_salary_revisions`, `salary_periods`, `salary_payments`) and nullable `account_id` on Phase 4 ledgers (**23 tables**, **63 FKs**, **5 migrations**); zero test residue |
| Authoritative Ledger, Accounts, Opening Balances & Transfers | **Verified Live** | Bootstrapped `ACC-0001` (`Primary Bank Account`) & `ACC-0002` (`Company Cash Drawer`), database-enforced `UNIQUE(source_type, source_id, entry_role)` anti-double-counting, immutable opening balances (₹0.00 distinct from unconfigured) + signed adjustments, IST void reversals (Decision 3), historical unknown-account reconciliation, and zero-sum internal transfers |
| Phase 4 Project Finance Integration & Actual Client Refunds | **Verified Live** | 1:1 transactional sync of project payments/expenses into `company_ledger_entries`, optional account selector with `CASH`/non-`CASH` defaults (Decision 6), and separate `project_payment_refunds` (`RFD-0001`) distinguishing Gross Received, Client Refunds, Net Received, Outstanding, Available Project Cash, and preserved Project Profit (Decision 4) |
| Operating Expenses, Other Income, Employees & Salaries | **Verified Live** | Company operating expenses (blocking salary categories), non-project income & vendor refunds, decoupled employee directory (optional 1:1 login link), immutable effective-dated salary revisions (Decision 5: 1st of month / mid-month -> next month, no pro-rata), accrual-only batch monthly payroll (`salary_periods`), partial/advance/bonus payouts, and TiDB `FOR UPDATE` concurrency-safe duplicate-salary lock |
| Phase 5 UI Routes, Redirects & Six-User Access | **Complete** | Implemented `/finance`, `/finance/company-expenses`, `/finance/income`, `/finance/cash-register`, `/finance/salaries`, `/finance/reports`, `/employees`, `/employees/[publicId]`; converted `/finance/company`, `/salaries`, `/reports` placeholders to server redirects; equal operational access across all 6 active accounts (`1 SUPER_ADMIN` + `5 MEMBER`) |
| Automated Checks, Production Build, Bundle Scan & QA | **Verified** | `pnpm typecheck` (0 errors), `pnpm lint` (0 errors, 0 warnings), `pnpm test` (86/86 default; **97/97** with live TiDB integration across Phases 1–5), `pnpm build` (35 routes + Proxy), static bundle scan (42 chunks, **0 schema/secret leaks**), 10/10 unauth redirects & responsive visual checks (`375px` / `768px` / `1440px`) |

---

## Completed Phases Overview

- **Phase 1:** Single Next.js 16 App Router foundation, TiDB Cloud pooled TLS connection, 6-account Argon2id + opaque HMAC session auth, RBAC guards, audit trail, and responsive dark theme.
- **Phase 2:** Client Directory & Project Management (`clients`, `projects`, `project_assignments`, `code_sequences`, lifecycle automation, archival read-only lock, workspace shell).
- **Phase 3:** AES-256-GCM Envelope-Encrypted Credential Vault (`credentials`, `credential_fields`, KEK/DEK rotation CLIs, fail-closed reveal/copy endpoints, 30s ephemeral UI). *(Awaiting operator production `CREDENTIAL_MASTER_KEY_V1` provisioning & recovery drill before live secret onboarding.)*
- **Phase 4:** Project Finance Ledger & Metrics (`projects.contract_amount_paise`, `project_payments`, `project_expenses`, `/projects/[publicId]/finance`, `/finance/projects`).
- **Phase 5:** Company Finance, Authoritative Cash Register, Cash/Bank Accounts, Client Refunds, Decoupled Employees, Effective-Dated Salary Revisions, Monthly Payroll & Separated Financial Reports.

---

## Required Operator Actions

1. **Authenticated Phase 5 UI Walkthrough:** Sign in and verify opening balance setup in `/finance/cash-register`, operating expenses, other income, employee onboarding & salary revisions, monthly payroll generation/payouts, and financial reports across `375px`, `768px`, and `1440px`.
2. **Production Migration Rollout:** Run `pnpm db:migrate` against production TiDB after taking a logical backup when deploying Phase 5.
3. **Carryover Pre-Production Items (from Phases 1 & 3):** Provision production `CREDENTIAL_MASTER_KEY_V1` with offline escrow + recovery drill; supply `src/app/icon.png` and `src/assets/brand/fedonix-logo-light.png` (Phase 7); verify Cloudinary SHA-1/SHA-256 signing & add sign-route rate limiting before activating receipt/portfolio uploads in Phase 6.

---

## Next Phase (Awaiting Explicit Approval)

**Phase 6:** Website Portfolio, Direct Cloudinary Image & Receipt Uploads, and WhatsApp Portfolio Generator.
