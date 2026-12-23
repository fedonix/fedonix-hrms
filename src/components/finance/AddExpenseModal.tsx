"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/constants/enums";
import { formatPaiseToInr, tryParseInrToPaise } from "@/lib/money";
import {
  PAYMENT_METHOD_LABELS,
  SUGGESTED_PROJECT_EXPENSE_CATEGORIES,
} from "@/lib/validators/finance";
import { uploadMultipleReceiptsToTransaction } from "@/lib/client/receipt-upload";
import { createProjectExpenseAction } from "@/server/actions/finance";
import type { FinancialAccountOptionDto } from "@/server/queries/company-finance";
import { ReceiptDropzoneInput } from "@/components/attachments/ReceiptDropzoneInput";
import { Button } from "@/components/ui/Button";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export function AddExpenseModal({
  open,
  onClose,
  projectPublicId,
  projectCode,
  businessDate,
  categorySuggestions,
  accounts = [],
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  projectCode: string;
  businessDate: string;
  categorySuggestions: string[];
  accounts?: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Record Project Expense · ${projectCode}`}
      description="Record a direct project cost (domain, hosting, plugin, subcontractor, etc.). Automatically syncs 1:1 to the Company Cash Register."
      size="lg"
    >
      {open && (
        <AddExpenseFormBody
          key={`${projectPublicId}-${businessDate}`}
          onClose={onClose}
          projectPublicId={projectPublicId}
          businessDate={businessDate}
          categorySuggestions={categorySuggestions}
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

function AddExpenseFormBody({
  onClose,
  projectPublicId,
  businessDate,
  categorySuggestions,
  accounts,
  onSuccess,
}: {
  onClose: () => void;
  projectPublicId: string;
  businessDate: string;
  categorySuggestions: string[];
  accounts: FinancialAccountOptionDto[];
  onSuccess: (message: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [category, setCategory] = useState("");
  const [amountInr, setAmountInr] = useState("");
  const [expenseDate, setExpenseDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [accountPublicId, setAccountPublicId] = useState<string>(() =>
    resolveDefaultAccountId("UPI", accounts),
  );
  const [accountManuallySelected, setAccountManuallySelected] = useState(false);
  const [description, setDescription] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const combinedCategories = [
    ...SUGGESTED_PROJECT_EXPENSE_CATEGORIES,
    ...categorySuggestions,
  ];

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
      const res = await createProjectExpenseAction({
        projectPublicId,
        category: category.trim(),
        amountInr: amountInr.trim(),
        expenseDate,
        description: description.trim(),
        vendorName,
        paymentMethod,
        accountPublicId: accountPublicId || null,
        referenceNumber,
        notes,
      });

      if (!res.ok || !res.data) {
        setError(res.error ?? "Unable to record project expense.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      let finalMessage = res.message ?? "Project expense recorded.";

      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "PROJECT_EXPENSE",
          transactionPublicId: res.data.publicId,
          onProgress: (st) => {
            setUploadStatus(
              `Uploading receipt ${st.fileIndex + 1}/${st.totalFiles}: ${st.filename} (${st.percent}%)`,
            );
          },
        });
        setUploadStatus(null);
        if (uploaded.failed.length > 0) {
          finalMessage = `${finalMessage} ${uploaded.succeeded.length} receipt(s) uploaded, ${uploaded.failed.length} failed — open Receipts on ${res.data.expenseCode} to retry.`;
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

      <FormField
        label="Expense Category"
        htmlFor="expense-category"
        required
        hint="Pick a common project cost category or type any custom category."
        error={fieldErrors.category}
      >
        <ComboboxInput
          id="expense-category"
          value={category}
          onChange={setCategory}
          suggestions={combinedCategories}
          placeholder="e.g. Domain, Hosting, Plugin / License, Subcontractor..."
          maxLength={80}
          showQuickChips
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField
          label="Amount (INR)"
          htmlFor="expense-amount-inr"
          required
          error={fieldErrors.amountInr}
        >
          <Input
            id="expense-amount-inr"
            inputMode="decimal"
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            placeholder="e.g. 500 or 199.99"
            required
          />
        </FormField>

        <FormField
          label="Expense Date"
          htmlFor="expense-date"
          required
          error={fieldErrors.expenseDate}
        >
          <Input
            id="expense-date"
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            required
          />
        </FormField>

        <FormField
          label="Payment Method"
          htmlFor="expense-method"
          required
          error={fieldErrors.paymentMethod}
        >
          <Select
            id="expense-method"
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
          label="Paid From Account"
          htmlFor="expense-account"
          hint="CASH defaults to Company Cash Drawer; non-cash methods default to Primary Bank Account."
          error={fieldErrors.accountPublicId}
        >
          <Select
            id="expense-account"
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
              Recorded direct expense:{" "}
              <strong className="font-mono text-status-danger tabular-nums">
                {formatPaiseToInr(preview.paise)}
              </strong>
            </span>
          ) : (
            <span className="text-status-warning">{preview.error}</span>
          )}
        </div>
      )}

      <FormField
        label="Description"
        htmlFor="expense-description"
        required
        error={fieldErrors.description}
      >
        <Input
          id="expense-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. .com domain registration for 1 year"
          required
          maxLength={500}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Paid To / Vendor"
          htmlFor="expense-vendor"
          hint="Optional vendor, registrar, host, or freelancer name."
          error={fieldErrors.vendorName}
        >
          <Input
            id="expense-vendor"
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            placeholder="e.g. Hostinger, GoDaddy, Namecheap"
            maxLength={160}
          />
        </FormField>

        <FormField
          label="Invoice / Reference Number"
          htmlFor="expense-reference"
          hint="Optional invoice number or payment UTR."
          error={fieldErrors.referenceNumber}
        >
          <Input
            id="expense-reference"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
            placeholder="e.g. INV-2026-8812"
            maxLength={120}
          />
        </FormField>
      </div>

      <FormField
        label="Internal Notes"
        htmlFor="expense-notes"
        hint="Optional renewal date, license seat details, or remarks."
        error={fieldErrors.notes}
      >
        <Textarea
          id="expense-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional renewal date, license seat details, or remarks..."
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
          Record Expense
        </Button>
      </div>
    </form>
  );
}
