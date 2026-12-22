# FEDONIX – Business Solutions: Project Overview

> **Phase:** Phase 0.1 – Final Requirements Alignment & System Architecture  
> **Company:** FEDONIX – BUSINESS SOLUTIONS  
> **Application Scope:** Strictly Internal Business Management Web Platform (**6 provisioned accounts**: `1 SUPER_ADMIN` + `5 MEMBER` accounts; zero public/client access)

---

## 1. Environment Discovery Findings

An inspection of the local workspace prior to architecture authoring confirmed:

| Item | Observed State | Architectural Impact |
| :--- | :--- | :--- |
| **Workspace Path** | `d:\Ekodrx 2.0\FEDONIX\fedonixHRMS` (no app code initialized yet; no `.git` repository yet) | Clean greenfield setup. Note that the local folder is named `fedonixHRMS` while the project is **FEDONIX**; repo initialization in Phase 1 will use this root. |
| **Operating System** | Windows (PowerShell 5.1) | PowerShell ExecutionPolicy is currently `Undefined` (effectively `Restricted`), blocking `.ps1` shims (`npm.ps1`). Use `pnpm.cmd` / `npm.cmd` or configure `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` before Phase 1. |
| **Node.js Runtime** | `v22.15.0` | LTS-grade Node 22 supports modern Next.js App Router, native `node:crypto` AES-256-GCM, and Tailwind CSS v4. |
| **Package Managers** | `pnpm 10.33.0`, `npm 10.9.2` | `pnpm` is available and recommended for fast, strict dependency resolution. |
| **Git** | `2.50.0.windows.2` | Ready for repository initialization and GitHub remote binding in Phase 1. |
| **Brand Logo Assets** | Not yet present in workspace | Original FEDONIX logo files (dark-surface primary, light-surface/PDF variant, icon/favicon) must be placed in `public/brand/` and `src/assets/brand/` before UI/PDF branding implementation. |

---

## 2. Product Purpose & Internal-Only Boundary

**FEDONIX – BUSINESS SOLUTIONS** is a five-member website development and IT services company. Managing client projects, dynamic third-party platform credentials, project-level cash flow, company operating expenses, employee salaries, website portfolio showcases, and client handovers across disconnected spreadsheets and chats introduces financial errors, operational friction, and credential exposure risks.

This platform unifies all operational, financial, security, and delivery workflows inside a **single, straightforward Next.js App Router web application** backed by TiDB Cloud and Cloudinary.

### Strictly Internal Application Boundary
This application is **exclusively for internal FEDONIX team use**. There will be **no**:
- Client logins or client portals.
- Public dashboards or public portfolio pages.
- Public self-registration (`/signup` disabled).
- External employee self-service portals.
- Multi-tenant SaaS complexity.

Only the **6 individually provisioned accounts** (`1 SUPER_ADMIN` + `5 MEMBER` accounts) can sign in and access the application.

### Core Design Principles
1. **Simple, Readable, Single-App Architecture:** One Next.js App Router codebase using Server Components, Server Actions, and Route Handlers—no separate Express/Node backend server, no microservices, no unnecessary permission engines.
2. **Uncompromised Security:** Individual accounts (never a shared login), secure `scrypt` password hashing, optional TOTP 2FA, AES-256-GCM encryption for vaulted credentials, controlled secret reveal, and append-only audit logging.
3. **Financial Precision:** All INR values stored as integer **paise** (`BIGINT`), voidable append-only ledgers, strict separation between Project Profitability, Actual Cash Flow, and Company Operating Expenses, and zero double-counting of salaries.
4. **Near-Zero Cost & Deployment Portability:** Optimized for TiDB Cloud Starter and Cloudinary Free tiers, with a portable Next.js Node.js build that works on Vercel or any commercially permitted Node.js host.

---

## 3. Application Modules

| # | Module | Primary Capabilities |
| :-: | :--- | :--- |
| **1** | **Dashboard & Financial Analytics** | Executive overview of active/completed projects, contracted value, client payments received, outstanding receivables, project expenses & profit, company operating expenses, salary obligations, current cash position, and monthly financial charts with clear visual separation between Project Finance and Company Finance. |
| **2** | **Client Management** | Directory of clients with contact details, company names, WhatsApp numbers, notes, archive support, and linked project/payment history. |
| **3** | **Project Management** | Full project lifecycle (`LEAD` → `PLANNING` → `IN_PROGRESS` → `REVIEW` → `COMPLETED` / `ON_HOLD` / `ARCHIVED`), contract amount, start/delivery dates, linked credentials, finance ledger, and handover tracking. |
| **4** | **Flexible Credential Vault** | Dynamic `Project → Platform/Credential Group → Custom Fields` vault supporting arbitrary fields (emails, usernames, passwords, recovery emails, API keys, secrets, URLs, notes), reordering, AES-256-GCM encryption at rest, masked default display, controlled reveal, secure copy, and audit logging. |
| **5** | **Project Finance** | Agreed contract value, multiple payment records (advance/milestone/final), multiple categorized project expenses, dynamic calculations (received, outstanding, available project cash, project profit), and full voidable ledger history. |
| **6** | **Company Finance** | Operational expenses separate from project expenses (salaries, rent, internet, electricity, software subscriptions, marketing, general purchases, etc.), with monthly, quarterly, and yearly reporting across three distinct views: Project Profitability, Actual Cash Flow, and Company Operating Expenses. |
| **7** | **Employee & Salary Management** | Team roster (5 initial members), designations, monthly salary definitions, regular/partial/advance/bonus payouts, pending salary calculation per month, and atomic single-source-of-truth integration with Company Expenses. |
| **8** | **Website Portfolio Management** | Catalog of completed websites with name, URL, project type (`E-commerce`, `Business Website`, `Other`, or custom), **free-text category**, description, optional tech stack & tags, optional Cloudinary image, visibility status, and combined multi-field search/filtering. |
| **9** | **WhatsApp Portfolio Generator** | Generates cleanly formatted, ready-to-send WhatsApp showcase messages from all portfolio items, manually selected items, or active search/filter results, with one-click clipboard copy (no WhatsApp API dependency). |
| **10** | **Client Project Handover & PDF** | Completion workflow generating (1) a professional WhatsApp handover greeting (excluding raw passwords by default) and (2) an on-demand, branded FEDONIX handover PDF containing authorized project credentials with optional AES-256 PDF password protection. |

---

## 4. Final Two-Role User Structure (6 Initial Accounts)

FEDONIX uses a clean, **two-role model** with **six individual login accounts** (`1 SUPER_ADMIN` + `5 MEMBER` accounts). Every user has their own individual account and password for full audit accountability (never a shared login).

### Role Definitions

| Role | Initial Accounts | Capabilities | Restrictions |
| :--- | :---: | :--- | :--- |
| **`SUPER_ADMIN`** | **1** | **Complete unrestricted access** across all 10 business modules, all credentials, all finances, audit logs, **plus** user creation/deactivation, role management, system settings, and authentication/encryption policy configuration. | Bootstrapped via secure one-time environment-driven setup; cannot deactivate the last active `SUPER_ADMIN`. |
| **`MEMBER`** | **5** *(identical permissions)* | **Full operational access** to all projects, all clients, all project credentials (view, reveal, copy, add/edit/delete), all project finances, all company finances, all employees & salaries, all portfolio records, all WhatsApp generators, all handover & PDF functionality, and **read-only audit history**. | **Cannot:** create or deactivate user accounts, change user roles, modify critical system configuration, or modify authentication/encryption policies. |

### Access Policy Summary
- **Zero project-level restrictions between members:** All 6 accounts can view and manage every project and its associated records. There are no project-assignment gates or complex permission matrices.
- **Simple Server-Side Guards:** Every protected server operation checks only two helpers:
  1. `requireAuth()` — Valid active session (`users.is_active = 1`) → grants access to all 10 business modules and read-only audit history.
  2. `requireSuperAdmin()` — Valid active session with `users.role === 'SUPER_ADMIN'` → grants access to User Management and Critical System/Security Settings.
- **No UI-Only Checks:** Every Server Action, Route Handler, and Server Component enforces `requireAuth()` or `requireSuperAdmin()` on the server.

---

## 5. Detailed Functional Requirements Summary

### 5.1 Project & Client Management
- Create, edit, and archive clients and projects (soft archive; financial history is never hard-deleted).
- Track `contractAmountPaise`, `startDate`, `targetDeliveryDate`, `actualDeliveryDate`, `status`, `websiteUrl`, and rich project description.
- Unified Project Workspace view with tabs: **Overview**, **Credentials**, **Finance**, **Handover**, and **Activity**.

### 5.2 Flexible Credential Vault
- Zero hardcoded service schemas. Structure is strictly `Project → Credential Group (Platform) → Custom Fields`.
- Any of the 6 authenticated users can add, edit, reorder (`sortOrder`), and delete groups and custom fields dynamically.
- Each field defines a `label`, `fieldType` (`TEXT`, `EMAIL`, `USERNAME`, `PASSWORD`, `SECRET`, `API_KEY`, `URL`, `MULTILINE`), and `isSensitive` boolean.
- Sensitive values are encrypted using **AES-256-GCM** before reaching TiDB.
- Standard project and credential list responses return **masked placeholders** (`••••••••`) for sensitive fields.
- Revealing or copying a secret requires an explicit authenticated server request (`POST /api/credentials/fields/:id/reveal`), which decrypts on the server, logs an audit entry with the individual user's ID, and returns the value with `Cache-Control: no-store`.

### 5.3 Project Finance
- Supports multiple payments (`ADVANCE`, `MILESTONE`, `FINAL`, `MAINTENANCE`, `OTHER`) with payment dates, methods (`UPI`, `BANK_TRANSFER`, `CASH`, `CARD`, `CHEQUE`, `OTHER`), and transaction references.
- Supports multiple categorized project expenses (`DOMAIN`, `HOSTING`, `PLUGIN`, `THEME`, `DESIGN`, `SUBCONTRACTOR`, `API`, `OTHER`) with dates, vendor names, descriptions, and optional receipt images.
- Financial entries are **append-only with voiding** (`voidedAt`, `voidReason`) so historical totals and audit trails remain intact.
- **Canonical Project Formulas** (computed dynamically from non-voided records):
  - `Total Payments Received` = Sum of non-voided project payments
  - `Outstanding Amount` = `Contract Amount` − `Total Payments Received`
  - `Total Project Expenses` = Sum of non-voided project expenses
  - `Available Project Cash` = `Total Payments Received` − `Total Project Expenses`
  - `Project Profit` = `Contract Amount` − `Total Project Expenses`
- **Reference Validation Case (INR):**
  - Contract Amount: `₹15,000` (`1,500,000` paise) | Advance Received: `₹2,000` (`200,000` paise) | Project Expenses Paid: `₹500` (`50,000` paise)
  - Expected: Total Received `₹2,000` · Outstanding `₹13,000` · Available Project Cash `₹1,500` · Project Expenses `₹500` · Project Profit `₹14,500`.

### 5.4 Company Finance & Non-Duplicated Reporting
- Tracks operating expenses independent of projects: `SALARY`, `RENT`, `INTERNET`, `ELECTRICITY`, `SOFTWARE`, `MARKETING`, `EQUIPMENT`, `GENERAL`, `TAX_LEGAL`, `OTHER`.
- Supports **Monthly**, **Quarterly**, and **Yearly** reporting periods.
- Maintains **three strictly separate financial views** so contracted revenue, cash receipts, project costs, and company overhead are never conflated or double-counted:
  1. **Project Profitability Report** (Contractual / Accrual view: Contract Value vs. Direct Project Expenses).
  2. **Actual Cash Flow Report** (Cash view: Client Payments Received − Direct Project Expenses − Company Operating Expenses).
  3. **Company Operating Expenses Report** (Overhead breakdown by category and period).

### 5.5 Employee & Salary Management
- Manages employee profiles (5 initial team members), designations, monthly base salaries (in paise), joining dates, and active/exited status.
- Supports full monthly salary payments, partial installments, salary advances, bonuses, and settlements.
- Calculates `Pending Salary` per employee per `YYYY-MM` period: `max(0, Monthly Salary − Non-Bonus Payments for Period)`.
- **Zero Double-Counting Integration:** Recording a salary payment atomically creates a single linked `company_expenses` record (`category = 'SALARY'`, `salary_payment_id` unique FK). Direct manual entry of `SALARY` expenses outside the Salary module is disallowed.

### 5.6 Website Portfolio & WhatsApp Generator
- Stores completed websites with `projectName`, `websiteUrl`, `projectType` (presets `E-commerce`, `Business Website`, `Other`, plus custom types), **free-text `category`** (e.g., `Dresses`, `Clothing`, `Toys`, `Grocery`, `Electronics`, `IT Services` — no fixed category table), `description`, optional `technologies` array, optional `tagsText`, optional Cloudinary preview image, and `visibility` (`INTERNAL`, `CLIENT_SHAREABLE`, `ARCHIVED`).
- Unified search queries across `projectName`, `projectType`, `category`, `description`, `technologies`, and `tagsText`, supporting combined filters (`E-commerce + Dresses`, `Business Website + Dresses`, `All + Dresses`).
- **WhatsApp Portfolio Generator** formats All / Selected / Filtered portfolio items into a clean business message containing Project Name, Website URL, Project Type, and Category, with one-click clipboard copy.

### 5.7 Client Project Handover & PDF Generation
- Prepares structured completion deliverables for any project:
  1. **WhatsApp Handover Greeting:** Branded professional handover text with client name, project name, live URL, and support info. **Never embeds raw passwords by default.**
  2. **Branded Handover PDF:** Generated on-demand server-side with FEDONIX branding, client & project metadata, website URL, selected credential groups/fields, handover date, and notes.
- Supports optional **AES-256 PDF password protection** (`userPassword` provided at export time; communicated out-of-band to the client).
- Generated PDFs are streamed directly to the user and **never stored** in Cloudinary, public folders, or unencrypted object storage. Every export is logged in `audit_logs` and recorded as metadata in `project_handovers`.

---

## 6. Cross-Document Index

All Phase 0.1 specifications are aligned across the following companion documents:
- [ARCHITECTURE.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/ARCHITECTURE.md) — Single Next.js App Router architecture (RSC, Server Actions, Route Handlers), TiDB pooling, Cloudinary direct upload, and PDFKit streaming.
- [DATABASE_PLAN.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/DATABASE_PLAN.md) — Simplified 16-table TiDB-compatible schema, indexes, financial ledger rules, and dynamic credential storage model.
- [SECURITY_PLAN.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/SECURITY_PLAN.md) — Better Auth 6-account setup, two-role guards, AES-256-GCM encryption, key rotation, audit logging, and handover PDF security.
- [DESIGN_SYSTEM.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/DESIGN_SYSTEM.md) — FEDONIX visual identity, Tailwind v4 tokens, component library, responsive dashboard layout, and logo usage.
- [FREE_TIER_OPTIMIZATION.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/FREE_TIER_OPTIMIZATION.md) — TiDB Cloud Starter, Cloudinary Free, Vercel Hobby commercial caveat, commercially permitted deployment alternatives, and resource optimization rules.
- [IMPLEMENTATION_ROADMAP.md](file:///d:/Ekodrx%202.0/FEDONIX/fedonixHRMS/IMPLEMENTATION_ROADMAP.md) — Streamlined 8-phase delivery roadmap, dependencies, testing requirements, risks, and acceptance criteria.
