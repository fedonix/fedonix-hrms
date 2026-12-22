# FEDONIX – Business Solutions: System Architecture

> **Phase 1 Implementation Update:** Following Phase 1 requirements and library compatibility verification, authentication was implemented as **Username & Password only** (no email login requirement, no OTP, no 2FA, no public signup) using **`@node-rs/argon2` (Argon2id)** and server-validated HMAC-SHA256-hashed sessions stored in TiDB (`sessions` table) on native `BIGINT UNSIGNED AUTO_INCREMENT` primary keys with ULID `public_id`s. Better Auth was evaluated and bypassed because its core schema requires a unique `email` column even with the `username` plugin, introduces unused `accounts`/`verifications` tables, and has friction with `BIGINT UNSIGNED AUTO_INCREMENT` + separate ULID public IDs on MySQL/TiDB (including historical CVE-2026-134313 on serial IDs prior to 1.7.16). Next.js 16 uses `src/proxy.ts` (`proxy` export) instead of deprecated `middleware.ts`.

> **Scope:** Simplified, single-application **Next.js App Router** architecture combining React Server Components, Server Actions, and Route Handlers—backed by **TiDB Cloud** (Drizzle ORM + `mysql2`) and **Cloudinary** direct signed uploads.  
> **Non-Goal:** There is **no** separate Express server, separate Node.js backend repo, microservice, Redis cluster, or independently deployed API service.

---

## 1. High-Level System Topology (Single Next.js Application)

```mermaid
flowchart TB
    subgraph Client["Browser / Mobile Client (6 Provisioned Internal Users)"]
        UI["Next.js App Router UI\n(Server Components + Interactive Client Islands)"]
        DirectUp["Direct Multipart Image Uploader\n(Browser -> Cloudinary)"]
    end

    subgraph NextApp["Single Next.js App Router Application (Node.js 22 Runtime)"]
        Proxy["Next.js Middleware / Proxy\n(Auth Cookie Gate + Security Headers)"]
        RSC["Server Components\n(Direct Read Queries via Server Modules)"]
        SA["Server Actions\n(Validated CRUD Mutations + Revalidation)"]
        RH["Route Handlers (/api/**)\n(Better Auth, Secret Reveal, PDF Stream, Upload Sign)"]
        Domain["Server Domain Modules (src/server/)\n(Finance, Vault Crypto, PDFKit, Audit, Cloudinary Sign)"]
    end

    subgraph External["Managed External Services"]
        TiDB[("TiDB Cloud Starter\n(MySQL 8.0 Compatible, TLS 1.2+)")]
        Cloudinary["Cloudinary\n(Portfolio & Receipt Images Only)"]
    end

    UI -->|"HTTPS + HttpOnly Session Cookie"| Proxy
    Proxy --> RSC
    Proxy --> SA
    Proxy --> RH
    RSC --> Domain
    SA --> Domain
    RH --> Domain
    Domain -->|"Drizzle ORM + mysql2 Pool (Server-Only)"| TiDB
    RH -->|"1. Short-Lived HMAC Signature"| UI
    DirectUp -->|"2. Direct Image Binary Upload\n(Never touches Next.js server)"| Cloudinary
    UI -->|"3. Persist secure_url & public_id"| SA
```

> **Strict Server-Side Boundary:** The browser never connects directly to TiDB. Database credentials (`DATABASE_URL`), encryption keys (`CREDENTIAL_ENCRYPTION_KEY_V*`), auth secrets (`BETTER_AUTH_SECRET`), and Cloudinary secrets (`CLOUDINARY_API_SECRET`) exist **only** inside server-side Next.js code.

---

## 2. Technology Stack & Architectural Decisions

| Layer | Selected Technology | Rationale & Simplification Value |
| :--- | :--- | :--- |
| **Full-Stack Framework** | **Next.js (App Router, latest stable 15/16)** | Single repository, single deployment, Server Components for fast reads, Server Actions for form mutations, Route Handlers for auth/binary/sensitive endpoints. Portable via `output: 'standalone'`. |
| **Runtime** | **Node.js 22 (Next.js Server Runtime)** | Native `mysql2` TCP/TLS pooling, built-in `node:crypto` AES-256-GCM, and in-memory `pdfkit` PDF streaming without deploying a separate backend. |
| **Language** | **TypeScript (strict mode)** | `strict: true`, `noUncheckedIndexedAccess: true` to prevent null/financial bugs at compile time. |
| **Styling & UI** | **Tailwind CSS v4 + Centralized UI Kit** | CSS-first `@theme` tokens in `globals.css`, lightweight accessible primitives (Radix UI for Dialog/Popover/Select) wrapped in `src/components/ui/`. |
| **Charts** | **Recharts** | Clean, responsive financial charts for dark mode; zero paid licensing. |
| **Validation** | **Zod** | Shared validation schemas for Server Actions, Route Handlers, and client forms (`react-hook-form` + `@hookform/resolvers`). |
| **Database & ORM** | **TiDB Cloud Starter + Drizzle ORM + `mysql2`** | Type-safe SQL-first ORM, tiny bundle size, full `db.transaction()` ACID support, MySQL 8.0 wire compatibility over TLS. |
| **Authentication** | **Better Auth (`better-auth` + `@better-auth/drizzle-adapter`)** | Native email+password (`scrypt`), revocable DB sessions, invite-only `admin` user management (public signup disabled), optional TOTP `twoFactor`, and native Drizzle MySQL adapter. |
| **Encryption** | **Node.js `node:crypto` (AES-256-GCM)** | Built-in, zero external crypto dependencies, authenticated encryption with per-write random IV, auth tag, and AAD binding. |
| **Image Storage** | **Cloudinary (Signed Direct Browser Upload)** | Zero image binary traffic through Next.js/Vercel; automatic WebP/AVIF delivery. |
| **PDF Generation** | **PDFKit (`pdfkit`)** | Pure Node.js in-memory buffer streaming, native AES-256 PDF password protection (`userPassword`/`ownerPassword`), tiny bundle vs Puppeteer. |
| **Package Manager** | **pnpm** (`10.33.0` verified locally) | Fast deterministic installs and clean lockfile. |

### Server Actions vs. Route Handlers Split (Keeping Code Clean & Idiomatic)

| Mechanism | Used For | Why |
| :--- | :--- | :--- |
| **Server Components (RSC)** | Reading Dashboard metrics, Clients, Projects, Masked Credentials, Project/Company Finance, Salaries, Portfolio, Audit Logs | Zero client fetch waterfall; Drizzle queries execute directly on the server with immediate HTML rendering. |
| **Next.js Server Actions** | Standard CRUD mutations (Clients, Projects, Credential Group/Field metadata & writes, Project Payments/Expenses, Voiding, Company Expenses, Employees, Salary Payments, Portfolio CRUD, User Management by `SUPER_ADMIN`) | Eliminates boilerplate REST endpoints, keeps TypeScript types end-to-end, validates with Zod, runs `requireAuth()` / `requireSuperAdmin()`, and triggers `revalidatePath()` cleanly. |
| **Next.js Route Handlers (`src/app/api/**`)** | 1. `/api/auth/[...all]` (Better Auth)<br>2. `POST /api/credentials/fields/[id]/reveal` (explicit `Cache-Control: no-store` secret decryption)<br>3. `POST /api/projects/[id]/handovers/export` (binary `application/pdf` stream)<br>4. `POST /api/uploads/cloudinary/sign` (direct browser upload HMAC signature) | Binary PDF downloads, Better Auth HTTP handlers, upload signing, and strictly `no-store` secret reveal endpoints map cleanly to explicit HTTP Route Handlers with custom response headers. |

### PDF Engine Evaluation Summary
| Option | Password Protection (AES-256) | Serverless / Portable Node Fit | Verdict |
| :--- | :--- | :--- | :--- |
| **`pdfkit`** | Built-in (`userPassword`, `ownerPassword`, PDF 1.7 AES-256) | Excellent (in-memory stream, tiny footprint; `serverExternalPackages: ['pdfkit']`) | **Recommended** |
| `@react-pdf/renderer` | Not natively supported (requires external binary like `qpdf`) | Medium | Rejected |
| Puppeteer + Chromium | Not native | Poor (100+ MB bundle, high RAM, slow cold starts) | Rejected |

---

## 3. Simplified Repository Structure (Planned for Phase 1)

```text
fedonixHRMS/
├── public/
│   └── brand/                        # Original FEDONIX logos (dark/icon)
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   │   └── login/page.tsx        # Internal login + optional 2FA challenge (no signup)
│   │   ├── (dashboard)/              # Authenticated App Shell (Sidebar + Mobile Drawer)
│   │   │   ├── layout.tsx            # Server-side requireAuth() bootstrap
│   │   │   ├── page.tsx              # Executive Dashboard
│   │   │   ├── clients/
│   │   │   ├── projects/
│   │   │   │   └── [id]/             # Tabbed workspace: Overview, Vault, Finance, Handover
│   │   │   ├── finance/
│   │   │   │   ├── projects/         # Project Profitability & Receivables
│   │   │   │   ├── company/          # Company Operating Expenses
│   │   │   │   └── cashflow/         # Actual Cash Flow & Period Reports
│   │   │   ├── employees/            # Team Roster & Salary Management
│   │   │   ├── portfolio/            # Website Portfolio + WhatsApp Generator
│   │   │   ├── audit/                # Audit History (readable by all 6 users)
│   │   │   └── settings/             # Account 2FA (all users) + Users & System Settings (SUPER_ADMIN only)
│   │   ├── api/
│   │   │   ├── auth/[...all]/route.ts
│   │   │   ├── credentials/fields/[id]/reveal/route.ts
│   │   │   ├── projects/[id]/handovers/export/route.ts
│   │   │   └── uploads/cloudinary/sign/route.ts
│   │   ├── globals.css               # Tailwind v4 @theme tokens
│   │   └── layout.tsx
│   ├── assets/
│   │   └── brand/                    # Bundled print logo & fonts for PDFKit
│   ├── components/
│   │   ├── ui/                       # Centralized design system primitives
│   │   ├── layout/                   # Sidebar, Topbar, MobileDrawer, PageHeader
│   │   ├── charts/                   # Recharts financial charts
│   │   └── features/                 # Domain-specific UI components
│   ├── db/
│   │   ├── index.ts                  # Singleton mysql2 pool + Drizzle instance (TLS)
│   │   ├── schema/                   # 16 Drizzle tables
│   │   ├── migrations/               # Drizzle-kit SQL migrations
│   │   └── seed-super-admin.ts       # One-time env-driven SUPER_ADMIN bootstrap CLI
│   ├── lib/
│   │   ├── auth.ts                   # Better Auth server configuration
│   │   ├── auth-client.ts            # Better Auth React client
│   │   ├── money.ts                  # Integer paise <-> INR parsers & formatters
│   │   ├── validators/               # Shared Zod schemas
│   │   └── whatsapp.ts               # Pure WhatsApp portfolio & handover text builders
│   └── server/
│       ├── auth-guards.ts            # Simple requireAuth() & requireSuperAdmin() guards
│       ├── actions/                  # Next.js Server Actions by domain
│       ├── queries/                  # Server-only read queries (RSC)
│       ├── crypto/                   # AES-256-GCM vault cipher & versioned key ring
│       ├── pdf/                      # PDFKit branded handover generator
│       ├── cloudinary.ts             # Upload signature generator & server-side destroy()
│       ├── audit.ts                  # Append-only secret-scrubbed audit writer
│       └── rate-limit.ts             # Lightweight DB-backed rate limiter (no Redis)
├── drizzle.config.ts
├── next.config.ts
├── tsconfig.json
└── package.json
```

---

## 4. Frontend & State Architecture

- **Server Components First:** All list pages, detail pages, and dashboard views render directly on the server via `src/server/queries/*` and URL search params (`?page=1&type=E-commerce&q=dresses&period=2026-Q4`).
- **Focused Client Islands (`'use client'`):** Used only where interactivity is needed—forms, dynamic credential group/field editor, click-to-reveal secret rows, direct Cloudinary uploader, Recharts charts, and WhatsApp generator preview/copy modal.
- **Zero Heavy Client State Libraries:** No Redux or Zustand. Server Actions return structured `{ ok: true, data }` / `{ ok: false, error, fieldErrors }` responses and refresh server state via `revalidatePath()`.
- **Client Secret Hygiene:** Never write decrypted credentials or tokens to `localStorage`, `sessionStorage`, IndexedDB, or URLs. Revealed secrets exist only in temporary React component state with a 30-second auto-hide timer and immediate clear on unmount.

---

## 5. Server Execution & Database Connectivity

### 5.1 Standardized Server Execution Pipeline
Every Server Action and Route Handler follows one straightforward, consistent pattern:
1. **Authentication & Role Check:** Call `requireAuth()` (all operational actions) or `requireSuperAdmin()` (user & system settings actions).
2. **Rate Limit (Sensitive Endpoints):** Apply DB-backed sliding/fixed-window checks on login, secret reveal, handover PDF export, and Cloudinary signing.
3. **Zod Validation:** Validate all inputs strictly (UUIDs, positive integer paise, `YYYY-MM-DD` dates, `http/https` URLs).
4. **Transactional Execution:** Run multi-table operations inside `db.transaction(...)` (e.g., `salary_payments` + `company_expenses`, credential writes + `audit_logs`, voiding + `audit_logs`).
5. **Safe Output:** Return explicit DTOs—never return raw encrypted blobs, password hashes, or stack traces.

### 5.2 TiDB Cloud Connection Pooling (`src/db/index.ts`)
- Cache a single `mysql2` pool on `globalThis` so warm serverless invocations (Vercel) or persistent Node.js processes (VPS/Docker) reuse connections cleanly.
- Settings: `connectionLimit: 5`, `maxIdle: 2`, `idleTimeout: 30000`, `enableKeepAlive: true`, `connectTimeout: 10000`, `ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true }`.
- This stays comfortably under TiDB Cloud Starter's 400 concurrent connection ceiling for a 6-user internal app.

---

## 6. Core Request & Data Flows

### 6.1 Credential Vault Write & Controlled Reveal Flow

```mermaid
sequenceDiagram
    actor User as Authenticated User (Any of 6 Accounts)
    participant UI as Vault UI (Client Island)
    participant Server as Next.js Server Action / Route Handler
    participant Crypto as AES-256-GCM (node:crypto)
    participant DB as TiDB Cloud

    Note over User,DB: 1. Saving a Sensitive Credential Field
    User->>UI: Add/Edit field (e.g., Password / API Key)
    UI->>Server: Server Action: saveCredentialField(input)
    Server->>Server: requireAuth() + Zod Validation
    Server->>Crypto: Encrypt(plaintext, keyV1, AAD=projectId:groupId:fieldId)
    Crypto-->>Server: { ciphertext, iv, authTag, keyVersion }
    Server->>DB: TX: Write credential_fields + Write audit_logs (CREDENTIAL_CREATED/UPDATED)
    Server-->>UI: Masked DTO (hasValue=true, masked="••••••••")

    Note over User,DB: 2. Viewing Vault (Default Masked)
    UI->>Server: RSC Query: getProjectCredentials(projectId)
    Server->>DB: Select metadata & non-sensitive plain_value only
    Server-->>UI: Rendered masked fields (ciphertext NEVER sent to browser)

    Note over User,DB: 3. Controlled Secret Reveal / Secure Copy
    User->>UI: Click "Reveal" or "Copy"
    UI->>Server: POST /api/credentials/fields/:id/reveal
    Server->>Server: requireAuth() + Rate Limit
    Server->>DB: Fetch encrypted field
    Server->>Crypto: Decrypt(ciphertext, iv, authTag, keyVersion, AAD)
    Crypto-->>Server: Plaintext secret (RAM only)
    Server->>DB: Insert audit_logs (CREDENTIAL_REVEALED, actorUserId)
    Server-->>UI: 200 OK { value } + Cache-Control: no-store
    UI->>UI: Hold in React state, auto-hide after 30s
```

### 6.2 Cloudinary Direct Signed Upload Flow (Zero Server Binary Proxying)

```mermaid
sequenceDiagram
    actor User as Authenticated User
    participant Browser as Client Image Uploader
    participant SignAPI as POST /api/uploads/cloudinary/sign
    participant CDN as Cloudinary Upload API
    participant Action as Next.js Server Action
    participant DB as TiDB Cloud

    User->>Browser: Select image (Portfolio preview or Receipt)
    Browser->>Browser: Validate MIME (jpeg/png/webp) & size (<= 5 MB)
    Browser->>SignAPI: Request signature { purpose: "portfolio" | "receipt" }
    SignAPI->>SignAPI: requireAuth() + Rate Limit + HMAC with CLOUDINARY_API_SECRET
    SignAPI-->>Browser: { cloudName, apiKey, timestamp, folder, signature }
    Browser->>CDN: Direct multipart POST to api.cloudinary.com (Binary never touches Next.js)
    CDN-->>Browser: { secure_url, public_id, width, height, bytes }
    Browser->>Action: Save domain record with { imageUrl: secure_url, imagePublicId: public_id }
    Action->>Action: requireAuth() + verify secure_url matches cloudName & folder prefix
    Action->>DB: Store imageUrl & imagePublicId in TiDB
```

> **Orphan Cleanup:** Replacing or deleting an image invokes server-side `cloudinary.uploader.destroy(public_id)` to prevent free-tier storage bloat.

### 6.3 Salary Payout → Company Expense Atomic Flow (Zero Double-Counting)

```mermaid
sequenceDiagram
    actor User as Authenticated User
    participant Action as Server Action: recordSalaryPayment
    participant DB as TiDB Cloud (ACID TX)

    User->>Action: Submit { employeeId, salaryMonth, amountPaise, paymentKind, paymentDate }
    Action->>Action: requireAuth() + Zod (amountPaise > 0, valid YYYY-MM)
    Action->>DB: BEGIN TRANSACTION
    Action->>DB: INSERT INTO salary_payments (...)
    Action->>DB: INSERT INTO company_expenses (category='SALARY', salary_payment_id=newId, ...)
    Action->>DB: INSERT INTO audit_logs (SALARY_PAYMENT_RECORDED)
    Action->>DB: COMMIT
    Action-->>User: Revalidate salary & finance views
```

### 6.4 Client Project Handover & Branded Encrypted PDF Flow

```mermaid
sequenceDiagram
    actor User as Authenticated User
    participant UI as Handover Wizard
    participant ExportAPI as POST /api/projects/:id/handovers/export
    participant Crypto as AES-256-GCM
    participant PDF as PDFKit (In-Memory Buffer)
    participant DB as TiDB Cloud

    User->>UI: Choose credential groups, handover date, notes, optional PDF password
    UI->>ExportAPI: POST { groupIds, handoverDate, clientRecipientName, additionalNotes, pdfPassword? }
    ExportAPI->>ExportAPI: requireAuth() + Rate Limit + Zod
    ExportAPI->>DB: Load project, client, and ONLY selected credential groups/fields
    ExportAPI->>Crypto: Decrypt selected sensitive fields in memory
    ExportAPI->>PDF: Build FEDONIX Branded PDF Buffer (+ optional AES-256 userPassword/ownerPassword)
    PDF-->>ExportAPI: Buffer (RAM only — NEVER written to Cloudinary or disk)
    ExportAPI->>DB: TX: Upsert project_handovers metadata + Insert audit_logs (HANDOVER_PDF_EXPORTED)
    ExportAPI-->>UI: 200 OK (application/pdf, Cache-Control: no-store, Content-Disposition: attachment)
```

---

## 7. Operational Guardrails

- **Timezone Consistency:** Database timestamps in UTC (`TIMESTAMP`); business calendar dates (`paymentDate`, `expenseDate`, `startDate`, `handoverDate`) stored as `DATE` (`YYYY-MM-DD`) and formatted in `Asia/Kolkata (IST)`.
- **Log Redaction:** Server logger strips `password`, `secret`, `token`, `apiKey`, `encryptedValue`, `plainValue`, `pdfPassword`, and `authorization` before printing.
- **Pagination:** Server-side pagination (`default: 20`, `max: 100`) on all list views.
- **Portability:** Zero lock-in to proprietary platform services; runs identically on Vercel or any standard Node.js 22 / Docker host (`next.config.ts` supports `output: 'standalone'`).
