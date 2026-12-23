# FEDONIX HRMS — Phase 7 Implementation Roadmap (PLANNING ONLY)

Nothing below is started. Each stage ends with `pnpm typecheck`, `pnpm lint`, `pnpm test` green (114 existing tests must keep passing) and an explicit checkpoint report before the next stage.

## Dependency overview

```mermaid
flowchart LR
  S0[0 Prep & docs] --> S1[1 Schema + migration]
  S1 --> S2[2 Portfolio core]
  S1 --> S6[6 Handovers]
  S2 --> S3[3 Portfolio images]
  S3 --> S4[4 Public pages]
  S4 --> S5[5 WhatsApp generator]
  S0 --> S7[7 Brand polish]
  S4 --> S7
  S5 --> S8[8 QA / security / report]
  S6 --> S8
  S7 --> S8
```
Stages 6 and 7a (brand assets/BrandLogo) are independent of the portfolio chain and can run in parallel.

## Stage 0 — Preparation (no schema)
* Read relevant `node_modules/next/dist/docs/` guides (per `AGENTS.md`): route groups, `proxy`, metadata/OG, caching/`revalidateTag`, async `params`.
* Confirm approvals (§ Decisions in final response); obtain official favicon/mark file if available.
* Inspect real dimensions of `public/brand/*.png`.
* **Exit:** decisions recorded in `PROJECT_STATUS.md`.

## Stage 1 — Additive schema & shared foundations
* Add enum constants, Drizzle tables (6), generate `0006_phase7_portfolio_handovers.sql` + snapshot; apply to dev TiDB after backup; `db:health`.
* Add audit action constants + safe-metadata builders.
* Zod validators (`portfolio`, `handovers`), `src/lib/whatsapp.ts` (pure).
* Tests: schema/migration idempotency, row counts of existing 24 tables unchanged, validators, whatsapp builder.
* **Exit:** 30 tables, 7 migrations; Phase 1–6 data verified untouched.

## Stage 2 — Portfolio core (internal)
* Services/queries/actions: create, update, prefill-from-project, publish/unpublish/archive/restore, feature toggle, reorder, slug rules, approval attestation.
* `/portfolio` list/grid + editor + public preview; project-workspace **Portfolio** tab.
* Audit + transactional fail-closed tests; equal-access tests (6 users).
* **Depends on:** 1.

## Stage 3 — Portfolio images
* `/api/portfolio/images/sign|finalize|delete` using the Phase 6 grant/two-phase-delete pattern; generalise dropzone; gallery manager (cover, order, alt text, delete/retry).
* EXIF-strip/derived-URL strategy; limits (5 MB, 12 images).
* Tests: reject wrong folder/cloud/format/size; delete failure → retry.
* **Depends on:** 2.

## Stage 4 — Public pages
* `(public)` route group + layout, `/work/[slug]` (+ `/work` if approved), allow-list update in `proxy.ts`, metadata/OG, CSP/headers, `revalidateTag` hooks on every publish-affecting mutation.
* Public query module with import-scan + DTO snapshot tests; `404` behaviour tests; proxy allow-list tests.
* **Depends on:** 2, 3. **Security gate:** manual leak review before proceeding.

## Stage 5 — WhatsApp Portfolio Generator
* `portfolio_shares` services/actions (create, revoke, expire), `/s/[token]` page, `/portfolio/shares` management.
* Generator UI: multi-select, template, recipient (optional), editable preview, Copy message / Copy link / Open WhatsApp (`wa.me`) / Web Share; mobile-first layout; message-length budget handling.
* Tests: message builder (length, escaping, emoji, truncation), URL encoding, revoked/expired shares, no phone in DB/audit.
* **Depends on:** 4.

## Stage 6 — Handovers (parallel after Stage 1)
* Services/actions: create from project, checklist seeding, items CRUD/toggle, hosting/domain/training, credential references (validation), pending-task gating, completion confirmation, reopen with reason, archived read-only.
* `/handovers` index (status filters) + project **Handover** tab + history timeline from audit logs; optional print-friendly summary (D9).
* Tests: no secret values in any response, cross-project credential link rejected, secret-pattern rejection, completion/reopen transactional audit.
* **Depends on:** 1.

## Stage 7 — Brand polishing
* 7a (early, independent): `BrandLogo` aspect fix with supplied assets; favicon per D3; metadata titles; reconcile light-logo path.
* 7b (after Stage 4): shared `Notice`/toast and `EmptyState` normalisation across modules, typography/spacing pass, dashboard branding & new widgets, mobile navigation refinement (focus trap, safe-area, touch targets, optional bottom bar), public portfolio visual identity.
* Scope guard: presentational only — no changes to finance/auth/vault logic.
* Visual QA at 375 / 768 / 1440 px.

## Stage 8 — Verification & documentation
* Full `typecheck`, `lint`, `test` (incl. live TiDB integration), `build`, static bundle scan (add Phase 7 symbols), unauth probes (401/403/redirects, public 200/404 matrix), responsive QA, Lighthouse-style accessibility check of public pages, WhatsApp link smoke test on a real phone.
* Produce `PHASE_7_COMPLETION_REPORT.md` and `PHASE_7_SECURITY_REPORT.md`; update `PROJECT_STATUS.md` to implementation status **only after** verification.

## Estimated effort (relative)

| Stage | Size |
| :--- | :--- |
| 0 | S | 
| 1 | M |
| 2 | M |
| 3 | M |
| 4 | M |
| 5 | M |
| 6 | L |
| 7 | M |
| 8 | M |

## Risk register

| Risk | Mitigation |
| :--- | :--- |
| Missing official favicon/mark | Decision D3; never fabricate |
| Circular FK (cover image) on TiDB | enforce in service; no DB FK on `cover_image_id` if needed |
| Next 16 API differences | Stage 0 doc read; use build to catch |
| Public-page cache staleness | tag revalidation + render-time status filter |
| Scope creep (analytics, PDF, API) | Explicit non-goals in Architecture §8 |
| `wa.me` URL length | message budget + truncation tests |

## Dependencies on operator
* `PUBLIC_SITE_URL` env var (production).
* Backup before `db:migrate`.
* Official mark/favicon file (if D3 option 1).
* Phase 3 vault key provisioning before real credentials are referenced in handovers.
