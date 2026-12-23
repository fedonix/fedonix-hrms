# FEDONIX HRMS — Phase 4: Database & Migration Plan

**Database Engine:** TiDB Cloud Starter (MySQL 8.0-compatible distributed SQL, TLS 1.2+)  
**ORM & Migrator:** Drizzle ORM `0.45.4` (`drizzle-orm/mysql2`) + `drizzle-kit 0.31.11` (`src/db/migrate.ts`)  
**Existing Migrations (Untouched):**
1. `0000_spooky_bullseye.sql` — Phase 1 (`users`, `sessions`, `audit_logs`, `system_settings`)
2. `0001_phase2_clients_projects.sql` — Phase 2 (`clients`, `projects`, `project_assignments`, `code_sequences`, `audit_logs.project_public_id`)
3. `0002_phase3_credential_vault.sql` — Phase 3 (`credentials`, `credential_fields`, `audit_logs.credential_public_id`)

**Proposed Phase 4 Migration:** `0003_phase4_project_finance.sql` (strictly additive, zero destructive statements).

---

## 1. Alignment with Actual Codebase Conventions

All Phase 4 schema changes strictly follow the actual implemented conventions in `src/db/schema/index.ts` (superseding the earlier pre-Phase-1 UUID draft in `DATABASE_PLAN.md`):

| Convention | Actual Implemented Standard | Applied in Phase 4 |
| :--- | :--- | :--- |
| **Internal Primary Key** | `bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey()` | Yes, on `project_payments` and `project_expenses`. |
| **Public Identifier** | `char("public_id", { length: 26 }).notNull()` (ULID) with `uniqueIndex` | Yes (`uq_project_payments_public_id`, `uq_project_expenses_public_id`). |
| **Human-Readable Code** | `varchar(..., { length: 24 }).notNull()` via `code_sequences` (`CL-0001`, `FDX-2026-001`, `CRD-0001`) | Proposed: `payment_code` (`PAY-0001`) and `expense_code` (`PEX-0001`) via `code_sequences` keys `PAYMENT` and `PROJECT_EXPENSE`. |
| **Monetary Columns** | Integer **paise** (`₹1.00 = 100 paise`) | **Signed** `bigint("..._paise", { mode: "number" }).notNull()` (avoids TiDB/MySQL unsigned subtraction error `1690` when computing `received - expenses` or `contract - expenses`). |
| **Calendar Dates** | `date("...", { mode: "string" })` (`YYYY-MM-DD`, evaluated in `Asia/Kolkata`) | Yes: `payment_date` and `expense_date` (`NOT NULL`). |
| **Timestamps (TiDB-Safe)** | `timestamp("...", { mode: "date" }).notNull().default(sql\`CURRENT_TIMESTAMP\`)` — **never** `.defaultNow()` (which emits TiDB-incompatible `DEFAULT (now())`) | Yes, strictly `default(sql\`CURRENT_TIMESTAMP\`)`. |
| **Foreign Keys** | Parent business entities: `ON DELETE RESTRICT`; audit actor refs (`*_by_user_id`): nullable `bigint unsigned` with `ON DELETE SET NULL` | Yes: `project_id` → `projects.id ON DELETE RESTRICT`; `recorded_by_user_id` & `voided_by_user_id` → `users.id ON DELETE SET NULL`. |
| **TiDB Safety** | No triggers, no stored procedures, no `FULLTEXT`, no reliance on SQL `CHECK` constraints, no `DROP`/`TRUNCATE` | Yes. All invariants enforced in Zod + `db.transaction()`. |

---

## 2. Schema Changes Specification

### 2.1 Existing Table Modification: `projects`
Inspection of `src/db/schema/index.ts` confirms `projects` does **not** yet have a contract amount column. Rather than duplicating project contract data in a separate table, Phase 4 adds a single additive column to `projects`:

| Column | SQL Type | Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `contract_amount_paise` | `BIGINT` | `NOT NULL DEFAULT 0` | Agreed project contract value in integer paise (`>= 0`, validated server-side). Existing Phase 2 projects safely backfill to `0` (`₹0.00`). |

- **No duplicate table or field:** `projects.contract_amount_paise` is the single source of truth for `Contract Amount`.
- **No mutable summary columns:** `total_received_paise`, `outstanding_paise`, `total_expenses_paise`, etc. are intentionally **not** stored on `projects`—they are computed dynamically from active ledger rows to eliminate concurrent drift.

---

### 2.2 New Table: `project_payments`
Append-only client payment receipt ledger linked to `projects`. Supports multiple payments per project (advance, milestone, partial, final, other) with transactional voiding.

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | Internal PK |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID exposed in URLs/actions |
| `payment_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential human-readable ID (`PAY-0001`) |
| `project_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> projects(id) ON DELETE RESTRICT` | Parent project |
| `payment_type` | `ENUM('ADVANCE','MILESTONE','PARTIAL','FINAL','OTHER')` | `NOT NULL` | Payment classification |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` and `<= 99_999_999_999_99` (server-enforced) |
| `payment_date` | `DATE` | `NOT NULL` | Pure business calendar date (`YYYY-MM-DD`, IST) |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL` | Settlement method |
| `reference_number` | `VARCHAR(120)` | `NULL` | Optional UTR / UPI Ref / Cheque # / Txn ID |
| `description` | `VARCHAR(500)` | `NULL` | Optional short summary (e.g., *"50% Advance for Design Phase"*) |
| `notes` | `TEXT` | `NULL` | Optional internal payment remarks |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary `secure_url` (validated prefix) |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Optional Cloudinary `public_id` (`fedonix/receipts/...`) |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | User who recorded the payment |
| `voided_at` | `TIMESTAMP` | `NULL` | `NULL` = active; non-`NULL` = voided & excluded from totals |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | User who voided the payment |
| `void_reason` | `VARCHAR(500)` | `NULL` | Mandatory when `voided_at IS NOT NULL` (min 5 chars) |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Immutable creation UTC timestamp |

**Constraints & Indexes (`project_payments`):**
- `PRIMARY KEY (id)`
- `uq_project_payments_public_id UNIQUE (public_id)`
- `uq_project_payments_code UNIQUE (payment_code)`
- `idx_proj_payments_project_void_date (project_id, voided_at, payment_date)` — Fast per-project KPI aggregation (`WHERE project_id = ? AND voided_at IS NULL`) and project payment history ordering.
- `idx_proj_payments_date_void (payment_date, voided_at)` — Fast period/date-range queries for Phase 5 Cash Flow reports and global finance overview.
- `idx_proj_payments_project_created (project_id, created_at)` — Deterministic chronological tie-breaking when multiple payments share the same `payment_date`.

---

### 2.3 New Table: `project_expenses`
Append-only direct project expense ledger linked to `projects`. Strictly separate from Phase 5 `company_expenses` (rent, salaries, utilities, office overhead).

| Column | SQL Type | Constraints / FK | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY AUTO_INCREMENT` | Internal PK |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | ULID exposed in URLs/actions |
| `expense_code` | `VARCHAR(24)` | `NOT NULL UNIQUE` | Sequential human-readable ID (`PEX-0001`) |
| `project_id` | `BIGINT UNSIGNED` | `NOT NULL`, `FK -> projects(id) ON DELETE RESTRICT` | Parent project |
| `category` | `VARCHAR(80)` | `NOT NULL` | Flexible direct cost category with presets (`Domain`, `Hosting`, `Plugin / License`, `Theme / Assets`, `API / Cloud`, `Subcontractor`, `Other`) |
| `amount_paise` | `BIGINT` | `NOT NULL` | Strictly `> 0` and `<= 99_999_999_999_99` (server-enforced) |
| `expense_date` | `DATE` | `NOT NULL` | Pure business calendar date (`YYYY-MM-DD`, IST) |
| `description` | `VARCHAR(500)` | `NOT NULL` | Required description of the direct project cost |
| `vendor_name` | `VARCHAR(160)` | `NULL` | Optional paid-to / vendor / freelancer name |
| `payment_method` | `ENUM('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER')` | `NOT NULL DEFAULT 'UPI'` | How the expense was paid |
| `reference_number` | `VARCHAR(120)` | `NULL` | Optional invoice #, UTR, or receipt ref |
| `notes` | `TEXT` | `NULL` | Optional internal expense notes |
| `receipt_url` | `VARCHAR(512)` | `NULL` | Optional Cloudinary `secure_url` (validated prefix) |
| `receipt_public_id` | `VARCHAR(255)` | `NULL` | Optional Cloudinary `public_id` (`fedonix/receipts/...`) |
| `recorded_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | User who recorded the expense |
| `voided_at` | `TIMESTAMP` | `NULL` | `NULL` = active; non-`NULL` = voided & excluded from totals |
| `voided_by_user_id` | `BIGINT UNSIGNED` | `NULL`, `FK -> users(id) ON DELETE SET NULL` | User who voided the expense |
| `void_reason` | `VARCHAR(500)` | `NULL` | Mandatory when `voided_at IS NOT NULL` (min 5 chars) |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | Immutable creation UTC timestamp |

**Constraints & Indexes (`project_expenses`):**
- `PRIMARY KEY (id)`
- `uq_project_expenses_public_id UNIQUE (public_id)`
- `uq_project_expenses_code UNIQUE (expense_code)`
- `idx_proj_expenses_project_void_date (project_id, voided_at, expense_date)` — Fast per-project KPI aggregation and expense history ordering.
- `idx_proj_expenses_date_void (expense_date, voided_at)` — Fast period/date-range queries for Phase 5 Cash Flow & Profitability reports.
- `idx_proj_expenses_project_category (project_id, category, voided_at)` — Fast category-level project cost breakdowns.
- `idx_proj_expenses_project_created (project_id, created_at)` — Deterministic chronological ordering.

---

### 2.4 Existing Tables Unchanged (Reused Directly)
- **`audit_logs`:** Already has `project_public_id CHAR(26)` + `idx_audit_logs_project_created (project_public_id, created_at)` and `idx_audit_logs_entity (entity_type, entity_id)` from Phases 1–2. Zero schema alteration needed on `audit_logs`!
- **`code_sequences`:** Already supports arbitrary `sequence_key VARCHAR(32)` rows (`PAYMENT`, `PROJECT_EXPENSE`). Zero schema alteration needed.
- **`clients`, `project_assignments`, `users`, `sessions`, `system_settings`, `credentials`, `credential_fields`:** Completely untouched.

---

## 3. Proposed Enum Constants (`src/lib/constants/enums.ts`)

```ts
export const PAYMENT_TYPES = [
  "ADVANCE",
  "MILESTONE",
  "PARTIAL",
  "FINAL",
  "OTHER",
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const PAYMENT_METHODS = [
  "UPI",
  "BANK_TRANSFER",
  "CASH",
  "CARD",
  "CHEQUE",
  "OTHER",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
```

---

## 4. Proposed Drizzle Schema Additions (`src/db/schema/index.ts`)

### 4.1 Additive Column on `projects`
```ts
// Inside projects table definition:
contractAmountPaise: bigint("contract_amount_paise", { mode: "number" })
  .notNull()
  .default(0),
```

### 4.2 `projectPayments` Table Definition
```ts
export const projectPayments = mysqlTable(
  "project_payments",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    paymentCode: varchar("payment_code", { length: 24 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    paymentType: mysqlEnum("payment_type", PAYMENT_TYPES).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    paymentDate: date("payment_date", { mode: "string" }).notNull(),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS).notNull(),
    referenceNumber: varchar("reference_number", { length: 120 }),
    description: varchar("description", { length: 500 }),
    notes: text("notes"),
    receiptUrl: varchar("receipt_url", { length: 512 }),
    receiptPublicId: varchar("receipt_public_id", { length: 255 }),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { mode: "date" }),
    voidedByUserId: bigint("voided_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 500 }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_project_payments_public_id").on(table.publicId),
    uniqueIndex("uq_project_payments_code").on(table.paymentCode),
    index("idx_proj_payments_project_void_date").on(
      table.projectId,
      table.voidedAt,
      table.paymentDate,
    ),
    index("idx_proj_payments_date_void").on(table.paymentDate, table.voidedAt),
    index("idx_proj_payments_project_created").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);
```

### 4.3 `projectExpenses` Table Definition
```ts
export const projectExpenses = mysqlTable(
  "project_expenses",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    publicId: char("public_id", { length: 26 }).notNull(),
    expenseCode: varchar("expense_code", { length: 24 }).notNull(),
    projectId: bigint("project_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    category: varchar("category", { length: 80 }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    vendorName: varchar("vendor_name", { length: 160 }),
    paymentMethod: mysqlEnum("payment_method", PAYMENT_METHODS)
      .notNull()
      .default("UPI"),
    referenceNumber: varchar("reference_number", { length: 120 }),
    notes: text("notes"),
    receiptUrl: varchar("receipt_url", { length: 512 }),
    receiptPublicId: varchar("receipt_public_id", { length: 255 }),
    recordedByUserId: bigint("recorded_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { mode: "date" }),
    voidedByUserId: bigint("voided_by_user_id", {
      mode: "number",
      unsigned: true,
    }).references(() => users.id, { onDelete: "set null" }),
    voidReason: varchar("void_reason", { length: 500 }),
    createdAt: timestamp("created_at", { mode: "date" })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("uq_project_expenses_public_id").on(table.publicId),
    uniqueIndex("uq_project_expenses_code").on(table.expenseCode),
    index("idx_proj_expenses_project_void_date").on(
      table.projectId,
      table.voidedAt,
      table.expenseDate,
    ),
    index("idx_proj_expenses_date_void").on(table.expenseDate, table.voidedAt),
    index("idx_proj_expenses_project_category").on(
      table.projectId,
      table.category,
      table.voidedAt,
    ),
    index("idx_proj_expenses_project_created").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);
```

---

## 5. Proposed TiDB Migration SQL (`src/db/migrations/0003_phase4_project_finance.sql`)

```sql
CREATE TABLE `project_expenses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`expense_code` varchar(24) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`category` varchar(80) NOT NULL,
	`amount_paise` bigint NOT NULL,
	`expense_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`vendor_name` varchar(160),
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL DEFAULT 'UPI',
	`reference_number` varchar(120),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_project_expenses_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_project_expenses_code` UNIQUE(`expense_code`)
);
--> statement-breakpoint
CREATE TABLE `project_payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`payment_code` varchar(24) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`payment_type` enum('ADVANCE','MILESTONE','PARTIAL','FINAL','OTHER') NOT NULL,
	`amount_paise` bigint NOT NULL,
	`payment_date` date NOT NULL,
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`reference_number` varchar(120),
	`description` varchar(500),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_project_payments_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_project_payments_code` UNIQUE(`payment_code`)
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `contract_amount_paise` bigint NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_void_date` ON `project_expenses` (`project_id`,`voided_at`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_date_void` ON `project_expenses` (`expense_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_category` ON `project_expenses` (`project_id`,`category`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_created` ON `project_expenses` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_project_void_date` ON `project_payments` (`project_id`,`voided_at`,`payment_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_date_void` ON `project_payments` (`payment_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_project_created` ON `project_payments` (`project_id`,`created_at`);
```

---

## 6. Query Efficiency & TiDB Free-Tier Optimization

1. **Per-Project Finance Query (`getProjectFinanceByPublicId`):**
   - Executes 3 indexed queries in parallel (`Promise.all`) after resolving `project.id`:
     1. Project header + `contract_amount_paise` + client summary (PK/unique index on `projects.public_id`).
     2. Payments for `project_id` ordered by `payment_date DESC, created_at DESC` using `idx_proj_payments_project_void_date` + actor user map.
     3. Expenses for `project_id` ordered by `expense_date DESC, created_at DESC` using `idx_proj_expenses_project_void_date` + actor user map.
   - Summary totals computed in-memory over active rows (`voidedAt === null`) via `calculateProjectFinanceSummary()` (or SQL `SUM` for paginated lists), ensuring zero float math and exact consistency between displayed rows and KPI cards.
2. **Global Project Finance Directory (`/finance/projects`):**
   - Uses grouped SQL aggregations (`SELECT project_id, COALESCE(SUM(amount_paise), 0) ... WHERE voided_at IS NULL GROUP BY project_id`) scoped to the paginated page of `projectIds` (avoiding full-table joins or N+1 queries) plus one lightweight aggregate query for the top-level portfolio finance totals.
3. **Migration Safety Verification:**
   - Generate via `pnpm db:generate --name phase4_project_finance` (never manually editing Drizzle's `meta/_journal.json` or snapshots by hand unless verifying TiDB compatibility).
   - Automated migration test (`tests/migrations-phase4.test.ts`) verifies `0000`, `0001`, and `0002` remain unmodified and `0003` contains zero `DEFAULT (now())`, `CREATE TRIGGER`, `CREATE PROCEDURE`, `FULLTEXT`, `DROP`, or `TRUNCATE`.
