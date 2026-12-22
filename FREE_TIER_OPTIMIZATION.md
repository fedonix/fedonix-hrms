# FEDONIX – Business Solutions: Free-Tier Optimization & Portable Deployment Strategy

> **Objective:** Keep operating costs as close to **₹0 / \$0** as possible for a **6-account internal company platform** while respecting every vendor's technical limits **and** commercial-use Terms of Service—with zero unnecessary paid services and a portable single Next.js deployment.

---

## 1. Service Free-Tier Quotas & Hard Reality Check

> **No False Promises:** Free tiers are bounded resources with strict caps. Every service below documents its real limits, commercial-use eligibility, and failure mode if exceeded.

### 1.1 TiDB Cloud Starter (Free Tier — Commercially Permitted)
| Resource | Free Allotment (Per Instance) | Operational Reality for 6 Users |
| :--- | :--- | :--- |
| **Request Units (RUs)** | `50 million RUs / month` | With indexed queries and pagination for 6 internal users, monthly consumption is typically `< 1–3M RUs` (`< 6%`). |
| **Storage** | `5 GiB` row + `5 GiB` columnar | Text, financial ledgers, audit logs, and encrypted credentials for thousands of projects consume `< 100 MB`. |
| **Concurrent Connections** | `400` concurrent connections (no credit card required) | A single `mysql2` pool capped at `connectionLimit: 5` stays far below `400`. |
| **Free Instances** | Up to `5` free instances per org | Provides separate `dev` and `prod` TiDB clusters at \$0. |
| **Overage Behavior** | **Immediate denial of new connections** if RUs or storage are exhausted without a spending limit | Avoid full table scans, keep queries indexed, enable usage alerts in TiDB Console. |
| **Backups** | Limited automated PITR on Starter free tier | Run weekly scheduled encrypted logical backups (`mysqldump`/TiDB Dumpling) stored in private `SUPER_ADMIN` storage. |

### 1.2 Cloudinary (Free Plan — Commercially Permitted)
| Resource | Free Allotment | Operational Reality for 6 Users |
| :--- | :--- | :--- |
| **Unified Credit Pool** | `25 Credits / rolling 30 days` | `1 Credit = 1 GB storage OR 1 GB bandwidth OR 1,000 transformations`. |
| **Dashboard Users** | Up to `3` Cloudinary console seats | Team members upload through the app via backend-signed tokens; only `SUPER_ADMIN` needs Cloudinary console access. |
| **Overage Behavior** | Soft warning at ~90%, followed by temporary restriction if sustained (no surprise billing without card) | Keep images lean, fix transformation presets to 2 sizes, delete orphans immediately. |

### 1.3 Vercel Hobby — Technical Limits vs. Commercial-Use ToS Caveat
| Dimension | Hobby Free Allotment | Critical Commercial Governance Note |
| :--- | :--- | :--- |
| **Technical Limits** | `300s` Fluid Compute max duration, `2 GB` RAM, `250 MB` bundle, `100 GB` CDN transfer, `10 GB` origin transfer, `1M` invocations, `4` Active CPU-hours | Technically far more than enough for 6 internal users (`< 2%` utilization). |
| **Commercial-Use Terms** | **Restricted to non-commercial / personal use only** | **DO NOT IGNORE:** Because FEDONIX is a commercial IT company's internal business application, Vercel Hobby is suitable **only for initial development/staging evaluation**, **NOT** for commercial production compliance. |

---

## 2. Commercially Permitted Hosting Options (Portable Single Next.js Build)

Because FEDONIX is a **single standard Next.js App Router application** using `output: 'standalone'` with **zero** Vercel-proprietary lock-in (no Vercel KV, no Vercel Blob, no Edge-only dependencies), it deploys cleanly to any of the commercially permitted options below:

| Deployment Option | Commercial Use Permitted? | Estimated Cost | Pros | Trade-Offs |
| :--- | :---: | :---: | :--- | :--- |
| **Option A: Oracle Cloud Always Free ARM VM** *(Docker + Next.js `standalone` + Caddy Auto-HTTPS)* | **Yes** (OCI Always Free allows commercial apps) | **\$0 / month** | True \$0 commercial production; persistent Node.js server (warm `mysql2` pool to TiDB, zero serverless cold starts); full PDFKit compatibility; Cloudflare DNS/SSL in front. | Requires one-time Linux/Docker/Caddy setup (~30 min) and periodic OS security updates; OCI ARM capacity can occasionally take a retry to provision. |
| **Option B: Low-Cost Commercial VPS** *(e.g., Hetzner Cloud / Hostinger KVM / DigitalOcean + Docker + Caddy)* | **Yes** | **~\$4–\$6 / month** (~₹350–₹500/mo) | Predictable flat low cost, zero cold starts, persistent `mysql2` pool, instant GitHub Actions or Coolify/Dokploy git-push deploys, zero serverless timeout/memory surprises. | Minimal monthly VPS fee + basic server patching. |
| **Option C: Vercel Pro (1 Deployer Seat)** | **Yes** | **\$20 / month** (~₹1,700/mo) | Zero server ops, native Next.js git-push previews & instant rollbacks. *(Note: Only 1 Vercel seat is needed to deploy from GitHub; the 6 internal app users do NOT need Vercel seats.)* | Higher monthly cost than a VPS for a 6-user internal tool. |
| **Option D: Commercial PaaS Low-Cost Tiers** *(Fly.io / Railway / Render Starter)* | **Yes** | **~\$5–\$7 / month** *(Free tiers sleep on idle)* | Git-push Docker deployment without managing a Linux VM. | Free tiers spin down after 15 min idle (30–60s cold wakeups), so always-on requires ~\$5–7/mo starter tier. |

> **Architect's Recommendation for Near-Zero Cost + Commercial Compliance:**
> Build with `output: 'standalone'` and standard environment variables so the codebase stays **100% portable**. Use **Vercel Hobby strictly during Phase 1–7 development/testing** if convenient, and deploy production to either **Option A (Oracle Cloud Always Free VM, \$0/mo)**, **Option B (~\$4–6/mo Docker VPS with Caddy/Coolify)**, or **Option C (Vercel Pro)** depending on whether FEDONIX prefers **zero server management (\$20/mo)** or **lowest cost (\$0–\$5/mo)**.

---

## 3. Database & Query Optimization Rules (TiDB Cloud)

1. **Disciplined Connection Pooling:**
   - Single `mysql2` pool cached on `globalThis` (`connectionLimit: 5`, `maxIdle: 2`, `idleTimeout: 30000`).
   - Never open per-request connections (`createConnection`).
2. **SQL Aggregation Over JS Loops:**
   - Compute project financial summaries, cash flow totals, and monthly dashboard metrics with indexed `SUM(...)` / `GROUP BY` queries in TiDB rather than loading full ledgers into Node.js memory.
3. **Explicit Column Selection:**
   - Never run `SELECT *` on `credential_fields` list queries—omit `encrypted_value`, `iv`, and `auth_tag` completely so list reads stay tiny and safe.
4. **Mandatory Pagination:**
   - Enforce server-side pagination (`default: 20`, `max: 100`) on all list tables (`projects`, `clients`, `project_payments`, `project_expenses`, `company_expenses`, `portfolio_items`, `audit_logs`).
5. **Zero Background Workers, Cron Spam, or Client Polling:**
   - No `setInterval` auto-refresh loops; refresh state cleanly via Server Action `revalidatePath()` or explicit user navigation.
   - No Redis cluster or message queue—Better Auth + lightweight TiDB rate limiting handles 6 users effortlessly.

---

## 4. Cloudinary Direct Upload & Credit Conservation Rules

1. **Zero Server Binary Proxying:**
   - Browser uploads images directly to `https://api.cloudinary.com/v1_1/{cloudName}/image/upload` using a short-lived signature from `POST /api/uploads/cloudinary/sign`.
   - Image binaries never pass through Vercel or the Next.js server.
2. **Client-Side Guardrails Before Upload:**
   - Enforce MIME allowlist (`jpeg`, `png`, `webp`) and `5 MB` max size before requesting a signature.
   - Optionally downscale oversized browser screenshots (`> 1600px` wide) client-side via `<canvas>` to save Cloudinary storage and bandwidth.
3. **Only Two Fixed Transformation Presets:**
   - Never generate arbitrary dynamic widths per screen size (each unique transformation consumes Cloudinary transformation credits).
   - Standardize on:
     - Card thumbnail: `f_auto,q_auto,w_800,c_limit`
     - Full preview / receipt: `f_auto,q_auto,w_1400,c_limit`
4. **Zero Handover PDFs in Cloudinary:**
   - Handover PDFs are streamed directly from Node.js memory—consuming **0** Cloudinary storage/bandwidth credits and preventing public URL exposure.
5. **Immediate Orphan Cleanup:**
   - Replacing or deleting a portfolio image or receipt invokes server-side `cloudinary.uploader.destroy(public_id)` to reclaim storage immediately.

---

## 5. Caching Policy (Safe vs. Never-Cache)

| Data Category | Caching Rule | Rationale |
| :--- | :--- | :--- |
| **Static Assets (`/_next/static/*`, `/brand/*`)** | Long-lived immutable cache | Zero dynamic server load. |
| **Auth Sessions & User Active State** | `Cache-Control: no-store, private` | Deactivation by `SUPER_ADMIN` must revoke access immediately. |
| **Credential Vault & Secret Reveal** | `Cache-Control: no-store, no-cache, must-revalidate, private` | Secrets must never touch CDN or shared browser caches. |
| **Handover PDF Stream** | `Cache-Control: no-store, private` | Prevents caching decrypted credentials in transit or disk cache. |
| **Financial Ledgers & Dashboard** | Dynamic RSC / `no-store` | Financial totals must reflect newly recorded payments/expenses immediately; 6 users generate negligible DB load. |
| **Portfolio Preview Images (Cloudinary CDN)** | Standard CDN caching (`f_auto,q_auto`) | Non-secret portfolio images benefit from edge caching to conserve credits. |

---

## 6. Growth & Paid-Tier Upgrade Triggers

| Trigger | Affected Service | Action |
| :--- | :--- | :--- |
| **Commercial Production Launch** | Vercel Hobby | Deploy to a commercially permitted host (Oracle Always Free VM / ~\$5 VPS Docker / Vercel Pro). |
| **TiDB Monthly RUs > 70% (`35M+` RUs)** | TiDB Cloud Starter | Inspect slow queries in TiDB Console, tune composite indexes, or attach a small monthly spending cap. |
| **Continuous Automated PITR Required** | TiDB Cloud Starter | Keep weekly encrypted logical backups, or upgrade TiDB tier if regulatory/client SLA requires point-in-time recovery. |
| **Cloudinary Usage > 20 Credits/Month** | Cloudinary Free | Prune unused receipts/screenshots or move receipt storage to Cloudflare R2 (10 GB free, zero egress) / upgrade Cloudinary. |
