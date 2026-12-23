"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  Building2,
  Landmark,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { formatCalendarDate, formatSalaryPeriod } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import {
  FINANCIAL_ACCOUNT_TYPE_LABELS,
  LEDGER_SOURCE_TYPE_LABELS,
} from "@/lib/validators/company-finance";
import type { CompanyFinanceDashboardDto } from "@/server/queries/company-finance";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";

export function CompanyFinanceDashboardClient({
  data,
}: {
  data: CompanyFinanceDashboardDto;
}) {
  const router = useRouter();
  const { cashPosition, monthlyCashFlow, salaryLiability } = data;
  const netPositive = monthlyCashFlow.netCashFlowPaise >= 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company Finance"
        description="Authoritative company-wide cash position, account balances, monthly cash flow, and unpaid salary obligations."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance" },
        ]}
        badge={
          <Badge tone="brand">
            <Landmark className="h-3 w-3" />
            Cash & Accrual Separated
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-input px-2.5 py-1.5 text-xs text-text-secondary">
              <span className="text-text-muted">Month</span>
              <input
                type="month"
                value={data.selectedMonth}
                onChange={(e) => {
                  if (e.target.value) {
                    router.push(`/finance?month=${e.target.value}`);
                  }
                }}
                className="bg-transparent font-mono text-xs text-text-primary focus:outline-none"
              />
            </label>
            <Link
              href="/finance/cash-register"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-white shadow-[var(--shadow-brand-glow)] transition-colors hover:bg-brand-hover"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Cash Register
            </Link>
          </div>
        }
      />

      {/* Alerts for Unconfigured Opening Balance or Unassigned Historical Rows */}
      {(!data.hasAnyOpeningBalanceConfigured || data.unassignedEntryCount > 0) && (
        <div className="space-y-2.5">
          {!data.hasAnyOpeningBalanceConfigured && (
            <div className="flex flex-col gap-2 rounded-xl border border-status-warning/35 bg-status-warning-bg px-4 py-3 text-xs text-status-warning sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Opening Balance Not Yet Configured
                  </p>
                  <p className="mt-0.5 opacity-90">
                    An unconfigured opening balance does not mean the company
                    has ₹0.00 cash. Set your initial Bank and Cash Drawer
                    opening balances (including ₹0.00 if genuinely zero) inside
                    the Cash Register.
                  </p>
                </div>
              </div>
              <Link
                href="/finance/cash-register"
                className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-status-warning/40 bg-bg-surface/60 px-3 text-xs font-medium text-status-warning hover:bg-bg-surface"
              >
                Configure Opening Balance
              </Link>
            </div>
          )}

          {data.unassignedEntryCount > 0 && (
            <div className="flex flex-col gap-2 rounded-xl border border-status-info/35 bg-status-info-bg px-4 py-3 text-xs text-status-info sm:flex-row sm:items-center sm:justify-between">
              <p>
                <strong>{data.unassignedEntryCount}</strong> historical Phase 4
                ledger movement(s) have an unassigned account awaiting
                reconciliation.
              </p>
              <Link
                href="/finance/cash-register?accountPublicId=UNASSIGNED"
                className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-lg border border-status-info/40 bg-bg-surface/60 px-3 text-xs font-medium text-status-info hover:bg-bg-surface"
              >
                Reconcile Accounts
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Row 1 — Current Cash Position (Cash Basis) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Current Company Cash Position (All-Time Cash Basis)
          </h2>
          <Badge tone="info">Includes Opening Balance</Badge>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Consolidated Balance
                </span>
                <Landmark className="h-4 w-4 text-brand-accent" />
              </div>
              <p
                className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                  cashPosition.consolidatedBalancePaise >= 0
                    ? "text-text-primary"
                    : "text-status-danger"
                }`}
              >
                {formatPaiseToInr(cashPosition.consolidatedBalancePaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Opening baseline:{" "}
                <span className="font-mono text-text-secondary tabular-nums">
                  {data.hasAnyOpeningBalanceConfigured
                    ? formatPaiseToInr(cashPosition.openingBalancePaise)
                    : "Unconfigured"}
                </span>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Bank & UPI Balance
                </span>
                <Building2 className="h-4 w-4 text-status-info" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-info">
                {formatPaiseToInr(
                  cashPosition.bankBalancePaise + cashPosition.upiBalancePaise,
                )}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Bank: {formatPaiseToInr(cashPosition.bankBalancePaise)}
                {cashPosition.upiBalancePaise !== 0
                  ? ` · UPI: ${formatPaiseToInr(cashPosition.upiBalancePaise)}`
                  : ""}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Physical Cash Balance
                </span>
                <Banknote className="h-4 w-4 text-status-positive" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-positive">
                {formatPaiseToInr(cashPosition.cashBalancePaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Company Cash Drawer & cash accounts
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Unpaid Salary Liability
                </span>
                <Wallet className="h-4 w-4 text-status-warning" />
              </div>
              <p
                className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                  salaryLiability.totalRemainingPayablePaise > 0
                    ? "text-status-warning"
                    : "text-status-positive"
                }`}
              >
                {formatPaiseToInr(salaryLiability.totalRemainingPayablePaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Accrual liability only · Not deducted from cash until paid
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Row 2 — Selected Month Cash Flow */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Cash Flow · {formatSalaryPeriod(data.selectedMonth)}
          </h2>
          <span className="text-xs text-text-muted">
            Excludes opening balances, unpaid contracts, unpaid salaries &
            internal transfers
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Monthly Cash Income
                </span>
                <ArrowDownLeft className="h-4 w-4 text-status-positive" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-positive">
                {formatPaiseToInr(monthlyCashFlow.totalIncomePaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Projects: {formatPaiseToInr(monthlyCashFlow.projectReceiptsPaise)} ·
                Other: {formatPaiseToInr(monthlyCashFlow.otherIncomePaise)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Monthly Expenditure
                </span>
                <ArrowUpRight className="h-4 w-4 text-status-danger" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-danger">
                {formatPaiseToInr(monthlyCashFlow.totalExpenditurePaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Proj: {formatPaiseToInr(monthlyCashFlow.projectExpensesPaise)} ·
                Ops:{" "}
                {formatPaiseToInr(monthlyCashFlow.companyOperatingExpensesPaise)} ·
                Sal: {formatPaiseToInr(monthlyCashFlow.salaryPaidPaise)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Net Monthly Cash Flow
                </span>
                <TrendingUp
                  className={`h-4 w-4 ${
                    netPositive ? "text-status-positive" : "text-status-danger"
                  }`}
                />
              </div>
              <p
                className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                  netPositive ? "text-status-positive" : "text-status-danger"
                }`}
              >
                {formatPaiseToInr(monthlyCashFlow.netCashFlowPaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Income minus actual cash expenditure
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                  Month Salary Accrued
                </span>
                <Receipt className="h-4 w-4 text-brand-accent" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
                {formatPaiseToInr(salaryLiability.monthAccruedPaise)}
              </p>
              <p className="mt-1.5 text-xs text-text-muted">
                Remaining unpaid for {formatSalaryPeriod(data.selectedMonth)}:{" "}
                <span className="font-mono text-status-warning tabular-nums">
                  {formatPaiseToInr(salaryLiability.monthRemainingPayablePaise)}
                </span>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Quick Finance Navigation + Accounts Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Cash & Bank Accounts</CardTitle>
                <CardDescription>
                  Account-wise live balances computed dynamically from the
                  immutable ledger.
                </CardDescription>
              </div>
              <Link
                href="/finance/cash-register"
                className="text-xs font-medium text-brand-accent hover:underline"
              >
                Manage Accounts →
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.accounts.map((acc) => (
              <div
                key={acc.publicId}
                className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-text-primary">
                      {acc.name}
                    </span>
                    <span className="font-mono text-[11px] text-text-muted">
                      {acc.accountCode}
                    </span>
                    <Badge tone={acc.accountType === "CASH" ? "positive" : "info"}>
                      {FINANCIAL_ACCOUNT_TYPE_LABELS[acc.accountType]}
                    </Badge>
                    {acc.status === "ARCHIVED" && (
                      <Badge tone="neutral">Archived</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    {acc.hasOpeningBalance
                      ? `Opening: ${formatPaiseToInr(acc.openingBalancePaise)} (eff. ${formatCalendarDate(acc.openingBalanceDate)})`
                      : "Opening balance not yet configured"}{" "}
                    · {acc.transactionCount} ledger entries
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p
                    className={`font-mono text-base font-bold tabular-nums ${
                      acc.currentBalancePaise >= 0
                        ? "text-text-primary"
                        : "text-status-danger"
                    }`}
                  >
                    {formatPaiseToInr(acc.currentBalancePaise)}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Finance Workflows</CardTitle>
            <CardDescription>
              Direct shortcuts across Company Finance and Payroll.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {[
              {
                href: "/finance/company-expenses",
                label: "Company Operating Expenses",
                sub: "Rent, utilities, software, overhead",
              },
              {
                href: "/finance/income",
                label: "Other Company Income",
                sub: "Non-project receipts & vendor refunds",
              },
              {
                href: "/finance/cash-register",
                label: "Daily Cash Register",
                sub: "Ledger, opening balance & transfers",
              },
              {
                href: "/finance/salaries",
                label: "Salary Management",
                sub: "Monthly accrual, payouts & advances",
              },
              {
                href: "/finance/reports",
                label: "Financial Reports",
                sub: "Cash flow, profitability & expenses",
              },
              {
                href: "/employees",
                label: "Employee Directory",
                sub: "Staff profiles & salary revisions",
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 px-3.5 py-2.5 transition-colors hover:border-brand-primary/50 hover:bg-bg-elevated/50"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-text-primary group-hover:text-brand-accent">
                    {item.label}
                  </p>
                  <p className="truncate text-[11px] text-text-muted">
                    {item.sub}
                  </p>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-text-muted group-hover:text-brand-accent" />
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Recent Company Ledger Movements */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Recent Cash Register Movements</CardTitle>
              <CardDescription>
                Latest immutable cash and bank entries across all financial
                sources.
              </CardDescription>
            </div>
            <Link
              href="/finance/cash-register"
              className="text-xs font-medium text-brand-accent hover:underline"
            >
              Open Full Cash Register →
            </Link>
          </div>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.recentEntries.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<BookOpen className="h-5 w-5" />}
                title="No cash register entries yet"
                description="Record an opening balance, project payment, operating expense, or salary payout to start building the company ledger."
              />
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-text-muted">
                      <th className="px-3 py-2.5 font-semibold uppercase tracking-wider">
                        Code & Date
                      </th>
                      <th className="px-3 py-2.5 font-semibold uppercase tracking-wider">
                        Source
                      </th>
                      <th className="px-3 py-2.5 font-semibold uppercase tracking-wider">
                        Account
                      </th>
                      <th className="px-3 py-2.5 font-semibold uppercase tracking-wider">
                        Description
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.recentEntries.map((entry) => (
                      <tr
                        key={entry.publicId}
                        className="hover:bg-bg-elevated/40 transition-colors"
                      >
                        <td className="whitespace-nowrap px-3 py-3">
                          <p className="font-mono font-semibold text-brand-accent">
                            {entry.entryCode}
                          </p>
                          <p className="font-mono text-[11px] text-text-muted tabular-nums">
                            {formatCalendarDate(entry.entryDate)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              tone={
                                entry.entryRole.includes("REVERSAL")
                                  ? "warning"
                                  : entry.sourceType === "ACCOUNT_TRANSFER"
                                    ? "neutral"
                                    : "brand"
                              }
                            >
                              {LEDGER_SOURCE_TYPE_LABELS[entry.sourceType]}
                            </Badge>
                            {entry.entryRole !== "PRIMARY" && (
                              <Badge tone="neutral">{entry.entryRole}</Badge>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-text-secondary">
                          {entry.accountName ?? (
                            <Badge tone="warning">Unassigned Historical</Badge>
                          )}
                        </td>
                        <td className="max-w-[320px] truncate px-3 py-3 text-text-primary">
                          {entry.description}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums">
                          <span
                            className={
                              entry.signedAmountPaise >= 0
                                ? "text-status-positive"
                                : "text-status-danger"
                            }
                          >
                            {entry.signedAmountPaise >= 0 ? "+" : ""}
                            {formatPaiseToInr(entry.signedAmountPaise)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border-subtle md:hidden">
                {data.recentEntries.map((entry) => (
                  <div key={entry.publicId} className="space-y-1.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-brand-accent">
                          {entry.entryCode}
                        </span>
                        <span className="ml-2 font-mono text-[11px] text-text-muted">
                          {formatCalendarDate(entry.entryDate)}
                        </span>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          entry.signedAmountPaise >= 0
                            ? "text-status-positive"
                            : "text-status-danger"
                        }`}
                      >
                        {entry.signedAmountPaise >= 0 ? "+" : ""}
                        {formatPaiseToInr(entry.signedAmountPaise)}
                      </span>
                    </div>
                    <p className="text-text-primary">{entry.description}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                      <Badge tone="brand">
                        {LEDGER_SOURCE_TYPE_LABELS[entry.sourceType]}
                      </Badge>
                      <span>{entry.accountName ?? "Unassigned Historical"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
