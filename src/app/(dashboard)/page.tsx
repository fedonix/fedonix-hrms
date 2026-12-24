import Link from "next/link";
import {
  ArrowRight,
  Building2,
  FolderKanban,
  KeyRound,
  Plus,
  Users,
} from "lucide-react";
import { formatPaiseToInr } from "@/lib/money-simplified";
import { requirePageUser } from "@/server/auth/guards";
import { getSimplifiedDashboardData } from "@/server/queries/simplified-company-finance";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { DashboardCommissionCard } from "@/components/dashboard/DashboardCommissionCard";
import { QuickAddExpenseButton } from "@/components/dashboard/QuickAddExpenseButton";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requirePageUser();
  const data = await getSimplifiedDashboardData();

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        description="FEDONIX internal operations and financial overview."
        badge={
          <Badge tone={user.role === "SUPER_ADMIN" ? "brand" : "info"}>
            {user.role}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <QuickAddExpenseButton
              projects={data.quickProjects}
              activeMembers={data.activeMembers}
              bdaExecutives={data.bdaExecutives}
            />
            <Link
              href="/projects"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-white hover:bg-brand-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              New Project / Payment
            </Link>
            <Link
              href="/company-finance"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary"
            >
              <Building2 className="h-3.5 w-3.5" />
              Add Company Expense
            </Link>
            <Link
              href="/credentials"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Credentials
            </Link>
            {user.role === "SUPER_ADMIN" && (
              <Link
                href="/users"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary"
              >
                <Users className="h-3.5 w-3.5" />
                Users
              </Link>
            )}
          </div>
        }
      />

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Active Projects
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-text-primary">
              {data.activeProjects}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Completed Projects
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-status-positive">
              {data.completedProjects}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Contract Value
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-text-primary">
              {formatPaiseToInr(data.totalContractPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Project Receipts
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-positive">
              {formatPaiseToInr(data.totalReceiptsPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Pending Project Amount
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-warning">
              {formatPaiseToInr(data.totalPendingPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Project Expenses
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-danger">
              {formatPaiseToInr(data.totalProjectExpensesPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Company Expenses
            </p>
            <p className="mt-1.5 font-mono text-lg font-bold text-status-danger">
              {formatPaiseToInr(data.totalCompanyExpensesPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] uppercase tracking-wider text-text-muted">
              Net Cash Movement
            </p>
            <p
              className={`mt-1.5 font-mono text-lg font-bold ${
                data.companyNetCashMovementPaise >= 0
                  ? "text-status-positive"
                  : "text-status-danger"
              }`}
            >
              {formatPaiseToInr(data.companyNetCashMovementPaise)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Quick Add BD Commission */}
      <DashboardCommissionCard
        projects={data.quickProjects}
        activeMembers={data.activeMembers}
        bdaExecutives={data.bdaExecutives}
      />

      {/* Recent Projects & Recent Transactions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <FolderKanban className="h-4 w-4 text-brand-accent" />
              Recent Projects
            </CardTitle>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-accent hover:underline"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentProjects.length === 0 ? (
              <p className="py-4 text-center text-xs text-text-muted">
                No projects yet.
              </p>
            ) : (
              data.recentProjects.map((p) => (
                <Link
                  key={p.publicId}
                  href={`/projects/${p.publicId}`}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 px-3.5 py-2.5 text-xs hover:border-brand-primary/40"
                >
                  <div>
                    <p className="font-semibold text-text-primary">{p.name}</p>
                    <p className="text-text-muted">{p.status}</p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="text-status-positive">
                      {formatPaiseToInr(p.receivedPaise)}
                    </p>
                    <p className="text-text-muted">
                      of {formatPaiseToInr(p.contractAmountPaise)}
                    </p>
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-brand-accent" />
              Recent Financial Transactions
            </CardTitle>
            <Link
              href="/company-finance"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-accent hover:underline"
            >
              Company Finance
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentTransactions.length === 0 ? (
              <p className="py-4 text-center text-xs text-text-muted">
                No transactions yet.
              </p>
            ) : (
              data.recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate font-medium text-text-primary">
                      {tx.description}
                    </p>
                    <p className="text-text-muted">
                      {tx.date} · {tx.category}
                      {tx.projectName ? ` · ${tx.projectName}` : ""}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-semibold shrink-0 ${
                      tx.direction === "INFLOW"
                        ? "text-status-positive"
                        : "text-status-danger"
                    }`}
                  >
                    {tx.direction === "INFLOW" ? "+" : "-"}
                    {formatPaiseToInr(tx.amountPaise)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
