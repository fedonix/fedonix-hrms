# FEDONIX – Business Solutions

Internal business management platform for **FEDONIX – BUSINESS SOLUTIONS** (5-member website development and IT company).

> **Scope:** Strictly internal web application supporting **six initial user accounts** (`1 SUPER_ADMIN` + `5 MEMBER`). No public registration, no client logins, no shared accounts, no OTP/2FA.

---

## Technology Stack

- **Framework:** Next.js 16 (App Router, Server Components, Server Actions, Route Handlers, Node.js runtime — single application, no separate backend)
- **Language:** TypeScript (strict mode + `noUncheckedIndexedAccess`)
- **Styling:** Tailwind CSS v4 (`@theme` design tokens) + Lucide Icons
- **Database:** TiDB Cloud (MySQL-compatible over TLS 1.2+) + Drizzle ORM + `mysql2`
- **Authentication:** Username & password only, `@node-rs/argon2` (Argon2id), server-validated SHA-256/HMAC-hashed DB sessions, HttpOnly `SameSite=Lax` cookies, CSRF origin verification, DB-backed brute-force rate limiting
- **Image Storage:** Cloudinary direct browser-to-Cloudinary signed uploads (API secrets stay server-side; zero image binary proxying)
- **Validation & Testing:** Zod + Vitest

---

## Vercel Hobby Commercial-Use Notice & Portability

> **IMPORTANT:** Vercel Hobby is restricted to non-commercial / personal use under Vercel's Terms of Service. Do **not** treat Vercel Hobby as commercially permitted production hosting for FEDONIX.

This application uses `output: "standalone"` in `next.config.ts` and standard environment variables with zero Vercel-proprietary lock-in. It can be developed/evaluated on Vercel Hobby and deployed to any commercially permitted host (such as Oracle Cloud Always Free VM + Docker/Caddy, a low-cost commercial VPS, or Vercel Pro) without architectural changes. See [FREE_TIER_OPTIMIZATION.md](FREE_TIER_OPTIMIZATION.md) for hosting options.

---

## Local Setup

### 1. Install Dependencies

> **Windows PowerShell Note:** Use `pnpm` (`pnpm 10.33.0+`) or `npm.cmd` if local PowerShell script execution policy restricts `npm.ps1`.

```bash
pnpm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and supply your real credentials (never commit `.env.local`):

```bash
cp .env.example .env.local
```

Required variables for full operation:

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | TiDB Cloud MySQL connection URL (`mysql://user:pass@host:4000/db`) |
| `DATABASE_SSL` | Yes | `true` for TiDB Cloud TLS 1.2+ |
| `DATABASE_POOL_LIMIT` | No | Serverless pool limit (default `5`) |
| `DATABASE_QUERY_TIMEOUT_MS` | No | Query/connect timeout in ms (default `10000`) |
| `SESSION_SECRET` | Yes (prod) | Minimum 32-byte random hex secret for HMAC session token hashing |
| `SESSION_MAX_AGE_DAYS` | No | Session lifetime in days (default `7`) |
| `APP_URL` | Yes | Canonical app URL (e.g., `http://localhost:3000`) |
| `CLOUDINARY_CLOUD_NAME` | Optional (Phase 1) | Cloudinary cloud name for signed uploads |
| `CLOUDINARY_API_KEY` | Optional (Phase 1) | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Optional (Phase 1) | Server-only Cloudinary API secret |

### 3. Verify Database Connectivity & Apply Migrations

```bash
pnpm db:health
pnpm db:migrate
```

### 4. One-Time Six-Account Bootstrap

No user credentials or default passwords are hardcoded in the repository. To initialize the exact six accounts (`1 SUPER_ADMIN` + `5 MEMBER`):

1. Create a temporary, gitignored local file `bootstrap-users.json` containing **exact** team usernames and strong unique passwords (minimum 12 characters, including uppercase, lowercase, and numbers):

```json
[
  {
    "username": "superadmin.username",
    "displayName": "Super Admin Name",
    "password": "ReplaceWithStrongUniquePassword1",
    "role": "SUPER_ADMIN"
  },
  {
    "username": "member1.username",
    "displayName": "Member One",
    "password": "ReplaceWithStrongUniquePassword2",
    "role": "MEMBER"
  },
  {
    "username": "member2.username",
    "displayName": "Member Two",
    "password": "ReplaceWithStrongUniquePassword3",
    "role": "MEMBER"
  },
  {
    "username": "member3.username",
    "displayName": "Member Three",
    "password": "ReplaceWithStrongUniquePassword4",
    "role": "MEMBER"
  },
  {
    "username": "member4.username",
    "displayName": "Member Four",
    "password": "ReplaceWithStrongUniquePassword5",
    "role": "MEMBER"
  },
  {
    "username": "member5.username",
    "displayName": "Member Five",
    "password": "ReplaceWithStrongUniquePassword6",
    "role": "MEMBER"
  }
]
```

2. Run the bootstrap CLI once:

```bash
# PowerShell
$env:BOOTSTRAP_USERS_FILE="./bootstrap-users.json"; pnpm db:bootstrap
```

3. **Immediately delete `bootstrap-users.json`** and clear `BOOTSTRAP_USERS_FILE` / `BOOTSTRAP_USERS_JSON`. Any subsequent execution of `pnpm db:bootstrap` is automatically rejected.

### 5. Brand Assets

Place the original user-supplied FEDONIX logo assets in:
- `public/brand/fedonix-logo-dark.png` (or `.svg` / `.webp`) — Dark-surface primary logo
- `public/brand/fedonix-mark.png` (or `.svg` / `.webp`) — Compact F-symbol mark (mobile header & favicon)
- `src/assets/brand/fedonix-logo-light.png` — Light-background logo for future PDF handovers

### 6. Run Locally & Test

```bash
pnpm dev        # Local development server (http://localhost:3000)
pnpm typecheck  # TypeScript strict check
pnpm lint       # ESLint check
pnpm test       # Vitest automated tests
pnpm build      # Production standalone build
```

---

## Documentation Index

- [PROJECT_STATUS.md](PROJECT_STATUS.md) — Current implementation status and verification results
- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture & Phase 1 technical decisions
- [DATABASE_PLAN.md](DATABASE_PLAN.md) — TiDB schema, migration strategy & financial model
- [SECURITY_PLAN.md](SECURITY_PLAN.md) — Authentication, session security, RBAC & audit logging
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) — Brand tokens, typography & responsive shell
- [FREE_TIER_OPTIMIZATION.md](FREE_TIER_OPTIMIZATION.md) — Free-tier limits & commercially permitted hosting options
- [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) — Multi-phase delivery roadmap
