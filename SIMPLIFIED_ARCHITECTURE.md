# FEDONIX HRMS — Simplified Architecture (Stage 0)

**Status:** Stage 0 Planning Only  
**Target Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Drizzle ORM, `mysql2`, TiDB Cloud, Cloudinary (optional/minimal), Vercel.

---

## 1. Navigation & Information Architecture

Replace the 16-item navigation (`src/lib/navigation.ts`) with **5 primary navigation items**:

1. **Dashboard** (`/`) — Quick summary of active projects, total receipts, pending amounts, company cash movement, and recent activity.
2. **Projects** (`/projects`) — Project list + direct project creation. Inside `/projects/[id]`:
   - Overview & Custom Fields (Add / Edit / Delete dynamic name/value fields)
   - Project Finance (Contract amount, payments, expenses, commissions, profit, available cash)
   - Project Credentials (Add, view, copy, edit, delete credentials & dynamic fields)
   - `Generate Handover Note` action (modal/drawer with preview, edit, copy, WhatsApp `wa.me` share)
3. **Credentials** (`/credentials`) — Cross-project credential search & quick-access view, linking to each project's credentials.
4. **Company Finance** (`/company-finance`) — Consolidated company view:
   - Total income received from all projects (aggregated from `project_payments`)
   - Total project expenses (aggregated from `project_expenses`)
   - Total company expenses (from `company_expenses`: Salary, Office rent, Electricity, Internet, Travel, Equipment, Other + custom categories)
   - Monthly summaries & overall summaries
   - Unified transaction history (read-only projection of project payments, project expenses, and company expenses — **zero duplicate DB records**)
5. **Users** (`/users`) — `SUPER_ADMIN` only: create user, set initial password, reset password, enable/disable user.

---

## 2. Core Domain Design

### 2.1 Projects (No Separate Clients Module)
- Projects are created directly with:
  - `name` (required)
  - `status` (e.g., `ACTIVE`, `ON_HOLD`, `COMPLETED`, `ARCHIVED`)
  - `start_date`
  - `completion_date` (optional)
  - `description` (optional)
  - `website_url` (optional)
- **Custom Fields (`project_custom_fields`)**:
  - Users can click **Add Field**, enter `field_name` and `field_value`, and edit or delete any field inline without full-page reloads.

### 2.2 Credentials (Simple Dynamic Fields & Server-Side AES-256-GCM)
- Every credential belongs directly to a `project_id`.
- Fields on `credentials`: `name` (e.g., GitHub, Hostinger, Gmail), `login_url` (optional).
- Dynamic fields on `credential_fields`: `field_name`, `field_value` (or `encrypted_value` + `iv` + `auth_tag`), `is_sensitive` (boolean).
- **Encryption Simplification:**
  - Replace the multi-tier KEK/DEK envelope (`encrypted_dek`, `dek_iv`, `dek_auth_tag`, `kek_key_version`, `dek_version`, `rotate-kek.ts`) with **direct server-side AES-256-GCM** using a 32-byte key from `CREDENTIAL_ENCRYPTION_KEY` (with optional `CREDENTIAL_ENCRYPTION_KEY_PREVIOUS` for zero-downtime key rotation).
  - Non-sensitive fields (e.g., username, email, port) can be stored plaintext or encrypted; sensitive fields (password, API key, token, secret) are **always** encrypted with a fresh 96-bit random IV and authenticated with AAD (`projectId:credentialId:fieldId`).
  - **UX:** One-click copy for individual fields or formatted credential summary; show/hide toggle for sensitive values; inline add/edit/delete of fields.
  - **Backup & Recovery:** Store `CREDENTIAL_ENCRYPTION_KEY` in an offline password manager/escrow (1Password/Bitwarden + printed/encrypted backup). Never commit to Git or store in TiDB.

### 2.3 Project Finance & Company Finance Connection
- **All money stored as `BIGINT` integer paise** (`₹1.00 = 100 paise`), computed via `BigInt` helpers in `src/lib/money.ts`. Zero floating-point arithmetic.
- **Project Metrics (computed on read from `projects`, `project_payments`, `project_expenses`):**
  - `pending_paise = contract_amount_paise - total_received_paise`
  - `project_profit_paise = contract_amount_paise - total_project_expenses_paise`
  - `project_available_cash_paise = total_received_paise - total_project_expenses_paise`
  - Commissions are ordinary `project_expenses` rows with `category = 'Commission'`, optional `recipient`, and `expense_date`.
- **Company Finance Metrics (single source of truth, zero duplicate ledger entries):**
  - `total_project_receipts_paise = SUM(project_payments.amount_paise)`
  - `total_project_expenses_paise = SUM(project_expenses.amount_paise)`
  - `total_company_expenses_paise = SUM(company_expenses.amount_paise)`
  - Breakdown by category (`Salary`, `Office rent`, `Electricity`, `Internet`, `Travel`, `Equipment`, `Other`, plus user-created categories).
  - `company_net_cash_movement_paise = total_project_receipts_paise - total_project_expenses_paise - total_company_expenses_paise`.
  - Keep `contract_amount_paise` (contract value), `total_project_receipts_paise` (actual receipts), `pending_paise`, `project_expenses`, `company_expenses`, `project_profit`, and `company_net_cash_movement` strictly distinct.

### 2.4 Handover Note Generator
- No database tables (`project_handovers`, `handover_items` removed).
- Inside `/projects/[id]`, `Generate Handover Note` opens a modal/drawer:
  1. Loads project details + credential names, login URLs, and non-sensitive fields by default.
  2. Sensitive fields (passwords, API keys) are **unchecked/excluded by default** and display a clear warning about sharing secrets over WhatsApp.
  3. Including any sensitive value requires an explicit confirmation checkbox/toggle and on-demand server decryption.
  4. Renders an editable plain-text preview.
  5. Actions: **Copy Message** (clipboard) and **Open WhatsApp** (`https://wa.me/?text=<encodeURIComponent(message)>`).
  6. Recipient phone numbers are never persisted.

### 2.5 Authentication & Permissions
- Preserve all 6 accounts: 1 `SUPER_ADMIN` + 5 `MEMBER`.
- All active users have equal operational access to Projects, Credentials, Project Finance, and Company Finance.
- Only `SUPER_ADMIN` can access `/users` to create users, set/reset passwords, or disable/enable accounts.
- Auth checks cached per-request using React `cache()` so `layout.tsx`, `page.tsx`, and server queries execute at most **1 session query per HTTP request**.
