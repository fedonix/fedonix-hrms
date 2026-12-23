import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CloudUpload,
  Database,
  FolderKanban,
  Globe,
  History,
  Landmark,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import { NAV_ITEMS } from "@/lib/navigation";
import { requirePageUser } from "@/server/auth/guards";
import { getCompanyCashPosition } from "@/server/queries/company-finance";
import { getFoundationSystemStatus } from "@/server/queries/foundation";
import { getPhase7DashboardCounts } from "@/server/queries/portfolio";
import { getPhase2DashboardMetrics } from "@/server/queries/projects";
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
  const [cashSummary, status, metrics, phase7Counts] = await Promise.all([
    getCompanyCashPosition(),
    getFoundationSystemStatus(),
    getPhase2DashboardMetrics(),
    getPhase7DashboardCounts(),
  ]);

  const moduleShortcuts = NAV_ITEMS.filter((item) => item.id !== "dashboard");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        description="FEDONIX – Business Solutions internal workspace. Client and project operations are active alongside server-validated authentication, role enforcement, and audit logging."
        badge={
          <Badge tone={user.role === "SUPER_ADMIN" ? "brand" : "info"}>
            <ShieldCheck className="h-3 w-3" />
            {user.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "MEMBER"}
          </Badge>
        }
        actions={
          <>
            <Link
              href="/clients"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
            >
              <Users className="h-3.5 w-3.5" />
              Clients
            </Link>
            <Link
              href="/projects"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-white shadow-[var(--shadow-brand-glow)] transition-colors hover:bg-brand-hover"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              Projects
            </Link>
            <Link
              href="/audit"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
            >
              <History className="h-3.5 w-3.5" />
              Audit History
            </Link>
            <Link
              href="/settings"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Link>
          </>
        }
      />

      {/* Phase 2 Live Operations Metrics Strip */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Operations Overview
          </h2>
          <span className="font-mono text-[11px] text-text-muted">
            IST Date: {formatCalendarDate(metrics.businessDate)}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <Link href="/clients" className="group block">
            <Card className="h-full transition-colors group-hover:border-brand-primary/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Active Clients
                  </span>
                  <Users className="h-4 w-4 text-brand-accent" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                  {metrics.activeClients}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  {metrics.archivedClients} archived preserved
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/projects" className="group block">
            <Card className="h-full transition-colors group-hover:border-brand-primary/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Active Projects
                  </span>
                  <FolderKanban className="h-4 w-4 text-status-info" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                  {metrics.activeProjects}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  In pipeline & active delivery
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/projects" className="group block">
            <Card className="h-full transition-colors group-hover:border-status-warning/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Due Soon (7d)
                  </span>
                  <Clock className="h-4 w-4 text-status-warning" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-warning">
                  {metrics.dueSoonProjects}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  Expected within 7 days
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/projects" className="group block">
            <Card className="h-full transition-colors group-hover:border-status-danger/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Overdue Active
                  </span>
                  <AlertCircle className="h-4 w-4 text-status-danger" />
                </div>
                <p
                  className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                    metrics.overdueActiveProjects > 0
                      ? "text-status-danger"
                      : "text-text-primary"
                  }`}
                >
                  {metrics.overdueActiveProjects}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  Past expected delivery date
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/portfolio" className="group block">
            <Card className="h-full transition-colors group-hover:border-brand-primary/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Portfolio
                  </span>
                  <Globe className="h-4 w-4 text-brand-accent" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                  {phase7Counts.publishedPortfolio}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  {phase7Counts.draftPortfolio} draft(s)
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/handovers" className="group block">
            <Card className="h-full transition-colors group-hover:border-status-positive/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Handovers
                  </span>
                  <ClipboardCheck className="h-4 w-4 text-status-positive" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                  {phase7Counts.completedHandovers}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  {phase7Counts.activeHandovers} in progress
                </p>
              </CardContent>
            </Card>
          </Link>

          <Link href="/projects?status=COMPLETED&archive=ALL" className="group block">
            <Card className="h-full transition-colors group-hover:border-status-positive/50">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Completed
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-status-positive" />
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-positive">
                  {metrics.completedProjects}
                </p>
                <p className="mt-1.5 text-xs text-text-muted">
                  {metrics.archivedProjects} archived total
                </p>
              </CardContent>
            </Card>
          </Link>
        </div>
      </div>

      {/* Core Foundation Status Strip (Preserved from Phase 1) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/finance" className="group block">
          <Card className="h-full transition-colors group-hover:border-brand-primary/50">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Consolidated Company Cash
                </span>
                <Landmark className="h-4 w-4 text-brand-accent" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                {formatPaiseToInr(
                  cashSummary.cashPosition.consolidatedBalancePaise,
                )}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                {cashSummary.hasAnyOpeningBalanceConfigured
                  ? `Opening baseline ${formatPaiseToInr(cashSummary.cashPosition.openingBalancePaise)} · Cash + Bank`
                  : "Opening balance not yet configured · Configure in Cash Register"}
              </p>
            </CardContent>
          </Card>
        </Link>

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
                    {item.phaseLabel ? `Planned · ${item.phaseLabel}` : "Active"}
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
