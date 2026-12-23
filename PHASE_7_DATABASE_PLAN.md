# FEDONIX HRMS — Phase 7 Database Plan (PLANNING ONLY)

**Migration:** `0006_phase7_portfolio_handovers.sql` (single additive migration, Drizzle-generated, idempotent-style like prior phases).
**Result:** +6 tables (24 → **30**), **0 altered / dropped tables or columns**, no data backfill, no changes to Phase 1–6 data.
Nothing here has been applied; the schema file and migrations are untouched.

## 1. Conventions (match existing schema)

* `id BIGINT UNSIGNED AUTO_INCREMENT PK`, `public_id CHAR(26)` ULID with `uq_*_public_id`.
* `created_at/updated_at` TIMESTAMP (`CURRENT_TIMESTAMP`, `ON UPDATE`), `created_by_user_id / updated_by_user_id` → `users.id` `ON DELETE SET NULL`.
* Enums via `mysqlEnum` fed from `src/lib/constants/enums.ts` (new constants only appended).
* TiDB: FKs declared consistent with prior migrations; no triggers, no generated columns, no JSON indexes. JSON columns used only for small display arrays.
* Dates as `date(..., {mode:"string"})`.

## 2. New tables

### 2.1 `portfolio_projects` — approved public content

| Column | Type | Notes |
| :--- | :--- | :--- |
| id, public_id | | |
| project_id | BIGINT UNSIGNED NULL → `projects.id` RESTRICT | optional link; **UNIQUE** (one entry per project) |
| slug | VARCHAR(120) NOT NULL | UNIQUE `uq_portfolio_projects_slug` |
| title | VARCHAR(120) NOT NULL | |
| tagline | VARCHAR(160) NULL | |
| summary | TEXT NOT NULL | public copy |
| industry | VARCHAR(100) NULL | |
| public_client_label | VARCHAR(160) NULL | manual only |
| services | JSON NOT NULL default `[]` | array of ≤12 strings ≤40 chars |
| technologies | JSON NOT NULL default `[]` | same limits |
| project_url | VARCHAR(512) NULL | https only (validated in app) |
| completed_on | DATE NULL | |
| cover_image_id | BIGINT UNSIGNED NULL | → `portfolio_images.id` SET NULL (nullable; set after upload) |
| is_featured | BOOLEAN NOT NULL default false | |
| display_order | INT NOT NULL default 0 | |
| status | ENUM('DRAFT','PUBLISHED','ARCHIVED') NOT NULL default 'DRAFT' | |
| client_approval_confirmed | BOOLEAN NOT NULL default false | publish gate |
| approval_confirmed_by_user_id / approval_confirmed_at | NULL | attestation record |
| published_at, archived_at | TIMESTAMP NULL | |
| audit/timestamps | | |

Indexes: `idx_portfolio_status_featured_order (status, is_featured, display_order)`, `idx_portfolio_completed_on (completed_on)`.
TiDB note: if a circular FK `cover_image_id ↔ portfolio_images.portfolio_project_id` is problematic, declare `cover_image_id` without a DB FK and enforce in service (decision at implementation; documented in migration comment).

**Deliberately absent:** contract amount, payments, internal notes, client id, contact info, credentials. There is *no column* that could carry them.

### 2.2 `portfolio_images`

| Column | Type | Notes |
| :--- | :--- | :--- |
| id, public_id | | |
| portfolio_project_id | BIGINT UNSIGNED NOT NULL → `portfolio_projects.id` RESTRICT | |
| cloudinary_public_id | VARCHAR(255) NOT NULL UNIQUE | server-generated, under `<prefix>/portfolio/` |
| secure_url | VARCHAR(1024) NOT NULL | validated against configured cloud |
| width, height | INT NULL | for aspect/OG |
| file_format | VARCHAR(10), file_size_bytes INT | |
| alt_text | VARCHAR(200) NULL; caption VARCHAR(200) NULL | |
| sort_order | INT NOT NULL default 0 | |
| status | ENUM('ACTIVE','DELETING','DELETE_FAILED','DELETED') default 'ACTIVE' | reuse `ATTACHMENT_STATUSES` |
| delete_attempts INT default 0, last_delete_error VARCHAR(255) NULL | Phase 6 pattern |
| uploaded_by_user_id, created_at, deleted_at | | |

Index: `idx_portfolio_images_project_sort (portfolio_project_id, status, sort_order)`.
*(Separate table rather than reusing `financial_attachments`: that table is transaction-typed, private-by-proxy, and PDF-capable — mixing public images into it would blur the privacy boundary.)*

### 2.3 `portfolio_shares`

| Column | Type | Notes |
| :--- | :--- | :--- |
| id, public_id | | |
| token | CHAR(43) NOT NULL UNIQUE | 32 random bytes base64url (or SHA-256 hash — Decision D6) |
| title | VARCHAR(120) NULL | internal label e.g. "Priya – salon site" |
| message_template | ENUM('SHORT','DETAILED') | |
| expires_at | TIMESTAMP NULL | |
| revoked_at, revoked_by_user_id | NULL | |
| created_by_user_id, created_at | | |

**Not stored:** recipient phone number, client id, message body with personal name. (Message is regenerated client-side; only the curated set is persisted.)
Index: `idx_portfolio_shares_created (created_at)`.

### 2.4 `portfolio_share_items`

`id`, `share_id` → `portfolio_shares.id` CASCADE, `portfolio_project_id` → `portfolio_projects.id` RESTRICT, `sort_order INT`. UNIQUE `(share_id, portfolio_project_id)`.

### 2.5 `project_handovers`

| Column | Type | Notes |
| :--- | :--- | :--- |
| id, public_id | | |
| project_id | → `projects.id` RESTRICT, **UNIQUE** | one per project |
| status | ENUM('NOT_STARTED','IN_PROGRESS','READY_FOR_HANDOVER','COMPLETED') | |
| hosting_provider VARCHAR(120), hosting_notes TEXT | non-secret |
| domain_name VARCHAR(190), domain_registrar VARCHAR(120), domain_expires_on DATE, dns_notes TEXT | |
| training_status ENUM('NOT_REQUIRED','PENDING','SCHEDULED','COMPLETED') default 'PENDING' | |
| training_date DATE, trainer_name VARCHAR(120), training_notes TEXT | |
| handover_notes TEXT | internal |
| completed_at, completed_by_user_id | NULL |
| client_acceptance_note VARCHAR(500), client_accepted_on DATE | NULL |
| reopened_count INT default 0 | |
| audit/timestamps | |

### 2.6 `handover_items`

| Column | Type | Notes |
| :--- | :--- | :--- |
| id, public_id | | |
| handover_id | → `project_handovers.id` CASCADE | |
| item_type | ENUM('CHECKLIST','DELIVERABLE','CREDENTIAL_REFERENCE','PENDING_TASK') | |
| title | VARCHAR(200) NOT NULL | |
| description | VARCHAR(1000) NULL | |
| link_url | VARCHAR(512) NULL | deliverables only |
| credential_id | BIGINT UNSIGNED NULL → `credentials.id` RESTRICT | only for CREDENTIAL_REFERENCE; **reference only** |
| assigned_user_id | → `users.id` SET NULL | tasks |
| due_date | DATE NULL | |
| is_required | BOOLEAN default true | |
| is_done | BOOLEAN default false; done_at; done_by_user_id | |
| delivered_to_client | BOOLEAN default false; delivered_on DATE | deliverables/credential refs |
| sort_order INT | | |
| audit/timestamps | | |

Indexes: `idx_handover_items_handover (handover_id, item_type, sort_order)`, `idx_handover_items_credential (credential_id)`.
App-level constraint: `credential_id IS NOT NULL ⇔ item_type='CREDENTIAL_REFERENCE'` (TiDB CHECK avoided for portability; enforced in Zod + service + test).

## 3. Not needed (minimal-schema decisions)

| Candidate | Decision |
| :--- | :--- |
| Handover history table | Use `audit_logs` (entity_type `HANDOVER`, entityId = handover publicId). |
| Separate tables for hosting/domain/training | Columns on `project_handovers` (1:1). |
| Template table for default checklist | Constant in code; seeded on creation. |
| Tag/service/technology tables | JSON arrays; free-text, no cross-entry analytics required. |
| Share view analytics | Deferred. |
| Changes to `projects`, `clients`, `credentials`, finance tables | **None.** |

## 4. `audit_logs` additions (no schema change — new action strings)

`PORTFOLIO_PROJECT_CREATED/UPDATED/PUBLISHED/UNPUBLISHED/ARCHIVED/RESTORED/REORDERED`, `PORTFOLIO_IMAGE_UPLOADED/DELETED/DELETE_FAILED`, `PORTFOLIO_SHARE_CREATED/REVOKED`, `HANDOVER_CREATED/UPDATED`, `HANDOVER_ITEM_ADDED/UPDATED/TOGGLED/REMOVED`, `HANDOVER_CREDENTIAL_REFERENCED/UNREFERENCED`, `HANDOVER_COMPLETED/REOPENED`.
Metadata allow-lists: ids, titles, status transitions, counts, booleans. Never: secrets, URLs from Cloudinary, phone numbers, recipient names, free-text notes bodies (store length only).

## 5. Migration & rollout safety

* Single additive file; `pnpm db:migrate` journal gets `0006`; **7 applied migrations** expected.
* Take a logical backup first (same as Phase 5–6 operator action).
* Rollback = drop the 6 new tables (no dependency from existing tables) — documented in the migration notes.
* Verification at implementation: row counts of all 24 existing tables before/after identical; `LDG-000001..3` untouched; `db:health` passes.
* No data is pre-created; no auto-publication of any existing project.

## 6. Query/Performance notes (TiDB Cloud free tier)

Public pages: ≤3 indexed queries (entry by slug; images by project; share + items). List page: one query + one image query batched by id set. All cached with `revalidateTag`. No full scans; tables are small (tens–hundreds of rows).
