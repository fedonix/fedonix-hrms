# FEDONIX HRMS — Phase 7 Security & Privacy Plan (PLANNING ONLY)

## 1. Access model (unchanged)

* 1 `SUPER_ADMIN` + 5 `MEMBER`; **all six have equal operational access** to portfolio, share generation, and handovers via `requireMemberAccess()` / `requirePageUser()`.
* Super Admin-only governance (user admin, settings, vault key operations) is unchanged. Phase 7 introduces **no new role, no per-project restriction, no new super-admin-only feature**.
* Project assignment does not restrict portfolio/handover access (consistent with Phases 4–6).

## 2. Public vs internal data boundary

### 2.1 Structural separation (primary control)

1. Public content is stored in dedicated tables (`portfolio_projects`, `portfolio_images`, share tables) that contain **only fields intended for display**. There is no column for finance, notes, contacts, or credentials.
2. Public queries live in one module (`src/server/queries/portfolio-public.ts`) which: imports **no** `clients`, `projects`, `credentials`, finance, or session code; selects an **explicit column list** (never `select()`); and filters `status='PUBLISHED'` and `images.status='ACTIVE'`.
3. A unit test scans that module's imports and the DTO type to prove no private table/column can be referenced (guards against future regressions).
4. Public DTOs are separate TS types (`PublicPortfolioEntry`) — internal row types are never returned.
5. Linking to an internal project is a **one-time prefill**, not a live join; later edits to a project (notes, amounts) can never leak.

### 2.2 Explicit-publication controls

* Entry must be `PUBLISHED` **and** `client_approval_confirmed=true` (who/when recorded) — publishing without attestation is rejected server-side.
* `public_client_label` is manual-only; empty by default. Client names/logos appear publicly only if the operator types them.
* Unpublish/archive takes effect on next request (tag revalidation + render-time status filter); shares never cache stale published state beyond short TTL.
* Gallery images must belong to the entry; free-text `summary`/`tagline`/captions are shown in the editor's **public preview** before publishing, with a reminder checklist ("no client contact details, no prices, no credentials").

### 2.3 Data never exposed publicly

Internal notes, contract/payment/expense/salary/ledger data, client email/phone/WhatsApp/address, project codes (`PRJ-…`) and client codes, user names/usernames, audit data, credentials and vault metadata, handover data, receipts/attachments, Cloudinary private paths, API keys.

## 3. Public route hardening

| Concern | Control |
| :--- | :--- |
| Routing/auth bypass | `proxy.ts` gets a **narrow exact allow-list** (`/work`, `/work/<slug>`, `/s/<token>`) — no broad prefix like `/api/` or `/portfolio`. Internal `/portfolio/*` stays protected. Proxy remains a fast redirect only; dashboard pages still authenticate server-side. |
| Enumeration | Public slugs are human-readable but only PUBLISHED entries resolve (others `404`, identical response). Share tokens are 256-bit random; invalid/revoked/expired → identical `404`. |
| Public write surface | **None.** Public pages are GET-only, no forms, no cookies set, no server actions. |
| Rate limiting | No write/compute endpoints to abuse; public pages are cacheable (ISR/tag). Platform-level limits apply; an app-level limiter is not added (no new infra). Residual: cache-miss DB load on token guessing is mitigated by token entropy and `404` caching. |
| Indexing | `/s/*` → `noindex,nofollow`, `Referrer-Policy: no-referrer`. `/work*` indexable only if D2 approved; dashboard keeps global `noindex`. |
| Headers | Public layout sets `X-Content-Type-Options: nosniff`, frame protection, strict `Content-Security-Policy` limiting `img-src` to `'self' https://res.cloudinary.com` (+data for next/image), `form-action 'none'`. |
| Link safety | Outbound `project_url` rendered with `rel="noopener noreferrer nofollow"`; `https:` scheme only (rejects `javascript:`, `data:`, internal IPs/localhost). |
| XSS | All text rendered by React (escaped); no `dangerouslySetInnerHTML`; no Markdown/HTML input accepted — plain text with line breaks. |
| OG/unfurl | OG tags built from allow-listed fields only; OG image = portfolio cover (public Cloudinary URL). |

## 4. Images & Cloudinary

* Reuse server-side signing; client never supplies final URL/public_id. Upload grant HMAC token binds actor + portfolio entry + purpose (existing Phase 6 pattern); finalize endpoint verifies the asset reference (`isValidCloudinaryAssetReference`, folder `<prefix>/portfolio/`, configured cloud name).
* Types JPG/PNG/WEBP only (no SVG → no script vectors), ≤5 MB, max images per entry capped; per-user upload rate limit reused.
* Strip/ignore EXIF in public delivery (Cloudinary transformation `fl_strip_profile`/ default for derived URLs) — GPS metadata must not be published; noted as an implementation checklist item.
* Public images are intentionally CDN-public (unguessable ULID paths) and live in a separate folder from private receipts; **receipt proxy rules and `financial_attachments` are untouched**.
* Two-phase delete with retry; never auto-delete on archive; deleting an entry is not offered (archive only) so public history is not silently lost.
* Never render a private receipt/URL in portfolio or share pages (receipts are never referenced by any Phase 7 table).

## 5. WhatsApp sharing privacy

* `wa.me` links are generated **client-side**; the server never contacts WhatsApp.
* Recipient phone number: used only to build the `wa.me/<number>` URL in the browser; **not stored** in shares, audit logs, or the message; not sent to the server beyond reading it from the already-authorized client record.
* Message contains only public fields and the public share URL. Internal client name is not auto-inserted; a greeting name is typed manually and not persisted.
* Warn in UI: "Anyone with the link can view the selected projects."
* Revocation and optional expiry; shares list shows creator and creation time; all create/revoke events audited.
* Share URLs use the configured public base URL (new optional env `PUBLIC_SITE_URL`; falls back to request origin) so localhost links are never produced in production.

## 6. Handover security

* **No secrets are stored or displayed.** `handover_items.credential_id` links to a vault credential; the handover UI renders label/type/login URL/status only. No reveal/copy endpoints are added or invoked; revealing still requires the existing audited vault flow.
* Linking validated: credential exists, ACTIVE, belongs to the same project (or its client). Archived credentials cannot be newly linked.
* Hosting/domain/notes fields are plaintext-at-rest in TiDB like other internal data. Mitigations: UI warning, max lengths, server-side secret-pattern rejection (heuristic: `password`, `passwd`, `secret`, `api[_-]?key`, `token` followed by value; PEM headers; high-entropy ≥24-char strings in single-line fields) returning *"Store secrets in the Credential Vault"*. Documented as best-effort.
* Audit metadata for handover logs excludes note bodies and URLs (lengths/booleans/ids only). `scrubAuditMetadata` already strips keys such as secret/password/token — extended list reviewed.
* Completion/reopen are transactional with fail-closed audit logging (same as Phase 6). Reopen requires a reason.
* Archived project → handover read-only (`409 ARCHIVED_READ_ONLY`, mirroring Phase 6).
* No handover content is reachable from any public route or share.

## 7. Audit logging

All mutating operations write `audit_logs` inside the same DB transaction (fail-closed). New actions are listed in the Database Plan §4. Actor, role, IP/user-agent via existing `request-context`. Public page views are **not** logged (no PII/tracking).

## 8. Threat model (summary)

| Threat | Mitigation |
| :--- | :--- |
| Internal data leaks via public page | Separate tables, explicit selects, DTO types, import-scan test, no live join |
| Accidental publication | Draft default, approval attestation gate, public preview, audit trail, one-click unpublish |
| Stale cached content after unpublish | Tag revalidation + render-time status filter + short TTL |
| Share link guessing | 256-bit token, uniform 404, revocation/expiry |
| Malicious image upload | Signed upload, MIME/format/size allow-list, no SVG, server-validated asset reference |
| Secret pasted into handover notes | UI warning + heuristic rejection + audit-without-body; residual risk documented |
| XSS via portfolio text/URLs | React escaping, plain text only, https-only URL validation, CSP |
| Phishing via `project_url` | https-only, `rel` hardening; internal-only author access |
| CSRF on actions | Existing Server Action/Route Handler protections; public side has no mutations |
| Privilege creep | No new roles; all via `requireMemberAccess`; no changes to `assertSuperAdmin` flows |
| Bundle leakage | Extend the Phase 6 static bundle scan to include new server-only symbols (`portfolio_shares`, `handover_items`, token generator) |

## 9. Required security tests (implementation)

1. Public query returns only allow-listed fields; snapshot-tested DTO.
2. Draft/archived entries and revoked/expired shares return `404` on public routes.
3. Publish blocked without approval attestation / cover image.
4. Unauthenticated calls to every new internal action/route → `401`; authenticated MEMBER → success (equal access).
5. Credential reference never returns field values; cross-project credential link rejected.
6. Secret-pattern rejection on handover text.
7. Portfolio image sign/finalize rejects wrong folder, wrong cloud, SVG, oversize.
8. Audit rows created transactionally; rollback on audit failure; no URLs/phones in metadata.
9. Proxy allow-list: `/work/x` and `/s/x` reachable unauthenticated; `/portfolio`, `/handovers`, `/api/portfolio/*` redirect/401.
10. Live check that all Phase 1–6 tests (114) still pass and existing financial/vault tables are unchanged.
11. Static bundle scan: 0 secrets / server symbols.

## 10. Residual risks / operator actions

* Public Cloudinary images are world-readable by URL by design.
* Heuristic secret detection is not exhaustive.
* Capability URLs can be forwarded by recipients (revocation is the control).
* Production needs `PUBLIC_SITE_URL` configured.
* Phase 3 carryover (production `CREDENTIAL_MASTER_KEY_V1` escrow) remains an open operator item before any real secret onboarding that handovers will reference.
