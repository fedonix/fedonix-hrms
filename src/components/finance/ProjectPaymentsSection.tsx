"use client";

import { useState } from "react";
import { Ban, Plus, ReceiptText, RotateCcw } from "lucide-react";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
} from "@/lib/validators/finance";
import type {
  ProjectPaymentDto,
  ProjectPaymentRefundDto,
} from "@/server/queries/finance";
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

export function ProjectPaymentsSection({
  payments,
  refunds = [],
  grossTotalPaise,
  refundTotalPaise = 0,
  activeTotalPaise,
  voidedCount,
  isArchived,
  onAddPayment,
  onVoidPayment,
  onRefundPayment,
  onVoidRefund,
  onOpenReceipts,
}: {
  payments: ProjectPaymentDto[];
  refunds?: ProjectPaymentRefundDto[];
  grossTotalPaise?: number;
  refundTotalPaise?: number;
  activeTotalPaise: number;
  voidedCount: number;
  isArchived: boolean;
  onAddPayment: () => void;
  onVoidPayment: (payment: ProjectPaymentDto) => void;
  onRefundPayment?: (payment: ProjectPaymentDto) => void;
  onVoidRefund?: (refund: ProjectPaymentRefundDto) => void;
  onOpenReceipts?: (payment: ProjectPaymentDto) => void;
}) {
  const [showVoided, setShowVoided] = useState(true);

  const visiblePayments = showVoided
    ? payments
    : payments.filter((p) => !p.isVoided);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Payment History</CardTitle>
              <Badge tone="positive">
                Net: {formatPaiseToInr(activeTotalPaise)}
              </Badge>
              {typeof grossTotalPaise === "number" && refundTotalPaise > 0 && (
                <>
                  <Badge tone="neutral">
                    Gross: {formatPaiseToInr(grossTotalPaise)}
                  </Badge>
                  <Badge tone="danger">
                    Refunds: -{formatPaiseToInr(refundTotalPaise)}
                  </Badge>
                </>
              )}
              {voidedCount > 0 && (
                <Badge tone="neutral">{voidedCount} voided</Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              Append-only client payment receipts. Voided entries are preserved
              for audit history and excluded from active totals.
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
              <Button type="button" size="sm" onClick={onAddPayment}>
                <Plus className="h-3.5 w-3.5" />
                Add Payment
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0 sm:p-5">
        {visiblePayments.length === 0 ? (
          <div className="p-5 sm:p-0">
            <EmptyState
              icon={<ReceiptText className="h-5 w-5" />}
              title={
                payments.length === 0
                  ? "No payments recorded yet"
                  : "No active payments"
              }
              description={
                payments.length === 0
                  ? "Record advance, milestone, partial, or final payments received from the client to track cash collected and outstanding receivables."
                  : "All recorded payments for this project have been voided. Toggle 'Show Voided' to inspect historical records."
              }
              action={
                !isArchived ? (
                  <Button type="button" size="sm" onClick={onAddPayment}>
                    <Plus className="h-3.5 w-3.5" />
                    Record First Payment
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
                      Type & Method
                    </th>
                    <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                      Details & Ref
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
                  {visiblePayments.map((payment) => (
                    <tr
                      key={payment.publicId}
                      className={`transition-colors ${
                        payment.isVoided
                          ? "bg-bg-canvas/40 opacity-70"
                          : "hover:bg-bg-elevated/40"
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <p className="font-mono font-semibold text-brand-accent">
                          {payment.paymentCode}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-text-muted tabular-nums">
                          {formatCalendarDate(payment.paymentDate)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone="brand">
                            {PAYMENT_TYPE_LABELS[payment.paymentType]}
                          </Badge>
                          <span className="text-[11px] text-text-muted">
                            {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                          </span>
                          {payment.accountName && (
                            <span className="font-mono text-[10px] text-text-muted">
                              {payment.accountName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[260px] px-3 py-3.5 align-top">
                        {payment.description && (
                          <p className="text-text-primary leading-relaxed">
                            {payment.description}
                          </p>
                        )}
                        {payment.referenceNumber && (
                          <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                            Ref: {payment.referenceNumber}
                          </p>
                        )}
                        {payment.notes && (
                          <p className="mt-1 text-[11px] text-text-muted whitespace-pre-wrap">
                            {payment.notes}
                          </p>
                        )}
                        {payment.isVoided && payment.voidReason && (
                          <p className="mt-1.5 rounded border border-status-danger/30 bg-status-danger-bg px-2 py-1 text-[11px] text-status-danger">
                            Void reason: {payment.voidReason}
                            {payment.voidedBy
                              ? ` · by @${payment.voidedBy.username}`
                              : ""}
                            {payment.voidedAt
                              ? ` (${formatIstDateTime(payment.voidedAt)})`
                              : ""}
                          </p>
                        )}
                        {!payment.description &&
                          !payment.referenceNumber &&
                          !payment.notes &&
                          !payment.isVoided && (
                            <span className="text-text-muted">—</span>
                          )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        <p className="font-mono text-text-secondary">
                          {payment.recordedBy
                            ? `@${payment.recordedBy.username}`
                            : "—"}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-text-muted tabular-nums">
                          {formatIstDateTime(payment.createdAt)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            payment.isVoided
                              ? "text-text-muted line-through"
                              : "text-status-positive"
                          }`}
                        >
                          {formatPaiseToInr(payment.amountPaise)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 align-top">
                        {payment.isVoided ? (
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
                                payment.attachmentCount +
                                (payment.receiptUrl ? 1 : 0)
                              }
                              compact
                              onClick={() => onOpenReceipts(payment)}
                            />
                          )}
                          {!payment.isVoided && !isArchived && (
                            <>
                              {onRefundPayment &&
                                payment.refundableRemainingPaise > 0 && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => onRefundPayment(payment)}
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Refund
                                  </Button>
                                )}
                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => onVoidPayment(payment)}
                              >
                                <Ban className="h-3 w-3" />
                                Void
                              </Button>
                            </>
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
              {visiblePayments.map((payment) => (
                <div
                  key={payment.publicId}
                  className={`space-y-2.5 p-4 ${
                    payment.isVoided ? "bg-bg-canvas/40 opacity-75" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-brand-accent">
                          {payment.paymentCode}
                        </span>
                        <Badge tone="brand">
                          {PAYMENT_TYPE_LABELS[payment.paymentType]}
                        </Badge>
                        {payment.isVoided ? (
                          <Badge tone="danger">Voided</Badge>
                        ) : (
                          <Badge tone="positive">Active</Badge>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-text-muted tabular-nums">
                        {formatCalendarDate(payment.paymentDate)} ·{" "}
                        {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        payment.isVoided
                          ? "text-text-muted line-through"
                          : "text-status-positive"
                      }`}
                    >
                      {formatPaiseToInr(payment.amountPaise)}
                    </span>
                  </div>

                  {payment.description && (
                    <p className="text-xs text-text-primary leading-relaxed">
                      {payment.description}
                    </p>
                  )}

                  {payment.referenceNumber && (
                    <p className="font-mono text-[11px] text-text-secondary">
                      Ref: {payment.referenceNumber}
                    </p>
                  )}

                  {payment.notes && (
                    <p className="text-[11px] text-text-muted whitespace-pre-wrap">
                      {payment.notes}
                    </p>
                  )}

                  {payment.isVoided && payment.voidReason && (
                    <div className="rounded-lg border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-[11px] text-status-danger">
                      <p className="font-medium">Voided: {payment.voidReason}</p>
                      <p className="mt-0.5 opacity-85">
                        {payment.voidedBy ? `@${payment.voidedBy.username}` : ""}
                        {payment.voidedAt
                          ? ` · ${formatIstDateTime(payment.voidedAt)}`
                          : ""}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-text-muted">
                    <span className="font-mono">
                      By{" "}
                      {payment.recordedBy
                        ? `@${payment.recordedBy.username}`
                        : "—"}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onOpenReceipts && (
                        <ReceiptTriggerButton
                          count={
                            payment.attachmentCount +
                            (payment.receiptUrl ? 1 : 0)
                          }
                          compact
                          onClick={() => onOpenReceipts(payment)}
                        />
                      )}
                      {!payment.isVoided && !isArchived && (
                        <>
                          {onRefundPayment &&
                            payment.refundableRemainingPaise > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => onRefundPayment(payment)}
                              >
                                <RotateCcw className="h-3 w-3" />
                                Refund
                              </Button>
                            )}
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            onClick={() => onVoidPayment(payment)}
                          >
                            <Ban className="h-3 w-3" />
                            Void
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Linked Client Refunds (Decision 4) */}
        {refunds.length > 0 && (
          <div className="mt-5 border-t border-border-subtle px-4 pt-4 pb-2 sm:px-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Client Refunds Issued
                </h4>
                <Badge tone="danger">
                  -{formatPaiseToInr(refundTotalPaise)}
                </Badge>
              </div>
              <span className="text-[11px] text-text-muted">
                Separate cash outflows linked to original payment receipts
              </span>
            </div>
            <div className="space-y-2">
              {refunds.map((ref) => (
                <div
                  key={ref.publicId}
                  className={`flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                    ref.isVoided ? "opacity-65" : ""
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-status-danger">
                        {ref.refundCode}
                      </span>
                      <Badge tone="neutral">Against {ref.paymentCode}</Badge>
                      <span className="font-mono text-[11px] text-text-muted">
                        {formatCalendarDate(ref.refundDate)} ·{" "}
                        {PAYMENT_METHOD_LABELS[ref.paymentMethod]}
                        {ref.accountName ? ` · ${ref.accountName}` : ""}
                      </span>
                      {ref.isVoided && <Badge tone="danger">Voided</Badge>}
                    </div>
                    <p className="text-text-secondary">{ref.reason}</p>
                    {ref.isVoided && ref.voidReason && (
                      <p className="text-[11px] text-status-danger">
                        Void reason: {ref.voidReason}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        ref.isVoided
                          ? "text-text-muted line-through"
                          : "text-status-danger"
                      }`}
                    >
                      -{formatPaiseToInr(ref.amountPaise)}
                    </span>
                    {!ref.isVoided && !isArchived && onVoidRefund && (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => onVoidRefund(ref)}
                      >
                        <Ban className="h-3 w-3" />
                        Void
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
