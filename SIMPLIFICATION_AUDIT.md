# FEDONIX HRMS — Simplification Audit (Stage 0)

**Status:** Stage 0 Inspection & Planning Only (No code, schema, or data modified)  
**Project Root:** `D:\Ekodrx 2.0\FEDONIX\fedonixHRMS`

---

## 1. Executive Summary

The current FEDONIX HRMS codebase (`fedonix-business-solutions` v0.1.0) has grown through Phases 1–7 into an enterprise-style multi-module system comprising **29 database tables**, **7 Drizzle migrations**, **44+ App Router pages/layouts/API routes**, **16 navigation items**, and **20+ large `"use client"` components** (several exceeding 1,000 lines).

For an internal team of **6 users** (1 `SUPER_ADMIN` + 5 `MEMBER`), this architecture introduces unnecessary operational friction, redundant data models, and severe latency over TiDB Cloud.

---

## 2. Module-by-Module Audit (Retain / Simplify / Remove)

| Module / Area | Current Implementation | Decision | Rationale & Target State |
| :--- | :--- | :--- | :--- |
| **Authentication & Sessions** | `users`, `sessions`, Argon2id (`@node-rs/argon2`), opaque HMAC-SHA256 tokens in `HttpOnly` cookies, `src/proxy.ts` | **Retain & Optimize** | Keep 6-account username+password auth, Argon2id, and DB-backed sessions. Wrap `getCurrentUser()` in React `cache()` and avoid redundant DB checks per request. |
| **User Management** | `/settings` (`AdminSettingsPanels.tsx`), `src/server/actions/admin.ts` | **Simplify** | Move to dedicated `/users` (`Users` nav item) for `SUPER_ADMIN`: create user, set initial password, reset password, enable/disable user. Preserve all 6 existing accounts. |
| **Clients** | `clients` table, `/clients`, `/clients/[publicId]`, `ClientsDirectoryClient.tsx` | **Remove** | Remove separate Clients module. Projects are created directly without a `client_id` foreign key. |
| **Projects** | `projects`, `project_assignments`, `code_sequences`, `ProjectDetailClient.tsx` (1,076 lines) | **Simplify** | Direct project creation: name, status, start date, optional completion date, description, optional website URL, and dynamic `project_custom_fields` (Add/Edit/Delete name/value pairs). Remove `project_assignments` and `code_sequences` complexity. |
| **Credential Vault** | `credentials`, `credential_fields` (per-credential DEK wrapped by KEK, `keyring.ts`, `envelope.ts`, `rotate-kek.ts`, `CredentialFormModal.tsx` 1,092 lines) | **Simplify** | Belongs directly to projects. Credential has name, optional login URL, and dynamic name/value fields (no fixed categories/scopes). Replace KEK/DEK envelope hierarchy with direct server-side AES-256-GCM using an env-managed master key (`CREDENTIAL_ENCRYPTION_KEY`) after migration/backup review. One-click copy, show/hide toggle. |
| **Project Finance** | `projects.contract_amount_paise`, `project_payments`, `project_expenses`, `project_payment_refunds` | **Simplify** | Keep inside Project workspace. Track contract amount, payments, and expenses (including `Commission` category with optional recipient & payment date). Integer paise arithmetic (`BigInt`) retained. Remove `project_payment_refunds` and multi-account routing. |
| **Company Finance** | `financial_accounts`, `company_ledger_entries`, `company_expenses`, `company_other_incomes`, `account_transfers`, `CashRegisterClient.tsx` (1,449 lines) | **Simplify** | Mandatory separate nav item (`/company-finance`). Consolidates project payments + project expenses (via SQL aggregation, zero duplicate ledger rows) + `company_expenses` (with custom categories & optional custom fields). Remove `financial_accounts`, `company_ledger_entries`, `company_other_incomes`, `account_transfers`, and cash-register opening-balance sync. |
| **Employees & Salaries** | `employees`, `employee_salary_revisions`, `salary_periods`, `salary_payments`, `SalariesWorkspaceClient.tsx` (1,381 lines) | **Remove / Fold into Company Finance** | Remove complex HR/payroll tables. Salary payments become simple `company_expenses` entries under category `Salary` with employee name and salary month. |
| **Receipt Attachments** | `financial_attachments`, Cloudinary signed uploads, `/api/attachments/*`, `ReceiptAttachmentsModal.tsx` (838 lines) | **Simplify / Optional** | Retain Cloudinary only where genuinely needed (e.g., optional receipt URL/upload on expenses if desired, or remove `financial_attachments` table complexity). |
| **Portfolio & Sharing** | `portfolio_projects`, `portfolio_images`, `portfolio_shares`, `portfolio_share_items`, `/work`, `/s/[token]` | **Remove** | Public portfolio and WhatsApp portfolio share generator are outside internal HRMS scope. |
| **Handovers** | `project_handovers`, `handover_items`, `/handovers`, `HandoverWorkspaceClient.tsx` (1,122 lines), `/projects/[publicId]/handover/print` | **Simplify** | Remove `project_handovers` and `handover_items` tables. Replace with an in-project `Generate Handover Note` action: selects project details + credential fields (sensitive values excluded by default, explicit confirmation + WhatsApp risk warning required), editable preview, Copy, and `wa.me` link. Do not persist recipient phone numbers. |
| **Audit Logs** | `audit_logs`, `src/server/audit/index.ts`, `/audit` | **Simplify** | Keep `audit_logs` for security/auth/credential/finance accountability, but make writes lightweight/non-blocking where safe and remove dedicated `/audit` nav item (or keep accessible from Users/Settings if needed). |
| **System Settings** | `system_settings` | **Retain (Minimal)** | Keep minimal `system_settings` table for bootstrap/app metadata if needed. |

---

## 3. Database Table Audit (Current 29 Tables -> Proposed 12 Tables)

### Tables to Remove (17 tables)
1. `clients`
2. `project_assignments`
3. `code_sequences`
4. `financial_accounts`
5. `project_payment_refunds`
6. `company_ledger_entries`
7. `company_other_incomes`
8. `account_transfers`
9. `employees`
10. `employee_salary_revisions`
11. `salary_periods`
12. `salary_payments`
13. `financial_attachments`
14. `portfolio_projects`
15. `portfolio_images`
16. `portfolio_shares`
17. `portfolio_share_items`
18. `project_handovers`
19. `handover_items`

*(Note: 19 tables removed; 10 existing tables retained/simplified + 2 new lightweight tables `project_custom_fields` and `company_expense_categories` = **12 tables total**.)*

### Tables Retained / Simplified / Added (12 tables)
1. `users` (preserved — 1 `SUPER_ADMIN` + 5 `MEMBER`)
2. `sessions` (preserved)
3. `projects` (simplified — no `client_id`)
4. `project_custom_fields` (new — dynamic key/value fields per project)
5. `credentials` (simplified — belongs directly to `project_id`, no `client_id` or DEK wrapping columns)
6. `credential_fields` (simplified — dynamic name/value pairs, `is_sensitive`, AES-256-GCM encrypted when sensitive)
7. `project_payments` (simplified — no `account_id` or refund links)
8. `project_expenses` (simplified — includes `Commission` category + optional `recipient`)
9. `company_expense_categories` (new — default + user-added categories)
10. `company_expenses` (simplified — supports Salary metadata: `employee_name`, `salary_month`, plus optional custom fields JSON)
11. `audit_logs` (retained — streamlined)
12. `system_settings` (retained — minimal)

---

## 4. Dependency & Risk Findings

1. **Shared Database Risk (Critical):** `.env.local` currently points `DATABASE_URL` directly to `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fedonix_hrms` — the live TiDB Cloud database. Local development and production must be separated before any schema reset or rebuild.
2. **Existing User Accounts:** All 6 user accounts in `users` (1 `SUPER_ADMIN`, 5 `MEMBER`) must be preserved or cleanly re-seeded with identical usernames/identities and roles.
3. **Credential Encryption Compatibility:** Existing `credentials` / `credential_fields` use envelope encryption (`CREDENTIAL_MASTER_KEY_V1` wrapping per-credential DEKs). Any existing secrets must be backed up or migrated before switching to direct AES-256-GCM encryption.
4. **Integer Paise Precision:** `src/lib/money.ts` already implements `BigInt`-backed integer paise parsing/formatting (`parseInrToPaise`, `formatPaiseToInr`). This pattern must be preserved.
