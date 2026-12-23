"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  PAYMENT_METHODS,
  PAYMENT_TYPES,
  type PaymentMethod,
  type PaymentType,
} from "@/lib/constants/enums";
import { formatPaiseToInr, tryParseInrToPaise } from "@/lib/money";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
} from "@/lib/validators/finance";
import { uploadMultipleReceiptsToTransaction } from "@/lib/client/receipt-upload";
import { createProjectPaymentAction } from "@/server/actions/finance";
import type { FinancialAccountOptionDto } from "@/server/queries/company-finance";
import { ReceiptDropzoneInput } from "@/components/attachments/ReceiptDropzoneInput";
import { Button } from "@/components/ui/Button";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export function AddPaymentModal({
  open,
  onClose,
  projectPublicId,
  projectCode,
  businessDate,
  accounts = [],
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  projectCode: string;
  businessDate: string;
  accounts?: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Record Payment · ${projectCode}`}
      description="Append a new client payment receipt to this project's ledger and automatically sync 1:1 to the Company Cash Register."
      size="lg"
    >
      {open && (
        <AddPaymentFormBody
          key={`${projectPublicId}-${businessDate}`}
          onClose={onClose}
          projectPublicId={projectPublicId}
          businessDate={businessDate}
          accounts={accounts}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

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

function AddPaymentFormBody({
  onClose,
  projectPublicId,
  businessDate,
  accounts,
  onSuccess,
}: {
  onClose: () => void;
  projectPublicId: string;
  businessDate: string;
  accounts: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [paymentType, setPaymentType] = useState<PaymentType>("ADVANCE");
  const [amountInr, setAmountInr] = useState("");
  const [paymentDate, setPaymentDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [accountPublicId, setAccountPublicId] = useState<string>(() =>
    resolveDefaultAccountId("UPI", accounts),
  );
  const [accountManuallySelected, setAccountManuallySelected] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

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
    setUploadStatus(null);

    startTransition(async () => {
      const res = await createProjectPaymentAction({
        projectPublicId,
        paymentType,
        amountInr: amountInr.trim(),
        paymentDate,
        paymentMethod,
        accountPublicId: accountPublicId || null,
        referenceNumber,
        description,
        notes,
      });

      if (!res.ok || !res.data) {
        setError(res.error ?? "Unable to record payment.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      let finalMessage = res.message ?? "Payment recorded.";

      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "PROJECT_PAYMENT",
          transactionPublicId: res.data.publicId,
          onProgress: (st) => {
            setUploadStatus(
              `Uploading receipt ${st.fileIndex + 1}/${st.totalFiles}: ${st.filename} (${st.percent}%)`,
            );
          },
        });
        setUploadStatus(null);
        if (uploaded.failed.length > 0) {
          finalMessage = `${finalMessage} ${uploaded.succeeded.length} receipt(s) uploaded, ${uploaded.failed.length} failed — open Receipts on ${res.data.paymentCode} to retry.`;
        } else {
          finalMessage = `${finalMessage} ${uploaded.succeeded.length} receipt(s) attached.`;
        }
      }

      onClose();
      onSuccess(finalMessage);
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Payment Type"
          htmlFor="payment-type"
          required
          error={fieldErrors.paymentType}
        >
          <Select
            id="payment-type"
            value={paymentType}
            onChange={(e) => setPaymentType(e.target.value as PaymentType)}
          >
            {PAYMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {PAYMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label="Amount (INR)"
          htmlFor="payment-amount-inr"
          required
          hint="Strictly greater than ₹0.00 (up to 2 decimal places)."
          error={fieldErrors.amountInr}
        >
          <Input
            id="payment-amount-inr"
            inputMode="decimal"
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            placeholder="e.g. 2000 or 199.99"
            required
          />
        </FormField>

        <FormField
          label="Payment Date"
          htmlFor="payment-date"
          required
          error={fieldErrors.paymentDate}
        >
          <Input
            id="payment-date"
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            required
          />
        </FormField>

        <FormField
          label="Payment Method"
          htmlFor="payment-method"
          required
          error={fieldErrors.paymentMethod}
        >
          <Select
            id="payment-method"
            value={paymentMethod}
            onChange={(e) => {
              const nextMethod = e.target.value as PaymentMethod;
              setPaymentMethod(nextMethod);
              if (!accountManuallySelected) {
                setAccountPublicId(
                  resolveDefaultAccountId(nextMethod, accounts),
                );
              }
            }}
          >
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {PAYMENT_METHOD_LABELS[method]}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      {accounts.length > 0 && (
        <FormField
          label="Deposit Account"
          htmlFor="payment-account"
          hint="CASH defaults to Company Cash Drawer; non-cash methods default to Primary Bank Account."
          error={fieldErrors.accountPublicId}
        >
          <Select
            id="payment-account"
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

      {preview && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3.5 py-2 text-xs">
          {preview.ok ? (
            <span className="text-text-secondary">
              Recorded receipt amount:{" "}
              <strong className="font-mono text-status-positive tabular-nums">
                {formatPaiseToInr(preview.paise)}
              </strong>
            </span>
          ) : (
            <span className="text-status-warning">{preview.error}</span>
          )}
        </div>
      )}

      <FormField
        label="Transaction / Reference Number"
        htmlFor="payment-reference"
        hint="Optional UTR, UPI reference ID, cheque number, or transfer reference."
        error={fieldErrors.referenceNumber}
      >
        <Input
          id="payment-reference"
          value={referenceNumber}
          onChange={(e) => setReferenceNumber(e.target.value)}
          placeholder="e.g. UTR429812349012"
          maxLength={120}
        />
      </FormField>

      <FormField
        label="Description"
        htmlFor="payment-description"
        hint="Optional summary shown in Payment History."
        error={fieldErrors.description}
      >
        <Input
          id="payment-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Advance payment on project kickoff"
          maxLength={500}
        />
      </FormField>

      <FormField
        label="Internal Notes"
        htmlFor="payment-notes"
        hint="Optional bank account or reconciliation remarks."
        error={fieldErrors.notes}
      >
        <Textarea
          id="payment-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional bank account or reconciliation remarks..."
          maxLength={5000}
        />
      </FormField>

      <ReceiptDropzoneInput
        files={receiptFiles}
        onChange={setReceiptFiles}
        disabled={isPending}
      />

      {uploadStatus && (
        <div className="rounded-lg border border-brand-primary/35 bg-brand-muted/30 px-3.5 py-2 text-xs text-brand-accent">
          {uploadStatus}
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" loading={isPending}>
          Record Payment
        </Button>
      </div>
    </form>
  );
}
