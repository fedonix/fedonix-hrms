import Link from "next/link";
import {
  ArrowRight,
  CloudUpload,
  Database,
  History,
  Landmark,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { formatPaiseToInr } from "@/lib/validators/auth";
import { NAV_ITEMS } from "@/lib/navigation";
import { requirePageUser } from "@/server/auth/guards";
import {
  getFoundationSystemStatus,
  getOpeningBalanceSetting,
} from "@/server/queries/foundation";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requirePageUser();
  const [openingBalance, status] = await Promise.all([
    getOpeningBalanceSetting(),
    getFoundationSystemStatus(),
  ]);

  const moduleShortcuts = NAV_ITEMS.filter((item) => item.id !== "dashboard");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        description="FEDONIX – Business Solutions internal workspace. Phase 1 foundation is active with server-validated authentication, role enforcement, and audit logging."
        badge={
          <Badge tone={user.role === "SUPER_ADMIN" ? "brand" : "info"}>
            <ShieldCheck className="h-3 w-3" />
            {user.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "MEMBER"}
          </Badge>
        }
        actions={
          <>
            <Link
              href="/audit"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
            >
              <History className="h-3.5 w-3.5" />
              Audit History
            </Link>
            <Link
              href="/settings"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-white transition-colors hover:bg-brand-hover"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Link>
          </>
        }
      />

      {/* Core Foundation Status Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                Opening Cash Balance
              </span>
              <Landmark className="h-4 w-4 text-brand-accent" />
            </div>
            <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(openingBalance.amountPaise)}
            </p>
            <p className="mt-1.5 text-xs text-text-muted">
              Effective {openingBalance.effectiveDate} · Not counted as revenue
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                Access Scope
              </span>
              <ShieldCheck className="h-4 w-4 text-status-positive" />
            </div>
            <p className="mt-3 text-lg font-semibold text-text-primary">
              {user.role === "SUPER_ADMIN"
                ? "Full + Admin Controls"
                : "All Company Modules"}
            </p>
            <p className="mt-1.5 text-xs text-text-muted">
              {user.role === "SUPER_ADMIN"
                ? "Operational modules + user & system management"
                : "Full operational access across all projects & finances"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                TiDB Database
              </span>
              <Database className="h-4 w-4 text-status-info" />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Badge tone={status.databaseConfigured ? "positive" : "warning"}>
                {status.databaseConfigured ? "Connected" : "Unconfigured"}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-text-muted">
              Drizzle ORM + mysql2 pooled TLS connection
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                Cloudinary Signing
              </span>
              <CloudUpload className="h-4 w-4 text-status-vault" />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Badge tone={status.cloudinaryConfigured ? "positive" : "neutral"}>
                {status.cloudinaryConfigured ? "Configured" : "Awaiting Keys"}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-text-muted">
              Direct browser-to-Cloudinary upload architecture ready
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Workspace Modules Directory */}
      <Card>
        <CardHeader>
          <CardTitle>Application Modules</CardTitle>
          <CardDescription>
            All internal business modules mapped under the Phase 1 responsive
            shell. Business logic for Phases 2–7 will be activated incrementally
            after approval.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {moduleShortcuts.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className="group flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3.5 transition-colors hover:border-brand-primary/50 hover:bg-bg-elevated/60"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-text-primary group-hover:text-brand-accent">
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    {item.phaseLabel ? `Planned · ${item.phaseLabel}` : "Active · Phase 1"}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-accent" />
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
