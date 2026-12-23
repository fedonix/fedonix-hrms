"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Ban, Plus, Receipt, Search } from "lucide-react";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/constants/enums";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import { formatPaiseToInr, tryParseInrToPaise } from "@/lib/money";
import { SUGGESTED_COMPANY_EXPENSE_CATEGORIES } from "@/lib/validators/company-finance";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import { uploadMultipleReceiptsToTransaction } from "@/lib/client/receipt-upload";
import {
  createCompanyExpenseAction,
  voidCompanyExpenseAction,
} from "@/server/actions/company-finance";
import type {
  CompanyExpenseDto,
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

export function CompanyExpensesClient({
  data,
  accounts,
  filters,
  businessDate,
}: {
  data: {
    items: CompanyExpenseDto[];
    activeTotalPaise: number;
    activeCount: number;
    voidedCount: number;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    categories: string[];
  };
  accounts: FinancialAccountOptionDto[];
  filters: {
    q: string;
    category: string;
    accountPublicId: string;
    fromDate: string;
    toDate: string;
    includeVoided: boolean;
  };
  businessDate: string;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<CompanyExpenseDto | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptModalTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const [q, setQ] = useState(filters.q);
  const [category, setCategory] = useState(filters.category);
  const [accountFilter, setAccountFilter] = useState(filters.accountPublicId);
  const [fromDate, setFromDate] = useState(filters.fromDate);
  const [toDate, setToDate] = useState(filters.toDate);
  const [includeVoided, setIncludeVoided] = useState(filters.includeVoided);

  function applyFilters(page = 1) {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (category) params.set("category", category);
    if (accountFilter) params.set("accountPublicId", accountFilter);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (includeVoided) params.set("includeVoided", "true");
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    router.push(`/finance/company-expenses${qs ? `?${qs}` : ""}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company Operating Expenses"
        description="Office rent, electricity, internet, subscriptions, marketing, travel, and company overhead. Strictly separate from direct project expenses and employee salaries."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance", href: "/finance" },
          { label: "Company Expenses" },
        ]}
        actions={
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Record Operating Expense
          </Button>
        }
      />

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

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Active Operating Expenses
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-status-danger">
              {formatPaiseToInr(data.activeTotalPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.activeCount} active entries matching filters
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
              Preserved immutably with compensating cash reversals
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Salary Protection
            </span>
            <p className="mt-2 text-sm font-semibold text-text-primary">
              Salaries Excluded Here
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Record staff payouts in Salary Management (/finance/salaries) to
              prevent double-counting.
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
              placeholder="Search code, vendor, desc..."
            />
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All Categories</option>
              {data.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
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
                  setCategory("");
                  setAccountFilter("");
                  setFromDate("");
                  setToDate("");
                  setIncludeVoided(false);
                  router.push("/finance/company-expenses");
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
            Include voided operating expenses
          </label>
        </CardContent>
      </Card>

      {/* Ledger Table & Mobile Cards */}
      <Card>
        <CardHeader>
          <CardTitle>Operating Expense Ledger</CardTitle>
          <CardDescription>
            Append-only company operating expenditure synchronized 1:1 with the
            Company Cash Register.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.items.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title="No company expenses found"
                description="Record office rent, utilities, software subscriptions, or other company-wide expenses here."
                action={
                  <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Record First Operating Expense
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
                        Category & Account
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
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.items.map((exp) => (
                      <tr
                        key={exp.publicId}
                        className={
                          exp.isVoided
                            ? "bg-bg-canvas/40 opacity-70"
                            : "hover:bg-bg-elevated/40"
                        }
                      >
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <p className="font-mono font-semibold text-brand-accent">
                            {exp.expenseCode}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-text-muted tabular-nums">
                            {formatCalendarDate(exp.expenseDate)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <Badge tone="brand">{exp.category}</Badge>
                          <p className="mt-1 text-[11px] text-text-secondary">
                            {exp.accountName} ·{" "}
                            {PAYMENT_METHOD_LABELS[exp.paymentMethod]}
                          </p>
                        </td>
                        <td className="max-w-[280px] px-3 py-3.5 align-top">
                          <p className="text-text-primary">{exp.description}</p>
                          {exp.vendorName && (
                            <p className="mt-0.5 text-[11px] text-text-secondary">
                              Payee: {exp.vendorName}
                            </p>
                          )}
                          {exp.referenceNumber && (
                            <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                              Ref: {exp.referenceNumber}
                            </p>
                          )}
                          {exp.isVoided && exp.voidReason && (
                            <p className="mt-1 rounded border border-status-danger/30 bg-status-danger-bg px-2 py-1 text-[11px] text-status-danger">
                              Voided: {exp.voidReason}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 align-top">
                          <p className="font-mono text-text-secondary">
                            {exp.recordedBy ? `@${exp.recordedBy.username}` : "—"}
                          </p>
                          <p className="font-mono text-[10px] text-text-muted">
                            {formatIstDateTime(exp.createdAt)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              exp.isVoided
                                ? "text-text-muted line-through"
                                : "text-status-danger"
                            }`}
                          >
                            {formatPaiseToInr(exp.amountPaise)}
                          </span>
                          <div className="mt-1">
                            <Badge tone={exp.isVoided ? "danger" : "positive"}>
                              {exp.isVoided ? "Voided" : "Active"}
                            </Badge>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                          <div className="inline-flex items-center gap-1.5">
                            <ReceiptTriggerButton
                              count={
                                exp.attachmentCount + (exp.receiptUrl ? 1 : 0)
                              }
                              compact
                              onClick={() =>
                                setReceiptTarget({
                                  transactionType: "COMPANY_EXPENSE",
                                  transactionPublicId: exp.publicId,
                                  referenceCode: exp.expenseCode,
                                  subtitle: `${exp.category} · ${exp.description}`,
                                })
                              }
                            />
                            {!exp.isVoided && (
                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => setVoidTarget(exp)}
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
                {data.items.map((exp) => (
                  <div
                    key={exp.publicId}
                    className={`space-y-2 p-4 text-xs ${
                      exp.isVoided ? "opacity-70" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-brand-accent">
                          {exp.expenseCode}
                        </span>
                        <Badge tone="brand">{exp.category}</Badge>
                        {exp.isVoided && <Badge tone="danger">Voided</Badge>}
                      </div>
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          exp.isVoided
                            ? "text-text-muted line-through"
                            : "text-status-danger"
                        }`}
                      >
                        {formatPaiseToInr(exp.amountPaise)}
                      </span>
                    </div>
                    <p className="text-text-primary">{exp.description}</p>
                    <p className="text-[11px] text-text-muted">
                      {formatCalendarDate(exp.expenseDate)} · {exp.accountName} ·{" "}
                      {PAYMENT_METHOD_LABELS[exp.paymentMethod]}
                      {exp.vendorName ? ` · ${exp.vendorName}` : ""}
                    </p>
                    {exp.isVoided && exp.voidReason && (
                      <p className="rounded border border-status-danger/30 bg-status-danger-bg px-2.5 py-1.5 text-[11px] text-status-danger">
                        Voided: {exp.voidReason}
                      </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                      <ReceiptTriggerButton
                        count={exp.attachmentCount + (exp.receiptUrl ? 1 : 0)}
                        compact
                        onClick={() =>
                          setReceiptTarget({
                            transactionType: "COMPANY_EXPENSE",
                            transactionPublicId: exp.publicId,
                            referenceCode: exp.expenseCode,
                            subtitle: `${exp.category} · ${exp.description}`,
                          })
                        }
                      />
                      {!exp.isVoided && (
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setVoidTarget(exp)}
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

      {/* Add Operating Expense Modal */}
      <AddCompanyExpenseModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        accounts={accounts}
        categorySuggestions={data.categories}
        businessDate={businessDate}
        onSuccess={(msg) => setFeedback(msg)}
      />

      {/* Void Operating Expense Modal */}
      <VoidCompanyExpenseModal
        expense={voidTarget}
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

function AddCompanyExpenseModal({
  open,
  onClose,
  accounts,
  categorySuggestions,
  businessDate,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  accounts: FinancialAccountOptionDto[];
  categorySuggestions: string[];
  businessDate: string;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [category, setCategory] = useState("");
  const [amountInr, setAmountInr] = useState("");
  const [expenseDate, setExpenseDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [accountPublicId, setAccountPublicId] = useState(() =>
    defaultAccountForMethod("UPI", accounts),
  );
  const [manualAccount, setManualAccount] = useState(false);
  const [description, setDescription] = useState("");
  const [vendorName, setVendorName] = useState("");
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
      const res = await createCompanyExpenseAction({
        category: category.trim(),
        amountInr: amountInr.trim(),
        expenseDate,
        description: description.trim(),
        vendorName,
        paymentMethod,
        accountPublicId,
        referenceNumber,
        notes,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Could not record operating expense.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      let finalMessage = res.message ?? "Operating expense recorded.";
      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "COMPANY_EXPENSE",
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

      setCategory("");
      setAmountInr("");
      setDescription("");
      setVendorName("");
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
      title="Record Company Operating Expense"
      description="Posts an operating outflow to the Company Cash Register. Do not enter project expenses or staff salaries here."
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

        <FormField
          label="Category"
          htmlFor="comp-exp-category"
          required
          hint="Select a preset or type any custom category (salaries are blocked here)."
          error={fieldErrors.category}
        >
          <ComboboxInput
            id="comp-exp-category"
            value={category}
            onChange={setCategory}
            suggestions={[
              ...SUGGESTED_COMPANY_EXPENSE_CATEGORIES,
              ...categorySuggestions,
            ]}
            placeholder="e.g. Office Rent, Electricity, Internet, Software Subscriptions"
            maxLength={80}
            showQuickChips
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField
            label="Amount (INR)"
            htmlFor="comp-exp-amount"
            required
            error={fieldErrors.amountInr}
          >
            <Input
              id="comp-exp-amount"
              inputMode="decimal"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
              placeholder="e.g. 8000.00"
              required
            />
          </FormField>
          <FormField
            label="Expense Date"
            htmlFor="comp-exp-date"
            required
            error={fieldErrors.expenseDate}
          >
            <Input
              id="comp-exp-date"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              required
            />
          </FormField>
          <FormField
            label="Payment Method"
            htmlFor="comp-exp-method"
            required
            error={fieldErrors.paymentMethod}
          >
            <Select
              id="comp-exp-method"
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
                Cash outflow:{" "}
                <strong className="font-mono text-status-danger tabular-nums">
                  -{formatPaiseToInr(preview.paise)}
                </strong>
              </span>
            ) : (
              <span className="text-status-warning">{preview.error}</span>
            )}
          </div>
        )}

        <FormField
          label="Paid From Account"
          htmlFor="comp-exp-account"
          required
          error={fieldErrors.accountPublicId}
        >
          <Select
            id="comp-exp-account"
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

        <FormField
          label="Description"
          htmlFor="comp-exp-desc"
          required
          error={fieldErrors.description}
        >
          <Input
            id="comp-exp-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Monthly office rent for December 2026"
            required
            maxLength={500}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Vendor / Payee"
            htmlFor="comp-exp-vendor"
            error={fieldErrors.vendorName}
          >
            <Input
              id="comp-exp-vendor"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Optional payee name"
              maxLength={160}
            />
          </FormField>
          <FormField
            label="Reference / Invoice #"
            htmlFor="comp-exp-ref"
            error={fieldErrors.referenceNumber}
          >
            <Input
              id="comp-exp-ref"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="Optional UTR or invoice number"
              maxLength={120}
            />
          </FormField>
        </div>

        <FormField
          label="Internal Notes"
          htmlFor="comp-exp-notes"
          hint="Optional remarks or billing cycle details."
          error={fieldErrors.notes}
        >
          <Textarea
            id="comp-exp-notes"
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
            Record Operating Expense
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidCompanyExpenseModal({
  expense,
  onClose,
  onSuccess,
}: {
  expense: CompanyExpenseDto | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!expense) return;
    setError(null);
    startTransition(async () => {
      const res = await voidCompanyExpenseAction({
        expensePublicId: expense.publicId,
        voidReason: voidReason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to void expense.");
        return;
      }
      setVoidReason("");
      onClose();
      onSuccess(res.message ?? "Expense voided and reversed.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={expense !== null}
      onClose={onClose}
      title={expense ? `Void ${expense.expenseCode}` : "Void Expense"}
      description="Voiding preserves the original entry and posts a compensating INFLOW reversal to the Cash Register on today's IST date."
      size="sm"
    >
      {expense && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
            <div className="flex justify-between font-mono font-semibold">
              <span className="text-brand-accent">{expense.expenseCode}</span>
              <span className="text-status-danger">
                {formatPaiseToInr(expense.amountPaise)}
              </span>
            </div>
            <p className="mt-1 text-text-secondary">{expense.description}</p>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-status-warning/35 bg-status-warning-bg p-3 text-xs text-status-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Void only erroneous entries. If a vendor actually refunded money
              later, record a Vendor Refund under Other Company Income instead.
            </span>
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
            htmlFor="void-comp-exp-reason"
            required
            hint="Minimum 5 characters."
          >
            <Textarea
              id="void-comp-exp-reason"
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
