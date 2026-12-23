"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/constants/enums";
import {
  formatPaiseToInr,
  paiseToInputString,
  tryParseInrToPaise,
} from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import { createProjectPaymentRefundAction } from "@/server/actions/finance";
import type { FinancialAccountOptionDto } from "@/server/queries/company-finance";
import type { ProjectPaymentDto } from "@/server/queries/finance";
import { Button } from "@/components/ui/Button";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

function resolveDefaultAccountId(
  method: PaymentMethod,
  accounts: FinancialAccountOptionDto[],
): string {
  if (method === "CASH") {
    return (
      accounts.find((a) => a.isDefaultCash)?.publicId ??
      accounts.find((a) => a.accountType === "CASH")?.publicId ??
      accounts[0]?.publicId ??
      ""
    );
  }
  return (
    accounts.find((a) => a.isDefaultBank)?.publicId ??
    accounts.find((a) => a.accountType === "BANK")?.publicId ??
    accounts[0]?.publicId ??
    ""
  );
}

export function AddRefundModal({
  open,
  onClose,
  projectPublicId,
  projectCode,
  payment,
  businessDate,
  accounts,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  projectCode: string;
  payment: ProjectPaymentDto | null;
  businessDate: string;
  accounts: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  return (
    <Modal
      open={open && payment !== null}
      onClose={onClose}
      title={`Record Client Refund · ${projectCode}`}
      description="Record an actual refund returned to the client. Preserves the original payment receipt and logs a separate company cash outflow."
      size="lg"
    >
      {open && payment && (
        <AddRefundFormBody
          key={`${payment.publicId}-${businessDate}`}
          onClose={onClose}
          projectPublicId={projectPublicId}
          payment={payment}
          businessDate={businessDate}
          accounts={accounts}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function AddRefundFormBody({
  onClose,
  projectPublicId,
  payment,
  businessDate,
  accounts,
  onSuccess,
}: {
  onClose: () => void;
  projectPublicId: string;
  payment: ProjectPaymentDto;
  businessDate: string;
  accounts: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [amountInr, setAmountInr] = useState(
    paiseToInputString(payment.refundableRemainingPaise),
  );
  const [refundDate, setRefundDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    payment.paymentMethod,
  );
  const [accountPublicId, setAccountPublicId] = useState<string>(() =>
    resolveDefaultAccountId(payment.paymentMethod, accounts),
  );
  const [accountManuallySelected, setAccountManuallySelected] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const preview =
    amountInr.trim().length > 0
      ? tryParseInrToPaise(amountInr, { allowZero: false })
      : null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const res = await createProjectPaymentRefundAction({
        projectPublicId,
        paymentPublicId: payment.publicId,
        amountInr: amountInr.trim(),
        refundDate,
        paymentMethod,
        accountPublicId: accountPublicId || null,
        referenceNumber,
        reason: reason.trim(),
        notes,
      });

      if (!res.ok) {
        setError(res.error ?? "Unable to record client refund.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      onClose();
      onSuccess(res.message ?? "Client refund recorded.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3.5 text-xs">
        <p className="font-semibold text-text-primary">
          Linked Original Payment:{" "}
          <span className="font-mono text-brand-accent">
            {payment.paymentCode}
          </span>
        </p>
        <p className="mt-1 text-text-muted">
          Original Amount:{" "}
          <span className="font-mono text-text-primary tabular-nums">
            {formatPaiseToInr(payment.amountPaise)}
          </span>{" "}
          · Remaining Refundable:{" "}
          <span className="font-mono text-status-warning tabular-nums">
            {formatPaiseToInr(payment.refundableRemainingPaise)}
          </span>
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField
          label="Refund Amount (INR)"
          htmlFor="refund-amount-inr"
          required
          error={fieldErrors.amountInr}
        >
          <Input
            id="refund-amount-inr"
            inputMode="decimal"
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            required
          />
        </FormField>

        <FormField
          label="Refund Date"
          htmlFor="refund-date"
          required
          error={fieldErrors.refundDate}
        >
          <Input
            id="refund-date"
            type="date"
            value={refundDate}
            onChange={(e) => setRefundDate(e.target.value)}
            required
          />
        </FormField>

        <FormField
          label="Refund Method"
          htmlFor="refund-method"
          required
          error={fieldErrors.paymentMethod}
        >
          <Select
            id="refund-method"
            value={paymentMethod}
            onChange={(e) => {
              const next = e.target.value as PaymentMethod;
              setPaymentMethod(next);
              if (!accountManuallySelected) {
                setAccountPublicId(resolveDefaultAccountId(next, accounts));
              }
            }}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      {preview && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3.5 py-2 text-xs">
          {preview.ok ? (
            <span className="text-text-secondary">
              Refund cash outflow:{" "}
              <strong className="font-mono text-status-danger tabular-nums">
                -{formatPaiseToInr(preview.paise)}
              </strong>
            </span>
          ) : (
            <span className="text-status-warning">{preview.error}</span>
          )}
        </div>
      )}

      {accounts.length > 0 && (
        <FormField
          label="Refund Paid From Account"
          htmlFor="refund-account"
          error={fieldErrors.accountPublicId}
        >
          <Select
            id="refund-account"
            value={accountPublicId}
            onChange={(e) => {
              setAccountPublicId(e.target.value);
              setAccountManuallySelected(true);
            }}
          >
            {accounts.map((acc) => (
              <option key={acc.publicId} value={acc.publicId}>
                {acc.name} ({acc.accountCode} · {acc.accountType})
              </option>
            ))}
          </Select>
        </FormField>
      )}

      <FormField
        label="Refund Reason"
        htmlFor="refund-reason"
        required
        hint="Mandatory reason recorded in both Project Finance and the Company Cash Register."
        error={fieldErrors.reason}
      >
        <Input
          id="refund-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Client reduced project scope; partial advance refunded"
          required
          maxLength={500}
        />
      </FormField>

      <FormField
        label="Transaction / Reference Number"
        htmlFor="refund-reference"
        error={fieldErrors.referenceNumber}
      >
        <Input
          id="refund-reference"
          value={referenceNumber}
          onChange={(e) => setReferenceNumber(e.target.value)}
          placeholder="Optional UTR / UPI ref"
          maxLength={120}
        />
      </FormField>

      <FormField label="Internal Notes" htmlFor="refund-notes" error={fieldErrors.notes}>
        <Textarea
          id="refund-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={5000}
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
        <Button type="submit" variant="danger" loading={isPending}>
          Record Refund Outflow
        </Button>
      </div>
    </form>
  );
}
