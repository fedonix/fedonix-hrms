"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Search } from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import { REPORT_MODES, type ReportMode } from "@/lib/validators/company-finance";
import type { FinancialReportsDto } from "@/server/queries/reports";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";

export function FinancialReportsClient({
  data,
}: {
  data: FinancialReportsDto;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<ReportMode>(data.window.mode);
  const [month, setMonth] = useState(data.window.month);
  const [year, setYear] = useState(String(data.window.year));
  const [quarter, setQuarter] = useState(String(data.window.quarter));
  const [fromDate, setFromDate] = useState(data.window.fromDate);
  const [toDate, setToDate] = useState(data.window.toDate);

  function applyWindow(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    params.set("mode", mode);
    if (mode === "MONTHLY") params.set("month", month);
    else if (mode === "QUARTERLY") {
      params.set("year", year);
      params.set("quarter", quarter);
    } else if (mode === "YEARLY") {
      params.set("year", year);
    } else {
      params.set("fromDate", fromDate);
      params.set("toDate", toDate);
    }
    router.push(`/finance/reports?${params.toString()}`);
  }

  const { cashFlow, projectProfitability, salarySummary } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Reports"
        description="Strictly separated Cash Flow, Company Operating Expenses, Salary Accrual vs. Disbursement, and Contractual Project Profitability reports."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance", href: "/finance" },
          { label: "Reports" },
        ]}
        badge={
          <Badge tone="brand">
            <BarChart3 className="h-3 w-3" />
            {formatCalendarDate(data.window.fromDate)} —{" "}
            {formatCalendarDate(data.window.toDate)}
          </Badge>
        }
      />

      {/* Period Selector */}
      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={applyWindow}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="w-full sm:w-40">
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Period Mode
              </label>
              <Select
                value={mode}
                onChange={(e) => setMode(e.target.value as ReportMode)}
              >
                {REPORT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>

            {mode === "MONTHLY" && (
              <div className="w-full sm:w-44">
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Month
                </label>
                <Input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </div>
            )}

            {(mode === "QUARTERLY" || mode === "YEARLY") && (
              <div className="w-full sm:w-32">
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Year
                </label>
                <Input
                  type="number"
                  min={2000}
                  max={2100}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                />
              </div>
            )}

            {mode === "QUARTERLY" && (
              <div className="w-full sm:w-32">
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Quarter
                </label>
                <Select
                  value={quarter}
                  onChange={(e) => setQuarter(e.target.value)}
                >
                  <option value="1">Q1 (Jan–Mar)</option>
                  <option value="2">Q2 (Apr–Jun)</option>
                  <option value="3">Q3 (Jul–Sep)</option>
                  <option value="4">Q4 (Oct–Dec)</option>
                </Select>
              </div>
            )}

            {mode === "CUSTOM" && (
              <>
                <div className="w-full sm:w-40">
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    From Date
                  </label>
                  <Input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </div>
                <div className="w-full sm:w-40">
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    To Date
                  </label>
                  <Input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
              </>
            )}

            <Button type="submit" size="sm">
              <Search className="h-3.5 w-3.5" />
              Run Report
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Section 1: Actual Cash Flow Report (Cash Basis) */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>1. Actual Cash Flow Report</CardTitle>
              <CardDescription>
                Strict cash-basis movements posted in the selected window.
                Opening balances and internal transfers never inflate income or
                expenditure.
              </CardDescription>
            </div>
            <Badge tone="info">Cash Basis</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Period Opening Cash
              </p>
              <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-text-primary">
                {formatPaiseToInr(cashFlow.periodOpeningCashPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Total Cash Income
              </p>
              <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-status-positive">
                +{formatPaiseToInr(cashFlow.totalIncomePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Total Cash Expenditure
              </p>
              <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-status-danger">
                -{formatPaiseToInr(cashFlow.totalExpenditurePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Net Cash Flow / Closing Cash
              </p>
              <p
                className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${
                  cashFlow.netCashFlowPaise >= 0
                    ? "text-status-positive"
                    : "text-status-danger"
                }`}
              >
                {formatPaiseToInr(cashFlow.netCashFlowPaise)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-muted tabular-nums">
                Closing: {formatPaiseToInr(cashFlow.periodClosingCashPaise)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-4 text-xs space-y-2">
              <p className="font-semibold uppercase tracking-wider text-status-positive">
                Cash Inflows
              </p>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">Project Payment Receipts</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.projectReceiptsPaise)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">
                  Other Company Income & Vendor Refunds
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.otherIncomePaise)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-text-primary">
                <span>Total Cash Income</span>
                <span className="font-mono text-status-positive tabular-nums">
                  {formatPaiseToInr(cashFlow.totalIncomePaise)}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-4 text-xs space-y-2">
              <p className="font-semibold uppercase tracking-wider text-status-danger">
                Cash Outflows
              </p>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">Direct Project Expenses</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.projectExpensesPaise)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">
                  Company Operating Expenses
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.companyOperatingExpensesPaise)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">
                  Salary Disbursements Paid
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.salaryPaidPaise)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border-subtle pb-1.5">
                <span className="text-text-secondary">
                  Actual Client Refunds Paid
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaiseToInr(cashFlow.clientRefundsPaise)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-text-primary">
                <span>Total Cash Expenditure</span>
                <span className="font-mono text-status-danger tabular-nums">
                  {formatPaiseToInr(cashFlow.totalExpenditurePaise)}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Company Operating Expenses Breakdown & Section 3: Salary Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>2. Operating Expenses Breakdown</CardTitle>
            <CardDescription>
              Non-project, non-salary overhead grouped by category in this
              window.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {data.operatingExpensesByCategory.length === 0 ? (
              <p className="text-text-muted">
                No operating expenses recorded in this period.
              </p>
            ) : (
              data.operatingExpensesByCategory.map((row) => (
                <div
                  key={row.category}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/50 px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-semibold text-text-primary">
                      {row.category}
                    </p>
                    <p className="text-[11px] text-text-muted">
                      {row.entryCount} entr{row.entryCount === 1 ? "y" : "ies"}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-status-danger tabular-nums">
                    {formatPaiseToInr(row.totalPaise)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>3. Salary Accrual vs. Disbursement</CardTitle>
                <CardDescription>
                  Distinguishes accrued payroll liability from actual cash
                  payouts.
                </CardDescription>
              </div>
              <Badge tone="warning">Accrual & Cash</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-secondary">
                Accrued Gross Salary ({data.window.periodKeys.length} mo)
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {formatPaiseToInr(salarySummary.accruedGrossPaise)}
              </span>
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-secondary">Deductions Applied</span>
              <span className="font-mono font-semibold tabular-nums">
                -{formatPaiseToInr(salarySummary.deductionsPaise)}
              </span>
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="font-semibold text-text-primary">
                Net Salary Accrued (Payable)
              </span>
              <span className="font-mono font-bold tabular-nums">
                {formatPaiseToInr(salarySummary.accruedNetPayablePaise)}
              </span>
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-secondary">
                Paid Toward Accrued Periods
              </span>
              <span className="font-mono font-semibold text-status-positive tabular-nums">
                {formatPaiseToInr(salarySummary.paidTowardAccruedPeriodsPaise)}
              </span>
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="font-semibold text-status-warning">
                Remaining Unpaid Salary Liability
              </span>
              <span className="font-mono font-bold text-status-warning tabular-nums">
                {formatPaiseToInr(salarySummary.remainingSalaryPayablePaise)}
              </span>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-text-secondary">
                Actual Cash Salary Disbursed in Window (incl.{" "}
                {formatPaiseToInr(salarySummary.advancesDisbursedInWindowPaise)}{" "}
                adv. /{" "}
                {formatPaiseToInr(salarySummary.bonusesDisbursedInWindowPaise)}{" "}
                bonus)
              </span>
              <span className="font-mono font-bold text-status-danger tabular-nums">
                {formatPaiseToInr(
                  salarySummary.cashSalaryDisbursedInWindowPaise,
                )}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Section 4: Project Profitability Report (Accrual / Contractual — Phase 4 + Decision 4) */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>4. Project Profitability Report</CardTitle>
              <CardDescription>
                Contractual margin (Contract − Direct Project Expenses) kept
                strictly separate from company cash balance and company
                operating overhead.
              </CardDescription>
            </div>
            <Badge tone="brand">Accrual / Contractual</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Total Contracted
              </p>
              <p className="mt-1 font-mono text-base font-bold tabular-nums">
                {formatPaiseToInr(projectProfitability.totalContractPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Net Received (Gross − Refunds)
              </p>
              <p className="mt-1 font-mono text-base font-bold text-status-positive tabular-nums">
                {formatPaiseToInr(projectProfitability.totalNetReceivedPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Client Receivables
              </p>
              <p className="mt-1 font-mono text-base font-bold text-status-warning tabular-nums">
                {formatPaiseToInr(
                  projectProfitability.totalOutstandingReceivablesPaise,
                )}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Direct Project Expenses
              </p>
              <p className="mt-1 font-mono text-base font-bold text-status-danger tabular-nums">
                {formatPaiseToInr(projectProfitability.totalProjectExpensesPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-text-muted">
                Total Project Profit
              </p>
              <p className="mt-1 font-mono text-base font-bold text-brand-accent tabular-nums">
                {formatPaiseToInr(projectProfitability.totalProjectProfitPaise)}
              </p>
            </div>
          </div>

          {projectProfitability.projects.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-text-muted">
                    <th className="px-3 py-2.5 font-semibold uppercase tracking-wider">
                      Project
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                      Contract
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                      Net Received
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                      Outstanding
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                      Direct Exp.
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold uppercase tracking-wider">
                      Project Profit
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {projectProfitability.projects.map((p) => (
                    <tr key={p.projectPublicId} className="hover:bg-bg-elevated/40">
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/projects/${p.projectPublicId}/finance`}
                          className="font-semibold text-brand-accent hover:underline"
                        >
                          {p.projectCode} · {p.projectName}
                        </Link>
                        <p className="text-[11px] text-text-muted">
                          {p.clientName}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatPaiseToInr(p.contractAmountPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-status-positive tabular-nums">
                        {formatPaiseToInr(p.netReceivedPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-status-warning tabular-nums">
                        {formatPaiseToInr(p.outstandingAmountPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-status-danger tabular-nums">
                        {formatPaiseToInr(p.projectExpensesPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                        {formatPaiseToInr(p.projectProfitPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
