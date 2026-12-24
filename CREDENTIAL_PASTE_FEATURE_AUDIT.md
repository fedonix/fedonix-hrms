# FEDONIX — Credential Paste & Auto-Fill Implementation Audit

**Audit Date:** 2026-12-24  
**Scope:** Deterministic credential paste parser, `CredentialPasteModal` review/edit UI, `ProjectCredentialsSection` integration, `createSimplifiedCredentialAction` / AES-256-GCM save flow, unit test coverage, and migration safety of `0003_normal_kinsey_walden.sql`.  
**Constraint:** Read-only audit; no source code, database, or environment modifications were performed.

---

## 1. Implementation Status

| Component | File | Status |
| :--- | :--- | :--- |
| Deterministic Parser | `src/lib/credentials/credential-paste-parser.ts` | Implemented |
| Batch Save Helper | `src/lib/credentials/credential-paste-batch.ts` | Implemented |
| Paste & Review Modal | `src/components/projects/CredentialPasteModal.tsx` | Implemented |
| Project Credentials UI Integration | `src/components/projects/ProjectCredentialsSection.tsx` | Implemented |
| Unit Tests | `tests/credential-paste-parser.test.ts` | Implemented (14/14 passing) |
| Simplified Schema Migration | `src/db/migrations_simplified/0003_normal_kinsey_walden.sql` | Generated (not applied in this audit) |

---

## 2. Actual Parser Behavior & Supported Input Patterns

`parseCredentialPasteText` in `src/lib/credentials/credential-paste-parser.ts` runs synchronously in memory using native TypeScript string processing and regular expressions:

- **One platform pasted independently:** Supported (`splitIntoRawGroups` produces 1 group; heading becomes `name`, or falls back to URL hostname / `Credential 1` with a warning).
- **Multiple platforms pasted together:** Supported both with blank-line/divider (`---`, `===`, `***`) separation and without blank lines when a standalone heading candidate follows existing fields and precedes credential lines.
- **Platforms separated by one or multiple blank lines:** Supported; consecutive blank lines collapse during block splitting, and a standalone heading-only block followed by a blank line merges with the immediately following field block.
- **Label/value on the same line:** Supported for `Label: value` (splitting on the first `:` only) and ENV-style `KEY=value`.
- **Label/value on separate lines:** Supported for recognized labels (`Email`, `Password`, `Username`, etc.) and `Label:` lines when followed by a non-label value line.
- **Windows and Unix line endings:** Supported (`\r\n` and `\r` normalized to `\n`).
- **Arbitrary platform names:** Supported; headings are detected structurally rather than from a hardcoded allowlist.
- **Unknown custom fields:** Preserved with their original label (`looksLikeLabel` up to 5 words, 1–48 chars before `:`).
- **Values containing colons and special characters:** Supported (`indexOf(":")` splits on the first colon only; standalone `http://` / `https://` URLs are excluded from `:` splitting).
- **Missing or incomplete credential fields:** Supported; missing values emit per-group warnings, groups with only a `loginUrl` retain a `Login URL` field so schema validation can succeed, and unlabelled lines are preserved in `Notes` with a warning rather than discarded.

### Known Parser Limitations & Ambiguous Cases

1. **Blank lines inside a single platform:** A blank line between fields of the same platform (e.g., between `Password:` and `Login URL:`) causes `splitIntoRawGroups` to split into two separate groups, requiring the user to click **Merge Up** in the review UI.
2. **Non-colon/non-equals delimiters:** Tabular or dash-separated pairs (e.g., `Email - user@example.com` or `Email | user@example.com`) are not split and fall into `Notes` with a warning.
3. **Unlabelled multi-line blocks:** Unlabelled values (other than standalone URLs or standalone emails) are grouped into `Notes` with a warning rather than guessed as a password or username.

---

## 3. Review UI Verification

`CredentialPasteModal.tsx` and `ProjectCredentialsSection.tsx` provide:

- **Paste & Auto-Fill trigger:** Button in `ProjectCredentialsSection.tsx` opens `CredentialPasteModal`.
- **Paste controls:** Multiline textarea, paste instructions, **Parse Credentials**, **Clear**, and **Cancel** buttons.
- **Per-platform review cards:** Displays `Review Detected Platforms (N)` with one card per parsed group.
- **Full editability before save:**
  - Edit platform/credential `name` and `loginUrl`.
  - Edit dynamic `fieldName`, `fieldValue`, and `Sensitive` checkbox.
  - **Add Field** and delete individual fields (when > 1 field).
  - **Add Credential** (manual blank card), delete credential card, **Merge Up** (merge into previous card), and **Split** (move a field to a new card).
- **Explicit save / cancel:** Does not auto-save after parsing; **Cancel** / modal close clears state without saving.

---

## 4. Save Integration

- **Per-platform creation:** `saveParsedCredentialGroups` (`src/lib/credentials/credential-paste-batch.ts`) iterates over `groups` and calls `createSimplifiedCredentialAction` (`src/server/actions/simplified-credentials.ts`) once per platform with `projectPublicId`, creating one credential record per platform under the selected project.
- **Server-side validation & encryption:** `createSimplifiedCredentialAction` enforces `requireMemberAccess()`, validates via `createSimplifiedCredentialSchema` (`src/lib/validators/simplified-credentials.ts`), and encrypts fields where `isSensitive === true` using `encryptCredentialSecret` (`src/server/crypto/simplified-aes.ts`, AES-256-GCM with per-field random 12-byte IV and AAD).
- **Partial failure handling:** Failed groups remain in `groups` with per-card error messages in `groupErrors`, while successfully saved groups are immediately passed to `onCredentialsSaved` and removed from the remaining list.
- **Duplicate submission prevention:** `CredentialPasteModal` guards `handleSaveAll` with both `saveInFlightRef` (`useRef<boolean>`) and `isSaving` disabled button state.

---

## 5. Security Audit

- **No external AI or parsing API:** Confirmed. `credential-paste-parser.ts` uses zero external libraries or network calls.
- **No raw credential logging:** Confirmed. No `console.*` calls in `credential-paste-parser.ts`, `credential-paste-batch.ts`, or `CredentialPasteModal.tsx`; `createSimplifiedCredentialAction` logs only safe counts/names via `buildSafeCredentialAuditMetadata`.
- **No browser storage persistence:** Confirmed. No `localStorage`, `sessionStorage`, or `IndexedDB` usage in the paste/review modules.
- **Temporary data cleared on cancel/close:** Confirmed. `resetAndClose` clears `rawText`, `groups`, `hasParsed`, `globalWarnings`, `groupErrors`, `visibleSecrets`, and `statusMessage`.
- **Authorization & reveal permissions unchanged:** Confirmed. `createSimplifiedCredentialAction` uses `requireMemberAccess()`, and existing reveal/copy routes were not modified.
- **DEFECT — Passwords NOT masked or encrypted by default (High Priority):**
  - Per a subsequent user change (`isSensitive: false` default), `credential-paste-parser.ts` and `CredentialPasteModal.tsx` (`createBlankGroup`) currently default `Password`, `API Key`, `Access Token`, and other secret fields to `isSensitive: false` (unchecked).
  - In `CredentialPasteModal.tsx` (`const inputType = field.isSensitive && !isVisible ? "password" : "text"`), this causes password fields to render as **unmasked plain text (`type="text"`)** by default.
  - Furthermore, because `createSimplifiedCredentialAction` only encrypts fields with `isSensitive === true`, any pasted password saved without manually checking `Sensitive` is stored in `credential_fields.plain_value` in plaintext rather than AES-256-GCM encrypted.

---

## 6. Test Coverage

Ran `vitest run tests/credential-paste-parser.test.ts` (all 14 tests passed using dummy credentials only):

- Covered and passing:
  - Single platform with same-line `Label: value`
  - Multiple platforms with single/multiple blank lines
  - Multiple platforms without blank lines
  - Separate-line `Label` / `value` (Pattern B)
  - Windows CRLF line endings, extra spaces, and tabs
  - Unknown custom fields preserved
  - Missing email / missing password
  - Passwords with special characters and colons
  - Values and URLs containing colons
  - Ambiguous platform boundaries (preserved in `Notes` with warning)
  - Empty and malformed input
  - Schema compatibility (`createSimplifiedCredentialSchema`) after editing
  - Batch save with partial failure handling (`saveParsedCredentialGroups`)
  - Validation preventing save on empty/incomplete field values
- **Not covered by automated tests:**
  - React component / DOM interaction tests for `CredentialPasteModal.tsx` (masking/unmasking toggle, Merge Up, Split, Clear/Cancel state reset, double-click submission guard).
  - End-to-end browser verification on `/projects/[publicId]` (no projects existed in the local DB during the earlier browser check).

---

## 7. Migration Safety (`0003_normal_kinsey_walden.sql`)

- **Contents:** `ALTER TABLE \`projects\` ADD \`bda_executive_name\` varchar(120);`
- **Safety assessment:** Safe and non-destructive for the development database (`fedonix_hrms_dev`). It adds a single nullable `varchar(120)` column with no table drops, column renames, or data transformations.
- **Dev DB requirement:** Yes — because `projects` in `src/db/schema/simplified.ts` and queries in `src/server/queries/simplified-projects.ts` now select `bda_executive_name`, the development database (`fedonix_hrms_dev`) needs `0003_normal_kinsey_walden.sql` applied via `src/db/migrate-simplified.ts` (which enforces `currentDb === "fedonix_hrms_dev"` before running). Do not apply to production without explicit release approval.

---

## 8. Recommended Fixes (Priority Order)

1. **[High] Mask password/secret fields by default & clarify `Sensitive` default:**
   - Either restore `isSensitive: true` for recognized secret fields (`Password`, `API Key`, `API Secret`, `Access Token`, `Client Secret`, etc.) so they are both masked in the UI and AES-256-GCM encrypted at rest, **or** if `Sensitive` must remain unchecked by default for non-secret workflows, decouple UI masking from encryption or require explicit confirmation before saving unencrypted `Password` fields.
2. **[Medium] Add UI/DOM tests for `CredentialPasteModal.tsx`:**
   - Add component tests covering `Sensitive` masking/reveal toggle, **Merge Up**, **Split**, **Cancel** state clearing, and duplicate-submit prevention.
3. **[Low] Optional parser enhancements:**
   - Support `Label - value` / `Label | value` delimiters when the left-hand side is a known credential label, and consider heuristic merging when a blank line precedes a lone `Login URL:` line.
