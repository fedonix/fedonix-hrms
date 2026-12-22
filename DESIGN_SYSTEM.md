# FEDONIX – Business Solutions: Design System & UI/UX Architecture

> **Brand:** FEDONIX – BUSINESS SOLUTIONS  
> **Visual Direction:** Premium Dark-First Technology Dashboard (Deep Navy/Black surfaces, Violet/Purple primary accents, crisp White typography, precision financial data visualization)  
> **Styling Engine:** Tailwind CSS v4 (CSS-first `@theme` tokens in `src/app/globals.css`)

---

## 1. Logo Usage & Brand Asset Governance

> **Strict Rule:** Use the original FEDONIX company logo assets provided by the team **without redrawing, modifying proportions, recoloring glyphs, or redesigning the mark**.

### Planned Asset Placement (Phase 1)
| Asset Slot | Purpose | Target Path |
| :--- | :--- | :--- |
| Primary Logo (Dark Surface) | Sidebar header, Login screen, Dark mode topbar | `public/brand/fedonix-logo-dark.png` (or `.svg`) |
| Light / Print Logo | Branded Handover PDF header (light paper background) | `src/assets/brand/fedonix-logo-light.png` |
| Compact Icon / Mark | Collapsed sidebar, mobile header compact mode, favicon | `public/brand/fedonix-icon.png` / `src/app/icon.png` |

### Usage Rules
- **Clearspace:** Maintain minimum padding equal to 25% of logo height around the mark.
- **Aspect Ratio:** Always render with `object-contain` and explicit aspect-preserving dimensions (never stretch width/height independently).
- **Minimum Width:** Primary wordmark `>= 120px` on desktop, `>= 96px` on mobile; switch to compact icon mark if collapsed sidebar is `< 80px`.
- **PDF Branding:** Bundle the print-ready logo inside `src/assets/brand/` so PDFKit reads it directly from the local deployment bundle (zero external Cloudinary/HTTP fetches during PDF generation).

---

## 2. Color Tokens (Tailwind CSS v4 `@theme`)

### 2.1 Core Surface & Accent Palette (Dark Navy / Obsidian Default)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-bg-canvas` | `#060811` | App outer background (deep obsidian-navy) |
| `--color-bg-surface` | `#0D111E` | Primary cards, sidebar, modals |
| `--color-bg-elevated` | `#151B2E` | Elevated panels, table headers, hover surfaces, popovers |
| `--color-bg-input` | `#0A0E19` | Form inputs, search fields |
| `--color-border-subtle` | `#1F2842` | Default hairline borders & dividers |
| `--color-border-strong` | `#33416B` | Active/hover borders, focus ring outer contrast |
| `--color-brand-primary` | `#7C3AED` | Primary CTA buttons, active navigation indicator, key accents |
| `--color-brand-hover` | `#6D28D9` | Primary button hover state |
| `--color-brand-accent` | `#A78BFA` | Secondary violet highlights, active tab underlines, icons |
| `--color-brand-muted` | `rgba(124, 58, 237, 0.16)` | Active sidebar pill background, soft badges |

### 2.2 Typography Colors
| Token | Hex | Contrast & Usage |
| :--- | :--- | :--- |
| `--color-text-primary` | `#F8FAFC` | Headings, KPI figures, primary body text (WCAG AAA on `#0D111E`) |
| `--color-text-secondary` | `#CBD5E1` | Table cell text, form labels, secondary copy |
| `--color-text-muted` | `#94A3B8` | Metadata, helper text, timestamps, placeholders (WCAG AA) |

### 2.3 Semantic & Financial Data Palette
Consistent color semantics across Dashboard, Project Finance, Company Finance, and Salaries:

| Semantic Role | Foreground | Soft Background | Usage |
| :--- | :--- | :--- | :--- |
| **Positive / Inflow / Profit** | `#10B981` (Emerald 500) | `rgba(16, 185, 129, 0.14)` | Client payments received, positive cash flow, completed status |
| **Warning / Receivable / Pending** | `#F59E0B` (Amber 500) | `rgba(245, 158, 11, 0.14)` | Outstanding receivables, pending salary, review status |
| **Danger / Outflow / Void** | `#F43F5E` (Rose 500) | `rgba(244, 63, 94, 0.14)` | Expenses, destructive confirmations, overdue delivery, security alerts |
| **Info / Contracted / Neutral** | `#38BDF8` (Sky 400) | `rgba(56, 189, 248, 0.14)` | Contracted value (accrual), in-progress status, informational callouts |
| **Vault / Encrypted** | `#C084FC` (Purple 400) | `rgba(192, 132, 252, 0.14)` | AES-256-GCM encrypted fields, handover password badges |

> **Print / Handover PDF Palette:** White background (`#FFFFFF`), Dark Navy header band (`#0D111E`), Violet section accents (`#7C3AED`), Dark Slate body ink (`#0F172A`), and subtle slate borders (`#E2E8F0`) for clean client printing and readability.

---

## 3. Typography & Numeric Formatting

- **Primary UI Font:** `Plus Jakarta Sans` (loaded via `next/font/google`) — crisp geometric professionalism for tech branding.
- **Monospace Font:** `JetBrains Mono` (loaded via `next/font/google`) — used for INR currency columns, project codes (`FDX-2026-001`), credential values, URLs, and audit IDs.
- **Tabular Numerals:** Apply `font-variant-numeric: tabular-nums` (`tabular-nums`) on **all** KPI counters, financial tables, and charts so INR digits align vertically.
- **Indian Currency Formatting:** Use `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` (e.g., `₹1,25,000` / `₹15,000.00`).

### Type Scale
| Role | Classes | Line Height |
| :--- | :--- | :--- |
| Page Title (`h1`) | `text-2xl md:text-3xl font-semibold tracking-tight` | `1.2` |
| Section Heading (`h2`) | `text-lg md:text-xl font-semibold tracking-tight` | `1.3` |
| Card Title (`h3`) | `text-sm font-medium uppercase tracking-wider text-slate-400` | `1.4` |
| KPI Value | `text-2xl md:text-3xl font-bold tabular-nums` | `1.15` |
| Body Text | `text-sm text-slate-200` | `1.5` |
| Table / Meta | `text-xs text-slate-400` | `1.4` |

---

## 4. Spacing, Elevation & Motion

- **Grid & Spacing Scale:** 4px base rhythm (`4, 8, 12, 16, 20, 24, 32, 40`).
- **Page Container:** Max width `1440px` (`max-w-[1440px] mx-auto`), padding `p-4 md:p-6 lg:p-8`.
- **Card Radius:** `rounded-xl` (`12px`) for cards/panels, `rounded-lg` (`8px`) for buttons/inputs, `rounded-full` for status pills.
- **Elevation:** Prefer crisp `1px` borders (`border-border-subtle`) and subtle inner highlights over heavy shadows on dark surfaces; reserve soft violet glow (`shadow-[0_0_24px_-6px_rgba(124,58,237,0.35)]`) for primary CTAs and active focal highlights.
- **Transitions:** Fast, purposeful transitions (`150ms ease-out`); respect `prefers-reduced-motion`.

---

## 5. Centralized UI Component Inventory (`src/components/ui/`)

Every feature module composes from these centralized primitives for visual and accessibility consistency:

| Category | Components | Key Specifications |
| :--- | :--- | :--- |
| **Actions** | `Button`, `IconButton`, `CopyButton` | Variants: `primary` (violet), `secondary` (elevated surface), `ghost`, `danger` (rose), `outline`. Built-in `loading` spinner state and minimum `40px`/`44px` mobile touch target. |
| **Inputs & Forms** | `Input`, `Textarea`, `Select`, `Combobox` (for project type presets + custom), `MoneyInput` (INR formatting + integer paise conversion), `DateInput`, `Switch`, `Checkbox`, `FormField` | Consistent label, required indicator, inline Zod error message, focus ring (`ring-2 ring-violet-500/60`). |
| **Layout & Containers** | `Card`, `StatCard` (KPI + trend + accrual/cash tag), `PageHeader`, `SectionDivider`, `Tabs` | Supports header actions, subtitle, and loading skeleton parity. |
| **Data Display** | `DataTable`, `MobileCardList`, `StatusBadge`, `CurrencyDisplay`, `EmptyState`, `Skeleton` | `DataTable` includes pagination bar, sort indicators, and responsive card transformation on `< 768px`. |
| **Overlays & Feedback** | `Dialog`, `ConfirmDialog` (with typed reason input for voiding financial entries), `Drawer` / `Sheet`, `DropdownMenu`, `Toast`, `ErrorBanner` | Accessible focus trap & `Escape` dismissal (Radix UI primitives). |
| **Domain-Specific Reusable UI** | `SecretFieldRow` (masked by default, explicit Reveal + Copy + 30s auto-hide countdown), `CloudinaryImageUploader` (direct signed upload + progress + remove), `WhatsAppPreviewModal` (formatted message preview + 1-click Copy) | Encapsulates complex UX and security rules cleanly in one place. |

---

## 6. Responsive Dashboard & Navigation Architecture (Mobile-First)

### Breakpoint Strategy
| Breakpoint | Width | Navigation & Layout Behavior |
| :--- | :--- | :--- |
| **Mobile** | `< 768px` | Top sticky header (`56px`) with FEDONIX icon/logo, page title, and slide-over Navigation Drawer (`Sheet`). Single-column KPI stack (`grid-cols-1` or `grid-cols-2` compact). Tables automatically switch to stacked **Mobile Detail Cards**. Full-width sticky modal action bars. |
| **Tablet** | `768px – 1023px` | Collapsible Drawer navigation + 2-column KPI grid + horizontal-scroll-safe compact tables. |
| **Desktop / Laptop** | `>= 1024px` | Fixed left Sidebar (`256px`, collapsible to `72px` icon rail) + Topbar (`64px`, breadcrumb + quick actions + user profile/role badge) + 3–4 column KPI grids + side-by-side financial charts. |

### Navigation Information Architecture (Aligned to Two-Role Structure)
All 6 provisioned accounts (`1 SUPER_ADMIN` + `5 MEMBER`) have clean access to every operational module and read-only audit history:
- **Overview:** `Dashboard`
- **Delivery:** `Projects`, `Clients`, `Portfolio`
- **Finance:** `Project Finance`, `Company Finance`, `Cash Flow & Reports`
- **Team:** `Employees & Salaries`
- **Governance:**
  - `Audit Logs` *(read-only for all 6 accounts)*
  - `Settings` → `Account & 2FA` *(all 6 accounts)* | `Users & System Settings` *(visible & accessible to `SUPER_ADMIN` only)*

---

## 7. Dashboard Visual Separation Rules

To keep **Contracted Value**, **Cash Received**, **Project Expenses**, and **Company Overhead** unmistakable, the Executive Dashboard uses distinct visual zones:

1. **Zone 1 — Operations Strip:** Active Projects, Completed Projects, Upcoming Deliveries.
2. **Zone 2 — Project Finance Panel** *(Badged `Project-Level`)*:
   - Total Contracted Value *(Accrual badge)*
   - Client Payments Received *(Cash badge)*
   - Outstanding Receivables *(Amber)*
   - Direct Project Expenses *(Rose)*
   - Contractual Project Profit *(Emerald)*
3. **Zone 3 — Company Finance & Cash Position Panel** *(Badged `Company-Wide`)*:
   - Company Operating Expenses (Month / Quarter / Year selector)
   - Current Month Salary Obligations vs. Paid vs. Pending
   - **Current Net Cash Position** (with inline tooltip explaining `Client Receipts − Project Expenses − Company Expenses`)
4. **Zone 4 — Monthly Financial Performance Chart:**
   - Grouped bar / area chart comparing Monthly Client Cash Inflows vs. Project Expenses vs. Company Operating Expenses (formatted in INR).

---

## 8. Mandatory UI State Standards

Every screen and asynchronous widget MUST implement all four canonical states:
1. **Loading State:** Structural shimmer skeletons matching final geometry.
2. **Empty State:** Icon, clear explanation, and primary CTA button.
3. **Error State:** Actionable `ErrorBanner` with human-readable message and Retry button (never raw JSON or stack traces).
4. **Destructive / Financial Confirmation:** `ConfirmDialog` before archiving projects, deleting credential fields, or voiding payments/expenses (voiding requires a non-empty `voidReason`).
