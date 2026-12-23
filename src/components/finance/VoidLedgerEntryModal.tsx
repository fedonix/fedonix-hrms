"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import {
  voidProjectExpenseAction,
  voidProjectPaymentAction,
  voidProjectPaymentRefundAction,
} from "@/server/actions/finance";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";

export interface VoidTargetSummary {
  kind: "PAYMENT" | "EXPENSE" | "REFUND";
  publicId: string;
  code: string;
  label: string;
  date: string;
  amountPaise: number;
  subtitle?: string | null;
}

export function VoidLedgerEntryModal({
  open,
  onClose,
  projectPublicId,
  target,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  target: VoidTargetSummary | null;
  onSuccess: (message: string) => void;
}) {
  return (
    <Modal
      open={open && target !== null}
      onClose={onClose}
      title={
        target
          ? `Void ${target.kind === "PAYMENT" ? "Payment" : target.kind === "REFUND" ? "Client Refund" : "Expense"} · ${target.code}`
          : "Void Ledger Entry"
      }
      description="Ledger records are append-only and cannot be permanently deleted. Voiding excludes this entry from financial totals while preserving full audit history."
      size="sm"
    >
      {open && target && (
        <VoidLedgerEntryFormBody
          key={`${target.kind}-${target.publicId}`}
          onClose={onClose}
          projectPublicId={projectPublicId}
          target={target}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function VoidLedgerEntryFormBody({
  onClose,
  projectPublicId,
  target,
  onSuccess,
}: {
  onClose: () => void;
  projectPublicId: string;
  target: VoidTargetSummary;
  onSuccess: (message: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  const trimmedLen = voidReason.trim().length;
  const canSubmit = trimmedLen >= 5 && !isPending;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(undefined);

    startTransition(async () => {
      const res =
        target.kind === "PAYMENT"
          ? await voidProjectPaymentAction({
              projectPublicId,
              paymentPublicId: target.publicId,
              voidReason: voidReason.trim(),
            })
          : target.kind === "REFUND"
            ? await voidProjectPaymentRefundAction({
                projectPublicId,
                refundPublicId: target.publicId,
                voidReason: voidReason.trim(),
              })
            : await voidProjectExpenseAction({
                projectPublicId,
                expensePublicId: target.publicId,
                voidReason: voidReason.trim(),
              });

      if (!res.ok) {
        setError(res.error ?? "Unable to void ledger entry.");
        setFieldError(res.fieldErrors?.voidReason);
        return;
      }

      onClose();
      onSuccess(res.message ?? "Ledger entry voided.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono font-semibold text-brand-accent">
            {target.code}
          </span>
          <span className="font-mono text-sm font-bold text-text-primary tabular-nums">
            {formatPaiseToInr(target.amountPaise)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
          <span>{target.label}</span>
          <span className="font-mono text-[11px] text-text-muted tabular-nums">
            {formatCalendarDate(target.date)}
          </span>
        </div>
        {target.subtitle && (
          <p className="text-text-muted line-clamp-2">{target.subtitle}</p>
        )}
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-status-warning/35 bg-status-warning-bg p-3 text-xs text-status-warning">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="leading-relaxed">
          Voiding is irreversible and immediately recalculates all project
          financial totals. To correct an entry, void this record and record a
          replacement entry.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2.5 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      <FormField
        label="Void Reason"
        htmlFor="void-reason"
        required
        hint={`Minimum 5 characters required (${trimmedLen}/500). Logged permanently in Audit History.`}
        error={fieldError}
      >
        <Textarea
          id="void-reason"
          rows={3}
          value={voidReason}
          onChange={(e) => setVoidReason(e.target.value)}
          placeholder="Explain why this entry is being voided (e.g., Duplicate UPI entry recorded twice, wrong amount entered)..."
          required
          maxLength={500}
          autoFocus
        />
      </FormField>

      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="danger"
          loading={isPending}
          disabled={!canSubmit}
        >
          Confirm Void
        </Button>
      </div>
    </form>
  );
}
