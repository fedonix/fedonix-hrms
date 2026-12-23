"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownCircle, Ban, Info, Plus, Search } from "lucide-react";
import {
  OTHER_INCOME_TYPES,
  PAYMENT_METHODS,
  type OtherIncomeType,
  type PaymentMethod,
} from "@/lib/constants/enums";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import { formatPaiseToInr, tryParseInrToPaise } from "@/lib/money";
import {
  OTHER_INCOME_TYPE_LABELS,
  SUGGESTED_OTHER_INCOME_CATEGORIES,
} from "@/lib/validators/company-finance";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import { uploadMultipleReceiptsToTransaction } from "@/lib/client/receipt-upload";
import {
  createCompanyOtherIncomeAction,
  voidCompanyOtherIncomeAction,
} from "@/server/actions/company-finance";
import type {
  CompanyOtherIncomeDto,
  FinancialAccountOptionDto,
} from "@/server/queries/company-finance";
import {
  ReceiptAttachmentsModal,
  ReceiptTriggerButton,
  type ReceiptModalTarget,
} from "@/components/attachments/ReceiptAttachmentsModal";
import { ReceiptDropzoneInput } from "@/components/attachments/ReceiptDropzoneInput";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

function defaultAccountForMethod(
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

export function CompanyIncomeClient({
  data,
  accounts,
  filters,
  businessDate,
}: {
  data: {
    items: CompanyOtherIncomeDto[];
    activeTotalPaise: number;
    activeCount: number;
    voidedCount: number;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  accounts: FinancialAccountOptionDto[];
  filters: {
    q: string;
    incomeType: "ALL" | OtherIncomeType;
    accountPublicId: string;
    fromDate: string;
    toDate: string;
    includeVoided: boolean;
  };
  businessDate: string;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<CompanyOtherIncomeDto | null>(
    null,
  );
  const [receiptTarget, setReceiptTarget] = useState<ReceiptModalTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const [q, setQ] = useState(filters.q);
  const [incomeType, setIncomeType] = useState(filters.incomeType);
  const [accountFilter, setAccountFilter] = useState(filters.accountPublicId);
  const [fromDate, setFromDate] = useState(filters.fromDate);
  const [toDate, setToDate] = useState(filters.toDate);
  const [includeVoided, setIncludeVoided] = useState(filters.includeVoided);

  function applyFilters(page = 1) {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (incomeType !== "ALL") params.set("incomeType", incomeType);
    if (accountFilter) params.set("accountPublicId", accountFilter);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (includeVoided) params.set("includeVoided", "true");
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    router.push(`/finance/income${qs ? `?${qs}` : ""}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Other Company Income"
        description="Non-project service receipts, vendor refunds, commissions, and bank interest."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance", href: "/finance" },
          { label: "Other Income" },
        ]}
        actions={
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Record Other Income
          </Button>
        }
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-status-info/35 bg-status-info-bg px-4 py-3 text-xs text-status-info">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong>Double-Counting Rule:</strong> Client project payments
          automatically synchronize from{" "}
          <strong>Project Finance (/finance/projects)</strong> into the Company
          Cash Register. Never re-enter project receipts here, and never record
          internal account transfers as income.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-status-positive/35 bg-status-positive-bg px-4 py-3 text-xs text-status-positive"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Active Other Receipts
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-status-positive">
              {formatPaiseToInr(data.activeTotalPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.activeCount} active receipt(s) matching filters
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Voided Entries
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {data.voidedCount}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Reversed immutably on the IST void date
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyFilters(1);
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
          >
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search code, payer, desc..."
            />
            <Select
              value={incomeType}
              onChange={(e) =>
                setIncomeType(e.target.value as "ALL" | OtherIncomeType)
              }
            >
              <option value="ALL">All Types</option>
              {OTHER_INCOME_TYPES.map((t) => (
                <option key={t} value={t}>
                  {OTHER_INCOME_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
            <Select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
            >
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.publicId} value={a.publicId}>
                  {a.name}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
            />
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
            />
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" className="flex-1">
                <Search className="h-3.5 w-3.5" />
                Filter
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setQ("");
                  setIncomeType("ALL");
                  setAccountFilter("");
                  setFromDate("");
                  setToDate("");
                  setIncludeVoided(false);
                  router.push("/finance/income");
                }}
              >
                Reset
              </Button>
            </div>
          </form>
          <label className="mt-3 inline-flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={includeVoided}
              onChange={(e) => setIncludeVoided(e.target.checked)}
              className="rounded border-border-subtle bg-bg-input"
            />
            Include voided receipts
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Other Income & Refund Receipts</CardTitle>
          <CardDescription>
            Non-project inflows synced 1:1 to the Company Cash Register.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.items.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<ArrowDownCircle className="h-5 w-5" />}
                title="No non-project income recorded"
                description="Record non-project consulting, vendor refunds, commissions, or bank interest here."
                action={
                  <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Record Receipt
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-text-muted">
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Code & Date
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Type & Account
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Description & Source
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Recorded By
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Amount
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.items.map((item) => (
                      <tr
                        key={item.publicId}
                        className={
                          item.isVoided
                            ? "bg-bg-canvas/40 opacity-70"
                            : "hover:bg-bg-elevated/40"
                        }
                      >
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <p className="font-mono font-semibold text-brand-accent">
                            {item.incomeCode}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                            {formatCalendarDate(item.receiptDate)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <Badge tone="positive">
                            {OTHER_INCOME_TYPE_LABELS[item.incomeType]}
                          </Badge>
                          <p className="mt-1 text-[11px] text-text-secondary">
                            {item.accountName} ·{" "}
                            {PAYMENT_METHOD_LABELS[item.paymentMethod]}
                          </p>
                        </td>
                        <td className="max-w-[280px] px-3 py-3.5 align-top">
                          <p className="text-text-primary">{item.description}</p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {item.category}
                            {item.payerName ? ` · From: ${item.payerName}` : ""}
                          </p>
                          {item.isVoided && item.voidReason && (
                            <p className="mt-1 rounded border border-status-danger/30 bg-status-danger-bg px-2 py-1 text-[11px] text-status-danger">
                              Voided: {item.voidReason}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <p className="font-mono text-text-secondary">
                            {item.recordedBy
                              ? `@${item.recordedBy.username}`
                              : "—"}
                          </p>
                          <p className="font-mono text-[10px] text-text-muted">
                            {formatIstDateTime(item.createdAt)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              item.isVoided
                                ? "text-text-muted line-through"
                                : "text-status-positive"
                            }`}
                          >
                            +{formatPaiseToInr(item.amountPaise)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                          <div className="inline-flex items-center gap-1.5">
                            <ReceiptTriggerButton
                              count={
                                item.attachmentCount + (item.receiptUrl ? 1 : 0)
                              }
                              compact
                              onClick={() =>
                                setReceiptTarget({
                                  transactionType: "OTHER_INCOME",
                                  transactionPublicId: item.publicId,
                                  referenceCode: item.incomeCode,
                                  subtitle: `${OTHER_INCOME_TYPE_LABELS[item.incomeType]} · ${item.description}`,
                                })
                              }
                            />
                            {!item.isVoided && (
                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => setVoidTarget(item)}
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

              <div className="divide-y divide-border-subtle md:hidden">
                {data.items.map((item) => (
                  <div
                    key={item.publicId}
                    className={`space-y-2 p-4 text-xs ${
                      item.isVoided ? "opacity-70" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-brand-accent">
                          {item.incomeCode}
                        </span>
                        <Badge tone="positive">
                          {OTHER_INCOME_TYPE_LABELS[item.incomeType]}
                        </Badge>
                        {item.isVoided && <Badge tone="danger">Voided</Badge>}
                      </div>
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          item.isVoided
                            ? "text-text-muted line-through"
                            : "text-status-positive"
                        }`}
                      >
                        +{formatPaiseToInr(item.amountPaise)}
                      </span>
                    </div>
                    <p className="text-text-primary">{item.description}</p>
                    <p className="text-[11px] text-text-muted">
                      {formatCalendarDate(item.receiptDate)} · {item.accountName}
                      {item.payerName ? ` · ${item.payerName}` : ""}
                    </p>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <ReceiptTriggerButton
                        count={item.attachmentCount + (item.receiptUrl ? 1 : 0)}
                        compact
                        onClick={() =>
                          setReceiptTarget({
                            transactionType: "OTHER_INCOME",
                            transactionPublicId: item.publicId,
                            referenceCode: item.incomeCode,
                            subtitle: `${OTHER_INCOME_TYPE_LABELS[item.incomeType]} · ${item.description}`,
                          })
                        }
                      />
                      {!item.isVoided && (
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setVoidTarget(item)}
                        >
                          <Ban className="h-3 w-3" />
                          Void
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {data.totalPages > 1 && (
        <Pagination
          page={data.page}
          totalPages={data.totalPages}
          totalItems={data.total}
          pageSize={data.pageSize}
          onPageChange={(next) => applyFilters(next)}
        />
      )}

      <AddCompanyIncomeModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        accounts={accounts}
        businessDate={businessDate}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <VoidCompanyIncomeModal
        income={voidTarget}
        onClose={() => setVoidTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <ReceiptAttachmentsModal
        target={receiptTarget}
        onClose={() => setReceiptTarget(null)}
        onChanged={() => router.refresh()}
      />
    </div>
  );
}

function AddCompanyIncomeModal({
  open,
  onClose,
  accounts,
  businessDate,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  accounts: FinancialAccountOptionDto[];
  businessDate: string;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [incomeType, setIncomeType] = useState<OtherIncomeType>("SERVICE_INCOME");
  const [category, setCategory] = useState("Non-Project Service");
  const [amountInr, setAmountInr] = useState("");
  const [receiptDate, setReceiptDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [accountPublicId, setAccountPublicId] = useState(() =>
    defaultAccountForMethod("BANK_TRANSFER", accounts),
  );
  const [manualAccount, setManualAccount] = useState(false);
  const [description, setDescription] = useState("");
  const [payerName, setPayerName] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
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
      const res = await createCompanyOtherIncomeAction({
        incomeType,
        category: category.trim(),
        amountInr: amountInr.trim(),
        receiptDate,
        description: description.trim(),
        payerName,
        paymentMethod,
        accountPublicId,
        referenceNumber,
        notes,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Unable to record receipt.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      let finalMessage = res.message ?? "Other company income recorded.";
      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "OTHER_INCOME",
          transactionPublicId: res.data.publicId,
          onProgress: (st) => {
            setUploadStatus(
              `Uploading receipt ${st.fileIndex + 1}/${st.totalFiles}: ${st.filename} (${st.percent}%)`,
            );
          },
        });
        setUploadStatus(null);
        if (uploaded.failed.length > 0) {
          finalMessage = `${finalMessage} ${uploaded.succeeded.length} receipt(s) uploaded, ${uploaded.failed.length} failed — open Receipts on ${res.data.incomeCode} to retry.`;
        } else {
          finalMessage = `${finalMessage} ${uploaded.succeeded.length} receipt(s) attached.`;
        }
      }

      setAmountInr("");
      setDescription("");
      setPayerName("");
      setReferenceNumber("");
      setNotes("");
      setReceiptFiles([]);
      onClose();
      onSuccess(finalMessage);
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Other Company Income"
      description="Record non-project receipts or vendor refunds received. Project payments must be recorded inside Project Finance."
      size="lg"
    >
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
          <FormField label="Income Type" htmlFor="inc-type" required>
            <Select
              id="inc-type"
              value={incomeType}
              onChange={(e) => {
                const next = e.target.value as OtherIncomeType;
                setIncomeType(next);
                setCategory(OTHER_INCOME_TYPE_LABELS[next]);
              }}
            >
              {OTHER_INCOME_TYPES.map((t) => (
                <option key={t} value={t}>
                  {OTHER_INCOME_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            label="Category Label"
            htmlFor="inc-cat"
            required
            error={fieldErrors.category}
          >
            <ComboboxInput
              id="inc-cat"
              value={category}
              onChange={setCategory}
              suggestions={SUGGESTED_OTHER_INCOME_CATEGORIES}
              maxLength={80}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField
            label="Amount (INR)"
            htmlFor="inc-amount"
            required
            error={fieldErrors.amountInr}
          >
            <Input
              id="inc-amount"
              inputMode="decimal"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
              placeholder="e.g. 2500.00"
              required
            />
          </FormField>
          <FormField label="Receipt Date" htmlFor="inc-date" required>
            <Input
              id="inc-date"
              type="date"
              value={receiptDate}
              onChange={(e) => setReceiptDate(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Method" htmlFor="inc-method" required>
            <Select
              id="inc-method"
              value={paymentMethod}
              onChange={(e) => {
                const next = e.target.value as PaymentMethod;
                setPaymentMethod(next);
                if (!manualAccount) {
                  setAccountPublicId(defaultAccountForMethod(next, accounts));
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
                Cash inflow:{" "}
                <strong className="font-mono text-status-positive tabular-nums">
                  +{formatPaiseToInr(preview.paise)}
                </strong>
              </span>
            ) : (
              <span className="text-status-warning">{preview.error}</span>
            )}
          </div>
        )}

        <FormField label="Deposit Account" htmlFor="inc-account" required>
          <Select
            id="inc-account"
            value={accountPublicId}
            onChange={(e) => {
              setAccountPublicId(e.target.value);
              setManualAccount(true);
            }}
            required
          >
            {accounts.map((a) => (
              <option key={a.publicId} value={a.publicId}>
                {a.name} ({a.accountCode} · {a.accountType})
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label="Description" htmlFor="inc-desc" required>
          <Input
            id="inc-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Refund from hosting provider for cancelled renewal"
            required
            maxLength={500}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Payer / Source" htmlFor="inc-payer">
            <Input
              id="inc-payer"
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              maxLength={160}
            />
          </FormField>
          <FormField label="Reference #" htmlFor="inc-ref">
            <Input
              id="inc-ref"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              maxLength={120}
            />
          </FormField>
        </div>

        <FormField label="Internal Notes" htmlFor="inc-notes">
          <Textarea
            id="inc-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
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
            Record Receipt
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidCompanyIncomeModal({
  income,
  onClose,
  onSuccess,
}: {
  income: CompanyOtherIncomeDto | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!income) return;
    setError(null);
    startTransition(async () => {
      const res = await voidCompanyOtherIncomeAction({
        incomePublicId: income.publicId,
        voidReason: voidReason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to void receipt.");
        return;
      }
      setVoidReason("");
      onClose();
      onSuccess(res.message ?? "Receipt voided and reversed.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={income !== null}
      onClose={onClose}
      title={income ? `Void ${income.incomeCode}` : "Void Receipt"}
      description="Preserves the original receipt and appends a compensating OUTFLOW reversal in the Cash Register on today's IST date."
      size="sm"
    >
      {income && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
            <div className="flex justify-between font-mono font-semibold">
              <span className="text-brand-accent">{income.incomeCode}</span>
              <span className="text-status-positive">
                +{formatPaiseToInr(income.amountPaise)}
              </span>
            </div>
            <p className="mt-1 text-text-secondary">{income.description}</p>
          </div>
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
            >
              {error}
            </div>
          )}
          <FormField
            label="Void Reason"
            htmlFor="void-inc-reason"
            required
            hint="Minimum 5 characters."
          >
            <Textarea
              id="void-inc-reason"
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              required
              maxLength={500}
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
              disabled={voidReason.trim().length < 5}
            >
              Confirm Void & Reversal
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
