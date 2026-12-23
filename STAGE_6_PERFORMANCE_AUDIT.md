# FEDONIX HRMS — Stage 6 Performance Audit

**Date:** 2026-12-23  
**Result:** **PASS**

---

## 1. Measured Query Counts (Before vs. After Simplification)

| Screen | Before (Stage 0) | After (Stage 6) | Notes |
| :--- | :---: | :---: | :--- |
| **Auth per HTTP Request** | 6–11 DB queries | **1** DB query | Wrapped in React `cache()` in `src/server/auth/guards.ts`; reused across layout, page, and parallel queries. |
| **Dashboard (`/`)** | 6 auth + 12+ data queries | **1** auth + **8** parallel aggregate/`LIMIT 5` queries | `Promise.all` over SQL `SUM` / `GROUP BY` / `LIMIT 5`. |
| **Projects List (`/projects`)** | 4+ auth + client/assignee joins | **1** auth + **2** queries | `projects` + grouped `SUM(project_payments.amount_paise)`. Search & status filter run client-side (0 keystroke queries). |
| **Project Workspace (`/projects/[publicId]`)** | 11 auth + multi-page tab reloads | **1** auth + **1** project + **4** parallel child queries | Single-page workspace loads Overview, Custom Fields, Finance, and masked Credentials in one pass; tab switching = **0** network requests. |
| **Company Finance (`/company-finance`)** | 9-route `revalidatePath` + ledger sync on read | **1** auth + **11** parallel SQL `SUM` / `LIMIT 100` queries | Totals computed in TiDB via `SUM` (never loading all rows). |

---

## 2. Bundle Size & Revalidation Improvements

- **Client Chunks:** `.next/static/chunks` reduced from **57** chunks (Phase 7) to **17** chunks (**785,158 bytes** total).
- **Removed `loading.tsx` Flashes:** Removed redundant `loading.tsx` files on `/projects`, `/projects/[publicId]`, and `/credentials`.
- **Targeted Updates:** Mutations update local React state immediately and call targeted `revalidatePath` on only the affected route(s) instead of broad 9-route invalidations.
- **Connection Pool:** `mysql2` pool (`connectionLimit: 5`, `maxIdle: 2`) in `src/db/index.ts` is no longer saturated by 10+ auth queries per request.
