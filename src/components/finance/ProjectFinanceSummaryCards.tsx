"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Clock,
  FileSpreadsheet,
  Pencil,
  TrendingUp,
} from "lucide-react";
import { formatPaiseToInr, type ProjectFinanceSummary } from "@/lib/money";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";

export function ProjectFinanceSummaryCards({
  summary,
  isArchived,
  onEditContract,
}: {
  summary: ProjectFinanceSummary;
  isArchived: boolean;
  onEditContract: () => void;
}) {
  const cashPositive = summary.availableProjectCashPaise >= 0;
  const profitPositive = summary.projectProfitPaise >= 0;
  const fullyPaid =
    summary.contractAmountPaise > 0 && summary.outstandingAmountPaise === 0;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {/* 1. Contract Amount */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Contract Amount
            </span>
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-brand-accent" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
            {formatPaiseToInr(summary.contractAmountPaise)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-muted">
              Agreed project contract value
            </span>
            {!isArchived && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={onEditContract}
              >
                <Pencil className="h-3 w-3" />
                {summary.contractAmountPaise === 0 ? "Set Value" : "Edit"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 2. Net Received (Gross Receipts - Client Refunds) */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Net Received
            </span>
            <ArrowDownLeft className="h-4 w-4 shrink-0 text-status-positive" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-status-positive">
            {formatPaiseToInr(summary.netReceivedPaise)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <span>
              Gross:{" "}
              <span className="font-mono text-text-secondary tabular-nums">
                {formatPaiseToInr(summary.grossReceivedPaise)}
              </span>{" "}
              ({summary.activePaymentCount})
            </span>
            {summary.totalRefundedPaise > 0 && (
              <Badge tone="danger">
                Refunds: -{formatPaiseToInr(summary.totalRefundedPaise)}
              </Badge>
            )}
            {summary.overpaidAmountPaise > 0 && (
              <Badge tone="info">
                +{formatPaiseToInr(summary.overpaidAmountPaise)} over contract
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 3. Outstanding Amount */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Outstanding Amount
            </span>
            <Clock
              className={`h-4 w-4 shrink-0 ${
                summary.outstandingAmountPaise > 0
                  ? "text-status-warning"
                  : fullyPaid
                    ? "text-status-positive"
                    : "text-text-muted"
              }`}
            />
          </div>
          <p
            className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
              summary.outstandingAmountPaise > 0
                ? "text-status-warning"
                : fullyPaid
                  ? "text-status-positive"
                  : "text-text-primary"
            }`}
          >
            {formatPaiseToInr(summary.outstandingAmountPaise)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-text-muted">
              Receivable balance (max 0)
            </span>
            {fullyPaid && <Badge tone="positive">Settled</Badge>}
          </div>
        </CardContent>
      </Card>

      {/* 4. Project Expenses */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Project Expenses
            </span>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-status-danger" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-text-primary">
            {formatPaiseToInr(summary.projectExpensesPaise)}
          </p>
          <p className="mt-2.5 text-xs text-text-muted">
            {summary.activeExpenseCount} active direct{" "}
            {summary.activeExpenseCount === 1 ? "expense" : "expenses"} (excludes
            company overhead)
          </p>
        </CardContent>
      </Card>

      {/* 5. Available Project Cash (Cash-Basis) */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                Available Project Cash
              </span>
              <Badge tone="info">Cash Basis</Badge>
            </div>
            <Banknote
              className={`h-4 w-4 shrink-0 ${
                cashPositive ? "text-status-info" : "text-status-danger"
              }`}
            />
          </div>
          <p
            className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
              cashPositive ? "text-status-info" : "text-status-danger"
            }`}
          >
            {formatPaiseToInr(summary.availableProjectCashPaise)}
          </p>
          <p className="mt-2.5 text-xs text-text-muted">
            Net Received minus Project Expenses (funds on hand)
          </p>
        </CardContent>
      </Card>

      {/* 6. Project Profit (Contractual Margin) */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                Project Profit
              </span>
              <Badge tone="brand">Contract Margin</Badge>
            </div>
            <TrendingUp
              className={`h-4 w-4 shrink-0 ${
                profitPositive ? "text-status-positive" : "text-status-danger"
              }`}
            />
          </div>
          <p
            className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
              profitPositive ? "text-status-positive" : "text-status-danger"
            }`}
          >
            {formatPaiseToInr(summary.projectProfitPaise)}
          </p>
          <p className="mt-2.5 text-xs text-text-muted">
            Contract Amount minus Project Expenses (distinct from cash)
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
