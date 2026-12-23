# FEDONIX HRMS — Phase 7 Architecture (PLANNING ONLY)

**Scope:** Website Portfolio · WhatsApp Portfolio Generator · Brand Polishing · Handovers
**Status:** Proposal — awaiting approval. No code, schema, or migration has been changed.

> Note: `AGENTS.md` warns this Next.js (16.5.3) differs from common training data. Implementation Stage 0 must read the relevant guides in `node_modules/next/dist/docs/` (route groups, `proxy.ts`, metadata/OG images, caching, `params` as Promise) before any code is written.

---

## 1. Inspection Findings

### 1.1 Reusable (do not rebuild)

| Area | Existing asset | Phase 7 reuse |
| :--- | :--- | :--- |
| Auth | `src/server/auth/guards.ts` — `requireMemberAccess`, `requirePageUser`, `assertSuperAdmin` | All internal actions/pages use `requireMemberAccess` (6 equal users). No new role. |
| Validation | Zod 4 validators in `src/lib/validators/*` | New `portfolio.ts`, `handovers.ts` validators. |
| Services pattern | `src/server/{actions,services,queries}/*` | Same 3-layer pattern: `portfolio`, `portfolio-shares`, `handovers`. |
| Audit | `writeAuditLog(tx, …)`, `AUDIT_ACTIONS`, `scrubAuditMetadata`, `buildSafe*AuditMetadata`, fail-closed transactional logging (Phase 6) | New action constants + `buildSafePortfolioAuditMetadata` / `buildSafeHandoverAuditMetadata`. |
| IDs | 26-char ULID `public_id` + bigint PK | Same on every new table. |
| Cloudinary | `src/server/cloudinary.ts`: signing, `createCloudinaryUploadSignature(purpose:"portfolio")` (already present, 5 MB, JPG/PNG/WEBP, folder `<prefix>/portfolio`), `isValidCloudinaryAssetReference`, `destroyCloudinaryAsset`, upload-grant HMAC token, rate limiting; `/api/uploads/cloudinary/sign` route already accepts `purpose: "portfolio"` | Portfolio uploads. Add a Phase-6-style *grant + finalize + two-phase delete* path for portfolio images rather than trusting client-supplied URLs. |
| Client upload UI | `ReceiptDropzoneInput`, `src/lib/client/receipt-upload.ts` | Generalise or wrap for image galleries (no new dependency). |
| UI kit | `src/components/ui/*` (Badge, Button, Card, ConfirmDialog, EmptyState, Modal, PageHeader, Pagination, Select, Textarea, ComboboxInput) | All admin screens. |
| Navigation | `src/lib/navigation.ts` already has `portfolio` (`/portfolio`) and `handovers` (`/handovers`) entries; `(dashboard)/portfolio/page.tsx` and `handovers/page.tsx` are `ModulePlaceholder`s | Replace placeholders; no new nav plumbing. |
| Project workspace | `ProjectWorkspaceHeader` tabs (Details, Credentials, Finance) | Add **Portfolio** and **Handover** tabs. |
| Credential Vault | `credentials.project_id` / `client_id`, `login_url`, `account_id`, field-level encryption, reveal/copy audited endpoints | Handover references credentials **by id only**; secrets stay in vault. |
| Brand | `public/brand/fedonix-logo-dark.png`, `fedonix-logo-light.png`; `BrandLogo` (reads `fedonix-logo-dark` + optional `fedonix-mark`), `resolveBrandAssets()`, design tokens in `globals.css` (`#060811` canvas, `#7c3aed` brand) | Brand polishing builds on these. |
| Project data | `projects.website_url`, `project_type`, `description`, `actual_completion_date`, `status=COMPLETED`, `is_archived` | **Seed source only** (one-time prefill into the portfolio form; never read for public display). |

### 1.2 Conflicts / risks found

1. **No public route exists.** `src/proxy.ts` redirects every non-allow-listed path without a session cookie to `/login`, and root `layout.tsx` sets `robots: noindex`. Public portfolio needs an explicit allow-list (`/work`, `/s/`) and a route group with its own layout/metadata. The proxy only checks cookie presence; public pages must never call `getCurrentUser`‑dependent code.
2. **Placeholder copy contradicts the new brief.** The `/handovers` placeholder promises *PDFs containing selected credential groups with raw passwords*. Phase 7 replaces this: handovers hold credential **references**, never secrets, and no PDF/crypto dependency is added.
3. **Stale nav labels.** Portfolio is labeled "Phase 6"; Handovers "Handover Documents". Both need relabeling.
4. **Brand asset gaps.** `public/brand/` contains dark + light logo but **no `fedonix-mark.*` and no `src/app/icon.png`** (favicon). `PROJECT_STATUS.md` still lists these as operator actions, and the old README says the light logo belongs in `src/assets/brand/`. We must not invent a mark (see §4.3).
5. **Cloudinary delivery model differs.** Receipts are private and proxied; portfolio images are *intentionally public* and should be served from Cloudinary CDN (via `next/image` remote pattern or plain `<img>`), in a separate `portfolio/` folder so private receipt rules are untouched. Existing `isValidCloudinaryAssetReference` already scopes by purpose folder.
6. **Existing 5 MB portfolio limit** (`MAX_IMAGE_FILE_SIZE_BYTES`) vs 10 MB receipt limit — keep 5 MB for portfolio images.
7. **No public rate limiting infrastructure** — only per-user upload limits. Public pages are read-only, cacheable, and take no input beyond a slug/token, so no limiter is proposed (see Security doc).
8. **Archived projects are read-only** — portfolio entries and handovers for archived projects must follow the same rule (no edits to handover; portfolio entries may be unpublished/archived).

---

## 2. Module A — Website Portfolio

### 2.1 Core principle: *publication snapshot, not a live view*

Public content lives in its own table `portfolio_projects`. It is **never a join on `projects`/`clients` at render time**. A portfolio entry may optionally link to an internal project (`project_id`, nullable, unique) for convenience and a one-time **"Prefill from project"** action that copies only: name → title, `project_type` → category, `description` → *draft* summary, `website_url` → live URL, `actual_completion_date`. The editor then reviews every field. Because the public renderer selects an explicit allow-listed column set from `portfolio_projects` / `portfolio_images` only, internal notes, finance, client contact data, and vault data are structurally unreachable from public code.

### 2.2 Entry fields (approved-for-public)

| Field | Notes |
| :--- | :--- |
| `title` (≤120) | required |
| `slug` | unique, URL-safe, auto from title, editable while DRAFT; frozen after first publish (changes keep a redirect-safe policy: slug is immutable once published) |
| `tagline` (≤160) | WhatsApp/OG one-liner |
| `summary` (≤2,000) | public description — written for public, never auto-copied unreviewed |
| `industry` | free text w/ combobox suggestions (existing `ComboboxInput`) |
| `public_client_label` | optional, e.g. "A Mumbai retail brand" or the client's name **only if explicitly typed in**; defaults empty. Never auto-filled from `clients`. |
| `services` | JSON string array (e.g. Web Design, SEO) |
| `technologies` | JSON string array |
| `project_url` | public live URL, https only, validated |
| `completed_on` | date |
| `cover_image_id` | → `portfolio_images` |
| gallery | `portfolio_images` (ordered, alt text, caption) |
| `is_featured` | boolean toggle |
| `display_order` | integer; drag/↑↓ reorder; featured sorts first |
| `status` | `DRAFT` → `PUBLISHED` → `ARCHIVED` (ARCHIVED ↔ DRAFT restore) |
| `client_approval_confirmed` | boolean **publish gate**: user attests the client allows public display (stored with who/when) |
| `published_at`, audit actors, timestamps | |

### 2.3 Publish workflow

```
DRAFT --(validate: title, summary, cover image, ≥0 gallery, https URL, approval attested)--> PUBLISHED
PUBLISHED --unpublish--> DRAFT      PUBLISHED --archive--> ARCHIVED      ARCHIVED --restore--> DRAFT
```
* Publishing requires a cover image with `ACTIVE` status and the approval attestation.
* Unpublish/archive immediately removes the entry from public pages and from **active share links** (share items resolve at render time against `status='PUBLISHED'`).
* Editing a PUBLISHED entry applies immediately to the public page (draft-copy/versioning is deliberately out of scope; flagged as Decision D4).
* Every transition is audited.

### 2.4 Internal screens

* `/portfolio` — list/grid with status tabs (Draft / Published / Archived), search, featured filter, reorder.
* `/portfolio/new` & `/portfolio/[publicId]` — editor (modal-or-page; mobile-first stacked form) with image manager and **live "public preview"** that renders the exact public component from the stored allow-listed fields.
* Project workspace tab **Portfolio** — shows linked entry or "Create from this project" (enabled when project is COMPLETED, not required).

### 2.5 Public routes (new route group `src/app/(public)/`)

| Route | Purpose |
| :--- | :--- |
| `/work` | Public gallery of all PUBLISHED entries (featured first, then order). *Optional — see Decision D2.* |
| `/work/[slug]` | Public case page: cover, summary, services, tech, gallery, live link, FEDONIX footer/CTA. |
| `/s/[token]` | Curated share page for a WhatsApp share (Module B). |
| `/s/[token]/opengraph-image` or metadata `openGraph.images` | OG preview using the cover image so WhatsApp shows a rich link card. |

Public layout: dark brand theme, no dashboard shell, `robots` index allowed on `/work*` (if D2 approved) and `noindex` on `/s/*`. Static/ISR-friendly; revalidated by tag on publish/unpublish/edit.

### 2.6 Images

* Signed direct browser uploads (existing flow) into `<prefix>/portfolio/<entryPublicId>/…` with server-generated public_id.
* Table-tracked (`portfolio_images`) with `ACTIVE/DELETING/DELETE_FAILED/DELETED` reuse of the Phase 6 two-phase delete state machine and retry.
* JPG/PNG/WEBP, ≤5 MB, max 12 images per entry (configurable constant). Alt text required for cover.
* The server stores `cloudinary_public_id` and `secure_url`; the DB never accepts a client-supplied URL without matching the configured cloud name + folder (existing validator).

---

## 3. Module B — WhatsApp Portfolio Generator

### 3.1 Evaluation: simple `wa.me` is sufficient

| Option | Verdict |
| :--- | :--- |
| `https://wa.me/<number>?text=<urlencoded>` | **Chosen.** No API, no account, no cost, no dependency; opens WhatsApp app/Web with message prefilled; user presses send. |
| `https://wa.me/?text=…` (no number) | Use when no recipient is chosen — WhatsApp shows contact picker. |
| Web Share API (`navigator.share`) | Optional progressive enhancement on mobile as secondary button. |
| WhatsApp Business Cloud API | **Not required.** Needs Meta business verification, templates, webhooks, paid conversations. Rejected for Phase 7. |

Limits to design around: `wa.me` cannot attach images/files. Rich visuals are delivered through the **public share URL** (WhatsApp unfurls its OG image + title). URL length should stay < ~2,000 chars, so the message body is concise and truncates descriptions.

### 3.2 Flow (`/portfolio/share`, also reachable from `/portfolio` bulk-select and each entry)

1. Pick 1–N PUBLISHED entries (only published are selectable; ordering adjustable; cap 8 per share).
2. Choose language/tone template: *Short intro* / *Detailed*. (Fixed templates, no AI, no dependency.)
3. Optional: choose recipient — free-typed number or **pick a client** (reads `clients.whatsapp_number`/`phone` client-side for the `wa.me/<number>` link only; number is never put in the message, share record, public page, or audit metadata beyond a boolean `hasRecipient`).
4. Optional personal greeting name (typed, not persisted).
5. **Generate**: server creates a `portfolio_shares` row with an unguessable token → public URL `/s/<token>`.
6. Output panel: editable message preview, **Copy message**, **Copy link**, **Open WhatsApp** (`wa.me`), **Share…** (Web Share API where available), QR not included (no dependency).
7. Share management list: view, **revoke**, optional expiry.

### 3.3 Message template (example)

```
Hello {name}! 👋
This is {sender / team} from FEDONIX – Business Solutions.

Here are a few recent projects we've delivered:

1️⃣ *{title}* — {tagline}
   Services: {services}
   🔗 {project_url}

2️⃣ …

See the full showcase 👉 {https://host/s/<token>}

Happy to discuss your project anytime.
```
Rules: only public fields; WhatsApp formatting (`*bold*`); per-entry description truncated (~140 chars); drop optional lines first when over length budget; Unicode emoji is plain text so no dependency.

### 3.4 Share page behaviour

* `/s/<token>`: 256-bit URL-safe random token (not the ULID, not sequential), hashed? — token stored plainly is acceptable because it is a capability URL for public data only; revocation + expiry mitigate. (Decision D6 on hash-at-rest.)
* Renders only items still PUBLISHED, in the stored order; if none remain → neutral "no longer available".
* `noindex, nofollow`, `Referrer-Policy: no-referrer`, cacheable with short TTL, revoked/expired → 404 (no distinguishing message).
* No analytics/tracking in Phase 7 (optional `view_count` deferred — D7).

---

## 4. Module C — Brand Polishing

### 4.1 Inventory (verified)

* `public/brand/fedonix-logo-dark.png` ✅ present
* `public/brand/fedonix-logo-light.png` ✅ present
* `public/brand/fedonix-mark.*` ❌ absent → `BrandLogo` currently uses `darkLogoUrl` as symbol (`h-9 w-9 object-contain`) which will squash a wide wordmark.
* `src/app/icon.png` ❌ absent → no favicon. `proxy.ts` already allow-lists `/icon.png` and `/favicon.ico`.
* `src/assets/brand/fedonix-logo-light.png` ❌ (the code looks here for print; the file is in `public/brand/`).
* Fonts: Plus Jakarta Sans + JetBrains Mono via `next/font/google` (self-hosted at build; keep).

### 4.2 Plan (no logo invention)

| Item | Plan |
| :--- | :--- |
| Official logo | Inspect actual dimensions/aspect of the two PNGs at implementation start. Update `BrandLogo` to render the supplied file as-is with correct aspect (`h-8 w-auto`), used in sidebar, mobile header, login, public portfolio header/footer. Light logo used for public light surfaces/print only if needed. |
| Favicon | Needs an official mark. **Option 1 (preferred):** you supply `fedonix-mark.png` (square, ≥512px) → copied to `src/app/icon.png` + `apple-icon.png`. **Option 2 (needs approval):** mechanically crop/resize an existing region of the supplied logo (no redraw). **Option 3:** leave favicon absent. See D3. |
| Typography/spacing | Document and apply tokens: page title / section / body / caption scale, 4-pt spacing, consistent `PageHeader` usage; remove ad-hoc sizes found in module pages. Fix `lang`, add `Metadata` titles per page. |
| Dashboard branding | Dashboard greeting header, consistent page headers, footer line "FEDONIX – Business Solutions". |
| Empty states / notifications | Audit every list for `EmptyState` usage; one shared copy pattern (title, 1-line explanation, primary action). Standardise success/error feedback (existing inline banners → one shared `Notice`/toast component, no new dependency; ARIA live region). |
| Mobile navigation | Existing drawer (`lg:hidden`) kept; add: focus trap + Esc, close on route change, safe-area padding, 44px touch targets, active-group highlight, optional bottom quick-bar (Dashboard · Projects · Portfolio · Menu) — D5. |
| Portfolio visual identity | Public pages use the same dark tokens (`#060811` / violet `#7c3aed`), logo header, consistent card/aspect ratios (16:10 cover), accessible contrast, subtle motion respecting `prefers-reduced-motion`. |

No existing financial/auth/vault pages are restructured — only shared presentational components and copy.

---

## 5. Module D — Handovers

### 5.1 Concept

One **handover record per project** (`project_handovers`, unique `project_id`), created from the project workspace tab **Handover** (and listed at `/handovers`). It is an *internal checklist + reference record*; it contains **no secrets** and nothing is public.

### 5.2 Contents

| Section | Detail |
| :--- | :--- |
| Status | `NOT_STARTED → IN_PROGRESS → READY_FOR_HANDOVER → COMPLETED` (COMPLETED ↔ reopened with mandatory reason). |
| Checklist | Seeded from a default template (code constant, e.g. "Final QA passed", "Client sign-off received", "Backups taken", "Analytics set up", "SSL verified"); items can be added/edited/toggled; each toggle records who/when. |
| Deliverables | Items of type `DELIVERABLE`: name, description, optional link (URL), delivered yes/no + date. |
| Credential references | Items of type `CREDENTIAL_REFERENCE` linking to an existing `credentials.id` **of the same project/client**. UI shows credential label, type, `login_url`, status and a deep link "Open in Vault" (`/credentials/<publicId>`), plus an "Delivered to client" checkbox. **No field values, no reveal/copy buttons here.** Secret access remains exclusively via the Vault's audited reveal/copy routes. |
| Hosting & domain | Non-secret columns: hosting provider, hosting plan/server notes, domain name, registrar, domain expiry, DNS notes, renewal owner. Validation + guidance text: *"Never type passwords or keys here — use the Credential Vault."* A server-side heuristic (reject obvious `password:`/long random tokens) is a safety net, not a guarantee. |
| Client training | `NOT_REQUIRED / PENDING / SCHEDULED / COMPLETED` + date + trainer + notes. |
| Pending tasks | Items of type `PENDING_TASK` (title, owner user, due date, done). COMPLETED is blocked while required tasks remain open unless an explicit override reason is recorded (audited). |
| Handover notes | Internal text (≤5,000); not public. |
| Completion confirmation | "Confirm handover complete" dialog: summarises open items, requires typed confirmation + optional client acceptance note/date (+ confirmed-by name as free text); stores `completed_at`, `completed_by_user_id`. |
| History | Per-handover timeline rendered from `audit_logs` (`entity_type = HANDOVER`), no separate history table needed. |

### 5.3 Rules

* Equal access for all 6 users. Archived projects: handover becomes read-only (view only); reopening requires un-archiving first.
* Project with `status=COMPLETED` is the *suggested* trigger, not a hard requirement.
* Completion does not change project status, finance, or vault data (decoupled). A UI hint can offer "Mark project COMPLETED" using the existing project service — optional, D8.
* Credential references are validated server-side: credential must exist, be ACTIVE, and belong to the same project (or the project's client).
* The legacy "branded handover PDF with credentials" idea is **dropped**; an optional print-friendly page (`/projects/[id]/handover/print`, CSS print styles only, secrets-free) can serve as a client-facing summary — D9.

---

## 6. UI & Navigation Changes

* Sidebar (Operations): `Portfolio` (drop "Phase 6" badge), `Handovers` (rename from "Handover Documents", drop "Phase 7" badge). Add `/portfolio/shares` as a sub-view tab inside Portfolio, not a new nav item.
* Project workspace tabs: Details · Credentials · Finance · **Portfolio** · **Handover**.
* Dashboard widgets (small, read-only): "Portfolio: N published / N drafts", "Handovers: N in progress", with links. No financial data added.
* Audit page: add filter values for new entity types (`PORTFOLIO_PROJECT`, `PORTFOLIO_SHARE`, `HANDOVER`).
* Public shell: separate lightweight layout/header/footer.

## 7. Directory Plan (additive)

```
src/app/(public)/layout.tsx, work/page.tsx, work/[slug]/page.tsx, s/[token]/page.tsx
src/app/(dashboard)/portfolio/{page,new,[publicId],shares}/…
src/app/(dashboard)/handovers/page.tsx (replace placeholder)
src/app/(dashboard)/projects/[publicId]/{portfolio,handover}/page.tsx
src/app/api/portfolio/images/{sign,route,[publicId]}/route.ts      (grant/finalize/delete, Phase-6 pattern)
src/server/{actions,services,queries}/{portfolio,portfolio-shares,handovers}.ts
src/lib/validators/{portfolio,handovers}.ts
src/lib/whatsapp.ts            (pure: buildMessage, buildWaMeUrl, truncate — fully unit-testable)
src/components/{portfolio,handovers,public,brand}/…
src/db/migrations/0006_phase7_portfolio_handovers.sql  (additive)
```

## 8. Non-goals

WhatsApp Business API; AI text generation; CMS/blog; public contact form or any public write endpoint; analytics/tracking; PDF generation; changes to finance, auth, session, vault crypto, or existing tables/columns; new npm dependencies (target: **zero**).
