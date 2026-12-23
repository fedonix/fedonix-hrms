"use client";

import { useState } from "react";
import { Ban, Plus, Wallet } from "lucide-react";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import type { ProjectExpenseDto } from "@/server/queries/finance";
import { ReceiptTriggerButton } from "@/components/attachments/ReceiptAttachmentsModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";

export function ProjectExpensesSection({
  expenses,
  activeTotalPaise,
  voidedCount,
  isArchived,
  onAddExpense,
  onVoidExpense,
  onOpenReceipts,
}: {
  expenses: ProjectExpenseDto[];
  activeTotalPaise: number;
  voidedCount: number;
  isArchived: boolean;
  onAddExpense: () => void;
  onVoidExpense: (expense: ProjectExpenseDto) => void;
  onOpenReceipts?: (expense: ProjectExpenseDto) => void;
}) {
  const [showVoided, setShowVoided] = useState(true);

  const visibleExpenses = showVoided
    ? expenses
    : expenses.filter((e) => !e.isVoided);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Project Expense History</CardTitle>
              <Badge tone="warning">
                Active: {formatPaiseToInr(activeTotalPaise)}
              </Badge>
              {voidedCount > 0 && (
                <Badge tone="neutral">{voidedCount} voided</Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              Direct project-only expenses (domains, hosting, licenses,
              subcontractors). Strictly isolated from company operating
              expenses.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {voidedCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowVoided((prev) => !prev)}
              >
                {showVoided ? "Hide Voided" : `Show Voided (${voidedCount})`}
              </Button>
            )}
            {!isArchived && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={onAddExpense}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0 sm:p-5">
        {visibleExpenses.length === 0 ? (
          <div className="p-5 sm:p-0">
            <EmptyState
              icon={<Wallet className="h-5 w-5" />}
              title={
                expenses.length === 0
                  ? "No project expenses recorded yet"
                  : "No active project expenses"
              }
              description={
                expenses.length === 0
                  ? "Record direct project costs such as domains, hosting, paid themes, plugins, APIs, or freelance contractors to track true project profit and cash."
                  : "All recorded expenses for this project have been voided. Toggle 'Show Voided' to inspect historical entries."
              }
              action={
                !isArchived ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={onAddExpense}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Record First Expense
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-text-muted">
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Code & Date
                    </th>
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Category & Method
                    </th>
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Description & Vendor
                    </th>
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Recorded By
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Amount
                    </th>
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {visibleExpenses.map((expense) => (
                    <tr
                      key={expense.publicId}
                      className={`transition-colors ${
                        expense.isVoided
                          ? "bg-bg-canvas/40 opacity-70"
                          : "hover:bg-bg-elevated/40"
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <p className="font-mono font-semibold text-brand-accent">
                          {expense.expenseCode}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-text-muted tabular-nums">
                          {formatCalendarDate(expense.expenseDate)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone="neutral">{expense.category}</Badge>
                          <span className="text-[11px] text-text-muted">
                            {PAYMENT_METHOD_LABELS[expense.paymentMethod]}
                          </span>
                        </div>
                      </td>
                      <td className="max-w-[280px] px-3 py-3.5 align-top">
                        <p className="text-text-primary leading-relaxed">
                          {expense.description}
                        </p>
                        {expense.vendorName && (
                          <p className="mt-0.5 text-[11px] text-text-secondary">
                            Paid to: {expense.vendorName}
                          </p>
                        )}
                        {expense.referenceNumber && (
                          <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                            Ref: {expense.referenceNumber}
                          </p>
                        )}
                        {expense.notes && (
                          <p className="mt-1 text-[11px] text-text-muted whitespace-pre-wrap">
                            {expense.notes}
                          </p>
                        )}
                        {expense.isVoided && expense.voidReason && (
                          <p className="mt-1.5 rounded border border-status-danger/30 bg-status-danger-bg px-2 py-1 text-[11px] text-status-danger">
                            Void reason: {expense.voidReason}
                            {expense.voidedBy
                              ? ` · by @${expense.voidedBy.username}`
                              : ""}
                            {expense.voidedAt
                              ? ` (${formatIstDateTime(expense.voidedAt)})`
                              : ""}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <p className="font-mono text-text-secondary">
                          {expense.recordedBy
                            ? `@${expense.recordedBy.username}`
                            : "—"}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-text-muted tabular-nums">
                          {formatIstDateTime(expense.createdAt)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            expense.isVoided
                              ? "text-text-muted line-through"
                              : "text-text-primary"
                          }`}
                        >
                          {formatPaiseToInr(expense.amountPaise)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        {expense.isVoided ? (
                          <Badge tone="danger">Voided</Badge>
                        ) : (
                          <Badge tone="positive">Active</Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          {onOpenReceipts && (
                            <ReceiptTriggerButton
                              count={
                                expense.attachmentCount +
                                (expense.receiptUrl ? 1 : 0)
                              }
                              compact
                              onClick={() => onOpenReceipts(expense)}
                            />
                          )}
                          {!expense.isVoided && !isArchived && (
                            <Button
                              type="button"
                              size="sm"
                              variant="danger"
                              onClick={() => onVoidExpense(expense)}
                            >
                              <Ban className="h-3 w-3" />
                              Void
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="divide-y divide-border-subtle md:hidden">
              {visibleExpenses.map((expense) => (
                <div
                  key={expense.publicId}
                  className={`space-y-2.5 p-4 ${
                    expense.isVoided ? "bg-bg-canvas/40 opacity-75" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-brand-accent">
                          {expense.expenseCode}
                        </span>
                        <Badge tone="neutral">{expense.category}</Badge>
                        {expense.isVoided ? (
                          <Badge tone="danger">Voided</Badge>
                        ) : (
                          <Badge tone="positive">Active</Badge>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-text-muted tabular-nums">
                        {formatCalendarDate(expense.expenseDate)} ·{" "}
                        {PAYMENT_METHOD_LABELS[expense.paymentMethod]}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        expense.isVoided
                          ? "text-text-muted line-through"
                          : "text-text-primary"
                      }`}
                    >
                      {formatPaiseToInr(expense.amountPaise)}
                    </span>
                  </div>

                  <p className="text-xs text-text-primary leading-relaxed">
                    {expense.description}
                  </p>

                  {expense.vendorName && (
                    <p className="text-[11px] text-text-secondary">
                      Paid to: {expense.vendorName}
                    </p>
                  )}

                  {expense.referenceNumber && (
                    <p className="font-mono text-[11px] text-text-muted">
                      Ref: {expense.referenceNumber}
                    </p>
                  )}

                  {expense.notes && (
                    <p className="text-[11px] text-text-muted whitespace-pre-wrap">
                      {expense.notes}
                    </p>
                  )}

                  {expense.isVoided && expense.voidReason && (
                    <div className="rounded-lg border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-[11px] text-status-danger">
                      <p className="font-medium">Voided: {expense.voidReason}</p>
                      <p className="mt-0.5 opacity-85">
                        {expense.voidedBy ? `@${expense.voidedBy.username}` : ""}
                        {expense.voidedAt
                          ? ` · ${formatIstDateTime(expense.voidedAt)}`
                          : ""}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-text-muted">
                    <span className="font-mono">
                      By{" "}
                      {expense.recordedBy
                        ? `@${expense.recordedBy.username}`
                        : "—"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {onOpenReceipts && (
                        <ReceiptTriggerButton
                          count={
                            expense.attachmentCount +
                            (expense.receiptUrl ? 1 : 0)
                          }
                          compact
                          onClick={() => onOpenReceipts(expense)}
                        />
                      )}
                      {!expense.isVoided && !isArchived && (
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => onVoidExpense(expense)}
                        >
                          <Ban className="h-3 w-3" />
                          Void
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
