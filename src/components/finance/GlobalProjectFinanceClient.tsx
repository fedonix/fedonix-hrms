"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Clock,
  FileSpreadsheet,
  IndianRupee,
  RotateCcw,
  Search,
  TrendingUp,
} from "lucide-react";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/constants/enums";
import { formatPaiseToInr } from "@/lib/money";
import {
  PROJECT_FINANCE_BALANCE_FILTERS,
  type ProjectFinanceBalanceFilter,
} from "@/lib/validators/finance";
import {
  PROJECT_STATUS_LABELS,
  type ProjectArchiveFilter,
} from "@/lib/validators/projects";
import type { ClientOptionDto } from "@/server/queries/clients";
import type { GlobalProjectFinanceResult } from "@/server/queries/finance";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { ProjectStatusBadge } from "@/components/ui/ProjectStatusBadge";
import { Select } from "@/components/ui/Select";

const BALANCE_FILTER_LABELS: Record<ProjectFinanceBalanceFilter, string> = {
  ALL: "All Balances",
  OUTSTANDING: "Has Outstanding Balance",
  FULLY_PAID: "Fully Settled",
  NEGATIVE_CASH: "Negative Project Cash",
  NO_CONTRACT: "Contract Not Set (₹0)",
};

export function GlobalProjectFinanceClient({
  data,
  filters,
  clientOptions,
}: {
  data: GlobalProjectFinanceResult;
  filters: {
    q: string;
    status: "ALL" | ProjectStatus;
    archive: ProjectArchiveFilter;
    clientPublicId: string;
    balance: ProjectFinanceBalanceFilter;
  };
  clientOptions: ClientOptionDto[];
}) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(filters.q);

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "ALL" ||
    filters.archive !== "ACTIVE" ||
    Boolean(filters.clientPublicId) ||
    filters.balance !== "ALL";

  function pushFilters(next: Partial<typeof filters> & { page?: number }) {
    const merged = {
      q: next.q ?? filters.q,
      status: next.status ?? filters.status,
      archive: next.archive ?? filters.archive,
      clientPublicId: next.clientPublicId ?? filters.clientPublicId,
      balance: next.balance ?? filters.balance,
      page: next.page ?? 1,
    };

    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ALL") params.set("status", merged.status);
    if (merged.archive !== "ACTIVE") params.set("archive", merged.archive);
    if (merged.clientPublicId) {
      params.set("clientPublicId", merged.clientPublicId);
    }
    if (merged.balance !== "ALL") params.set("balance", merged.balance);
    if (merged.page > 1) params.set("page", String(merged.page));

    const qs = params.toString();
    router.push(qs ? `/finance/projects?${qs}` : "/finance/projects");
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleResetFilters() {
    setSearchInput("");
    router.push("/finance/projects");
  }

  const { totals } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Project Finance"
        description="Cross-project financial performance across all FEDONIX projects. Available Project Cash and Project Profit are calculated separately from exact integer-paise ledgers."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Project Finance" },
        ]}
        badge={
          <Badge tone="brand">
            <IndianRupee className="h-3 w-3" />
            {totals.projectCount}{" "}
            {totals.projectCount === 1 ? "Project" : "Projects"}
          </Badge>
        }
        actions={
          <Link
            href="/projects"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
          >
            All Projects
          </Link>
        }
      />

      {/* Aggregate KPI Strip (6 Canonical Indicators) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Total Contracted
              </span>
              <FileSpreadsheet className="h-4 w-4 text-brand-accent" />
            </div>
            <p className="mt-2 font-mono text-xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(totals.totalContractPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Across {totals.projectCount} matching{" "}
              {totals.projectCount === 1 ? "project" : "projects"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Total Received
              </span>
              <ArrowDownLeft className="h-4 w-4 text-status-positive" />
            </div>
            <p className="mt-2 font-mono text-xl font-bold tabular-nums text-status-positive">
              {formatPaiseToInr(totals.totalReceivedPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Active non-voided client payments
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Total Outstanding
              </span>
              <Clock className="h-4 w-4 text-status-warning" />
            </div>
            <p
              className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                totals.totalOutstandingPaise > 0
                  ? "text-status-warning"
                  : "text-status-positive"
              }`}
            >
              {formatPaiseToInr(totals.totalOutstandingPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Sum of per-project receivables
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Direct Project Expenses
              </span>
              <ArrowUpRight className="h-4 w-4 text-status-danger" />
            </div>
            <p className="mt-2 font-mono text-xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(totals.totalProjectExpensesPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Direct project costs only (excludes company overhead)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Available Project Cash
                </span>
                <Badge tone="info">Cash</Badge>
              </div>
              <Banknote
                className={`h-4 w-4 ${
                  totals.totalAvailableProjectCashPaise >= 0
                    ? "text-status-info"
                    : "text-status-danger"
                }`}
              />
            </div>
            <p
              className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                totals.totalAvailableProjectCashPaise >= 0
                  ? "text-status-info"
                  : "text-status-danger"
              }`}
            >
              {formatPaiseToInr(totals.totalAvailableProjectCashPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Received minus direct project expenses
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Gross Project Profit
                </span>
                <Badge tone="brand">Margin</Badge>
              </div>
              <TrendingUp
                className={`h-4 w-4 ${
                  totals.totalProjectProfitPaise >= 0
                    ? "text-status-positive"
                    : "text-status-danger"
                }`}
              />
            </div>
            <p
              className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                totals.totalProjectProfitPaise >= 0
                  ? "text-status-positive"
                  : "text-status-danger"
              }`}
            >
              {formatPaiseToInr(totals.totalProjectProfitPaise)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Contracted minus direct project expenses
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters Toolbar */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-1 flex-col gap-2 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by project code, project name, or client..."
                  className="pl-9"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">
                Search
              </Button>
            </form>

            {/* Archive Segment */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["ACTIVE", `Active (${data.counts.active})`],
                  ["ARCHIVED", `Archived (${data.counts.archived})`],
                  ["ALL", "All"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => pushFilters({ archive: val, page: 1 })}
                  className={`min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                    filters.archive === val
                      ? "border-brand-primary/50 bg-brand-muted text-text-primary"
                      : "border-border-subtle bg-bg-canvas/60 text-text-muted hover:text-text-primary"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              aria-label="Filter by project status"
              value={filters.status}
              onChange={(e) =>
                pushFilters({
                  status: e.target.value as "ALL" | ProjectStatus,
                  page: 1,
                })
              }
            >
              <option value="ALL">All Lifecycle Statuses</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by client"
              value={filters.clientPublicId}
              onChange={(e) =>
                pushFilters({ clientPublicId: e.target.value, page: 1 })
              }
            >
              <option value="">All Clients</option>
              {clientOptions.map((c) => (
                <option key={c.publicId} value={c.publicId}>
                  {c.clientCode} — {c.displayName}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by financial balance"
              value={filters.balance}
              onChange={(e) =>
                pushFilters({
                  balance: e.target.value as ProjectFinanceBalanceFilter,
                  page: 1,
                })
              }
            >
              {PROJECT_FINANCE_BALANCE_FILTERS.map((b) => (
                <option key={b} value={b}>
                  {BALANCE_FILTER_LABELS[b]}
                </option>
              ))}
            </Select>

            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleResetFilters}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Project Finance Directory */}
      <Card>
        {data.items.length === 0 ? (
          <CardContent className="p-5">
            <EmptyState
              icon={<IndianRupee className="h-5 w-5" />}
              title={
                hasActiveFilters
                  ? "No projects match these finance filters"
                  : "No projects available yet"
              }
              description={
                hasActiveFilters
                  ? "Try clearing or broadening your search, client, status, or balance filters."
                  : "Create a client and project first to track contract amounts, payments, expenses, cash, and profit."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleResetFilters}
                  >
                    Reset Filters
                  </Button>
                ) : (
                  <Link
                    href="/projects"
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-brand-primary px-4 text-xs font-medium text-white hover:bg-brand-hover transition-colors"
                  >
                    Go to Projects
                  </Link>
                )
              }
            />
          </CardContent>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-text-muted">
                    <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                      Project & Client
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Contract
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Received
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Outstanding
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Expenses
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Available Cash
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Project Profit
                    </th>
                    <th className="px-4 py-3 text-right font-semibold uppercase tracking-wider">
                      Workspace
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.items.map((row) => (
                    <tr
                      key={row.projectPublicId}
                      className="transition-colors hover:bg-bg-elevated/40"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/projects/${row.projectPublicId}/finance`}
                            className="font-mono font-semibold text-brand-accent hover:underline"
                          >
                            {row.projectCode}
                          </Link>
                          <ProjectStatusBadge status={row.status} />
                          {row.isArchived && (
                            <Badge tone="warning">Archived</Badge>
                          )}
                        </div>
                        <Link
                          href={`/projects/${row.projectPublicId}/finance`}
                          className="mt-1 block text-sm font-medium text-text-primary hover:text-brand-accent transition-colors"
                        >
                          {row.projectName}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-text-muted">
                          {row.client.displayName} ({row.client.clientCode})
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-medium tabular-nums text-text-primary align-top">
                        {formatPaiseToInr(row.summary.contractAmountPaise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-medium tabular-nums text-status-positive align-top">
                        <div>
                          {formatPaiseToInr(row.summary.totalReceivedPaise)}
                        </div>
                        <div className="text-[10px] text-text-muted">
                          {row.summary.activePaymentCount} pay
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3.5 text-right font-mono font-medium tabular-nums align-top ${
                          row.summary.outstandingAmountPaise > 0
                            ? "text-status-warning"
                            : "text-text-muted"
                        }`}
                      >
                        {formatPaiseToInr(row.summary.outstandingAmountPaise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-medium tabular-nums text-text-secondary align-top">
                        <div>
                          {formatPaiseToInr(row.summary.projectExpensesPaise)}
                        </div>
                        <div className="text-[10px] text-text-muted">
                          {row.summary.activeExpenseCount} exp
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3.5 text-right font-mono font-semibold tabular-nums align-top ${
                          row.summary.availableProjectCashPaise >= 0
                            ? "text-status-info"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(
                          row.summary.availableProjectCashPaise,
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3.5 text-right font-mono font-semibold tabular-nums align-top ${
                          row.summary.projectProfitPaise >= 0
                            ? "text-status-positive"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(row.summary.projectProfitPaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                        <Link
                          href={`/projects/${row.projectPublicId}/finance`}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-secondary transition-colors hover:border-brand-primary/50 hover:text-text-primary"
                        >
                          Open Ledger
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Stacked Cards */}
            <div className="divide-y divide-border-subtle lg:hidden">
              {data.items.map((row) => (
                <div key={row.projectPublicId} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-brand-accent">
                          {row.projectCode}
                        </span>
                        <ProjectStatusBadge status={row.status} />
                        {row.isArchived && (
                          <Badge tone="warning">Archived</Badge>
                        )}
                      </div>
                      <Link
                        href={`/projects/${row.projectPublicId}/finance`}
                        className="mt-1 block text-sm font-semibold text-text-primary hover:text-brand-accent"
                      >
                        {row.projectName}
                      </Link>
                      <p className="text-xs text-text-muted">
                        {row.client.displayName} ({row.client.clientCode})
                      </p>
                    </div>
                    <Link
                      href={`/projects/${row.projectPublicId}/finance`}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary"
                    >
                      Open
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border-subtle bg-bg-canvas/50 p-3 text-xs sm:grid-cols-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Contract
                      </p>
                      <p className="mt-0.5 font-mono font-semibold tabular-nums text-text-primary">
                        {formatPaiseToInr(row.summary.contractAmountPaise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Received
                      </p>
                      <p className="mt-0.5 font-mono font-semibold tabular-nums text-status-positive">
                        {formatPaiseToInr(row.summary.totalReceivedPaise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Outstanding
                      </p>
                      <p
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          row.summary.outstandingAmountPaise > 0
                            ? "text-status-warning"
                            : "text-text-muted"
                        }`}
                      >
                        {formatPaiseToInr(row.summary.outstandingAmountPaise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Expenses
                      </p>
                      <p className="mt-0.5 font-mono font-semibold tabular-nums text-text-secondary">
                        {formatPaiseToInr(row.summary.projectExpensesPaise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Available Cash
                      </p>
                      <p
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          row.summary.availableProjectCashPaise >= 0
                            ? "text-status-info"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(
                          row.summary.availableProjectCashPaise,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-muted">
                        Project Profit
                      </p>
                      <p
                        className={`mt-0.5 font-mono font-semibold tabular-nums ${
                          row.summary.projectProfitPaise >= 0
                            ? "text-status-positive"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(row.summary.projectProfitPaise)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              totalItems={data.total}
              pageSize={data.pageSize}
              onPageChange={(nextPage) => pushFilters({ page: nextPage })}
            />
          </>
        )}
      </Card>
    </div>
  );
}
