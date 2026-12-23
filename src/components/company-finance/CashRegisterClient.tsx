"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Ban,
  BookOpen,
  Landmark,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import {
  FINANCIAL_ACCOUNT_TYPES,
  LEDGER_SOURCE_TYPES,
  type FinancialAccountType,
  type LedgerSourceType,
} from "@/lib/constants/enums";
import { formatCalendarDate } from "@/lib/dates";
import {
  formatPaiseToInr,
  tryParseInrToPaise,
  tryParseSignedInrDeltaToPaise,
} from "@/lib/money";
import {
  FINANCIAL_ACCOUNT_TYPE_LABELS,
  LEDGER_SOURCE_TYPE_LABELS,
} from "@/lib/validators/company-finance";
import {
  adjustAccountOpeningBalanceAction,
  createAccountTransferAction,
  createFinancialAccountAction,
  reconcileHistoricalLedgerAccountAction,
  recordAccountOpeningBalanceAction,
  toggleFinancialAccountStatusAction,
  voidAccountTransferAction,
} from "@/server/actions/company-finance";
import type {
  AccountTransferDto,
  CashRegisterEntryDto,
  FinancialAccountWithBalanceDto,
} from "@/server/queries/company-finance";
import type { CompanyCashPositionSummary } from "@/lib/money";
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
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export function CashRegisterClient({
  data,
  filters,
  businessDate,
}: {
  data: {
    accounts: FinancialAccountWithBalanceDto[];
    cashPosition: CompanyCashPositionSummary;
    hasAnyOpeningBalanceConfigured: boolean;
    unassignedEntryCount: number;
    entries: CashRegisterEntryDto[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    transfers: AccountTransferDto[];
  };
  filters: {
    q: string;
    accountPublicId: string;
    sourceType: "ALL" | LedgerSourceType;
    fromDate: string;
    toDate: string;
  };
  businessDate: string;
}) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [openingTarget, setOpeningTarget] =
    useState<FinancialAccountWithBalanceDto | null>(null);
  const [adjustTarget, setAdjustTarget] =
    useState<FinancialAccountWithBalanceDto | null>(null);
  const [reconcileTarget, setReconcileTarget] =
    useState<CashRegisterEntryDto | null>(null);
  const [voidTransferTarget, setVoidTransferTarget] =
    useState<AccountTransferDto | null>(null);

  const [q, setQ] = useState(filters.q);
  const [accountFilter, setAccountFilter] = useState(filters.accountPublicId);
  const [sourceType, setSourceType] = useState(filters.sourceType);
  const [fromDate, setFromDate] = useState(filters.fromDate);
  const [toDate, setToDate] = useState(filters.toDate);
  const [statusPending, startStatusTransition] = useTransition();

  const activeAccounts = data.accounts.filter((a) => a.status === "ACTIVE");

  function applyFilters(page = 1) {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (accountFilter) params.set("accountPublicId", accountFilter);
    if (sourceType !== "ALL") params.set("sourceType", sourceType);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    router.push(`/finance/cash-register${qs ? `?${qs}` : ""}`);
  }

  function handleToggleAccountStatus(acc: FinancialAccountWithBalanceDto) {
    startStatusTransition(async () => {
      const res = await toggleFinancialAccountStatusAction({
        accountPublicId: acc.publicId,
        status: acc.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE",
      });
      setFeedback(res.ok ? (res.message ?? "Updated.") : (res.error ?? "Failed."));
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Cash Register & Accounts"
        description="One authoritative, strictly append-only company cash and bank ledger. Manage opening balances, adjustments, accounts, and internal transfers."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance", href: "/finance" },
          { label: "Cash Register" },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAccountModalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Account
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setTransferModalOpen(true)}
              disabled={activeAccounts.length < 2}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Internal Transfer
            </Button>
          </div>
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

      {/* Consolidated Summary + Account Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Consolidated Balance
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(data.cashPosition.consolidatedBalancePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Opening baseline:{" "}
              {data.hasAnyOpeningBalanceConfigured
                ? formatPaiseToInr(data.cashPosition.openingBalancePaise)
                : "Not configured"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Bank Accounts
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-status-info">
              {formatPaiseToInr(data.cashPosition.bankBalancePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.accounts.filter((a) => a.accountType === "BANK").length}{" "}
              bank account(s)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Physical Cash
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-status-positive">
              {formatPaiseToInr(data.cashPosition.cashBalancePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.accounts.filter((a) => a.accountType === "CASH").length}{" "}
              cash drawer(s)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
              UPI / Unassigned
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-brand-accent">
              {formatPaiseToInr(
                data.cashPosition.upiBalancePaise +
                  data.cashPosition.unassignedHistoricalBalancePaise,
              )}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              UPI: {formatPaiseToInr(data.cashPosition.upiBalancePaise)} ·{" "}
              {data.unassignedEntryCount} unassigned historical
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Accounts & Opening Balance Controls */}
      <Card>
        <CardHeader>
          <CardTitle>Accounts & Opening Balances</CardTitle>
          <CardDescription>
            Opening balances are immutable once recorded. Use Opening Balance
            Adjustment for documented non-destructive corrections.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.accounts.map((acc) => (
            <div
              key={acc.publicId}
              className="flex flex-col justify-between gap-3 rounded-xl border border-border-subtle bg-bg-canvas/60 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm text-text-primary">
                      {acc.name}
                    </span>
                    <span className="font-mono text-[11px] text-text-muted">
                      {acc.accountCode}
                    </span>
                    <Badge tone={acc.accountType === "CASH" ? "positive" : "info"}>
                      {FINANCIAL_ACCOUNT_TYPE_LABELS[acc.accountType]}
                    </Badge>
                    {acc.status === "ARCHIVED" && (
                      <Badge tone="neutral">Archived</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    {acc.hasOpeningBalance ? (
                      <>
                        Opening:{" "}
                        <span className="font-mono text-text-secondary tabular-nums">
                          {formatPaiseToInr(acc.openingBalancePaise)}
                        </span>{" "}
                        (eff. {formatCalendarDate(acc.openingBalanceDate)})
                      </>
                    ) : (
                      <span className="text-status-warning">
                        Opening balance not configured
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-mono text-lg font-bold tabular-nums ${
                    acc.currentBalancePaise >= 0
                      ? "text-text-primary"
                      : "text-status-danger"
                  }`}
                >
                  {formatPaiseToInr(acc.currentBalancePaise)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                {acc.status === "ACTIVE" && !acc.hasOpeningBalance && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setOpeningTarget(acc)}
                  >
                    <Landmark className="h-3 w-3" />
                    Set Opening Balance
                  </Button>
                )}
                {acc.status === "ACTIVE" && acc.hasOpeningBalance && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setAdjustTarget(acc)}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Adjust Opening Balance
                  </Button>
                )}
                {!acc.isDefaultBank && !acc.isDefaultCash && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={statusPending}
                    onClick={() => handleToggleAccountStatus(acc)}
                  >
                    {acc.status === "ACTIVE" ? "Archive" : "Restore"}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Cash Register Filter Bar */}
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
              placeholder="Search code, source, desc..."
            />
            <Select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
            >
              <option value="">All Accounts (Consolidated)</option>
              {data.accounts.map((a) => (
                <option key={a.publicId} value={a.publicId}>
                  {a.name} ({a.accountCode})
                </option>
              ))}
              {data.unassignedEntryCount > 0 && (
                <option value="UNASSIGNED">
                  Unassigned Historical ({data.unassignedEntryCount})
                </option>
              )}
            </Select>
            <Select
              value={sourceType}
              onChange={(e) =>
                setSourceType(e.target.value as "ALL" | LedgerSourceType)
              }
            >
              <option value="ALL">All Movement Sources</option>
              {LEDGER_SOURCE_TYPES.map((s) => (
                <option key={s} value={s}>
                  {LEDGER_SOURCE_TYPE_LABELS[s]}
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
                  setAccountFilter("");
                  setSourceType("ALL");
                  setFromDate("");
                  setToDate("");
                  router.push("/finance/cash-register");
                }}
              >
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Main Append-Only Ledger Table */}
      <Card>
        <CardHeader>
          <CardTitle>Company Financial Ledger ({data.total} entries)</CardTitle>
          <CardDescription>
            Every real cash inflow, outflow, reversal, and transfer leg posted
            exactly once.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.entries.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<BookOpen className="h-5 w-5" />}
                title="No ledger entries match your filters"
                description="Record an opening balance, project payment, operating expense, or transfer to view entries here."
              />
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-text-muted">
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Entry & Date
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Source & Ref
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Account
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Description
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Movement
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Running Bal.
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.entries.map((entry) => (
                      <tr
                        key={entry.publicId}
                        className="hover:bg-bg-elevated/40 transition-colors"
                      >
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <p className="font-mono font-semibold text-brand-accent">
                            {entry.entryCode}
                          </p>
                          <p className="font-mono text-[11px] text-text-muted tabular-nums">
                            {formatCalendarDate(entry.entryDate)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <Badge
                              tone={
                                entry.entryRole.includes("REVERSAL")
                                  ? "warning"
                                  : entry.sourceType === "ACCOUNT_TRANSFER"
                                    ? "neutral"
                                    : "brand"
                              }
                            >
                              {LEDGER_SOURCE_TYPE_LABELS[entry.sourceType]}
                            </Badge>
                            {entry.sourceCode && (
                              <span className="font-mono text-[11px] text-text-secondary">
                                {entry.sourceCode}
                                {entry.entryRole !== "PRIMARY"
                                  ? ` · ${entry.entryRole}`
                                  : ""}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          {entry.accountName ? (
                            <span className="text-text-secondary">
                              {entry.accountName}
                            </span>
                          ) : (
                            <div className="flex flex-col items-start gap-1">
                              <Badge tone="warning">Unassigned Historical</Badge>
                              <button
                                type="button"
                                onClick={() => setReconcileTarget(entry)}
                                className="text-[11px] text-brand-accent underline cursor-pointer"
                              >
                                Assign Account
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="max-w-[300px] px-3 py-3 align-top">
                          <p className="text-text-primary">{entry.description}</p>
                          {entry.reason && (
                            <p className="mt-0.5 text-[11px] text-status-warning">
                              Reason: {entry.reason}
                            </p>
                          )}
                          {entry.referenceNumber && (
                            <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                              Ref: {entry.referenceNumber}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right align-top font-mono font-semibold tabular-nums">
                          <span
                            className={
                              entry.signedAmountPaise >= 0
                                ? "text-status-positive"
                                : "text-status-danger"
                            }
                          >
                            {entry.signedAmountPaise >= 0 ? "+" : ""}
                            {formatPaiseToInr(entry.signedAmountPaise)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right align-top font-mono text-text-secondary tabular-nums">
                          {entry.runningBalancePaise !== null
                            ? formatPaiseToInr(entry.runningBalancePaise)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border-subtle md:hidden">
                {data.entries.map((entry) => (
                  <div key={entry.publicId} className="space-y-1.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-brand-accent">
                          {entry.entryCode}
                        </span>
                        <span className="ml-2 font-mono text-[11px] text-text-muted">
                          {formatCalendarDate(entry.entryDate)}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${
                          entry.signedAmountPaise >= 0
                            ? "text-status-positive"
                            : "text-status-danger"
                        }`}
                      >
                        {entry.signedAmountPaise >= 0 ? "+" : ""}
                        {formatPaiseToInr(entry.signedAmountPaise)}
                      </span>
                    </div>
                    <p className="text-text-primary">{entry.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
                      <span>
                        {LEDGER_SOURCE_TYPE_LABELS[entry.sourceType]} ·{" "}
                        {entry.accountName ?? "Unassigned Historical"}
                      </span>
                      {entry.runningBalancePaise !== null && (
                        <span className="font-mono tabular-nums">
                          Bal: {formatPaiseToInr(entry.runningBalancePaise)}
                        </span>
                      )}
                    </div>
                    {!entry.accountName && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setReconcileTarget(entry)}
                      >
                        Reconcile Account
                      </Button>
                    )}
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

      {/* Recent Internal Transfers */}
      {data.transfers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Internal Account Transfers</CardTitle>
            <CardDescription>
              Balanced debit/credit movements with zero consolidated cash
              impact.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.transfers.map((trf) => (
              <div
                key={trf.publicId}
                className={`flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                  trf.isVoided ? "opacity-65" : ""
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-brand-accent">
                      {trf.transferCode}
                    </span>
                    <span className="font-medium text-text-primary">
                      {trf.fromAccountName} → {trf.toAccountName}
                    </span>
                    <span className="font-mono text-[11px] text-text-muted">
                      {formatCalendarDate(trf.transferDate)}
                    </span>
                    {trf.isVoided && <Badge tone="danger">Voided</Badge>}
                  </div>
                  <p className="text-text-secondary">{trf.description}</p>
                  {trf.isVoided && trf.voidReason && (
                    <p className="text-status-danger">
                      Voided: {trf.voidReason}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      trf.isVoided
                        ? "text-text-muted line-through"
                        : "text-text-primary"
                    }`}
                  >
                    {formatPaiseToInr(trf.amountPaise)}
                  </span>
                  {!trf.isVoided && (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setVoidTransferTarget(trf)}
                    >
                      <Ban className="h-3 w-3" />
                      Void
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Modals */}
      <AddAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <SetOpeningBalanceModal
        account={openingTarget}
        businessDate={businessDate}
        onClose={() => setOpeningTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <AdjustOpeningBalanceModal
        account={adjustTarget}
        businessDate={businessDate}
        onClose={() => setAdjustTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <InternalTransferModal
        open={transferModalOpen}
        accounts={activeAccounts}
        businessDate={businessDate}
        onClose={() => setTransferModalOpen(false)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <ReconcileHistoricalAccountModal
        entry={reconcileTarget}
        accounts={activeAccounts}
        onClose={() => setReconcileTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <VoidTransferModal
        transfer={voidTransferTarget}
        onClose={() => setVoidTransferTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />
    </div>
  );
}

function AddAccountModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<FinancialAccountType>("BANK");
  const [institutionName, setInstitutionName] = useState("");
  const [accountMask, setAccountMask] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createFinancialAccountAction({
        name: name.trim(),
        accountType,
        institutionName,
        accountMask,
        notes,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to create account.");
        return;
      }
      setName("");
      setInstitutionName("");
      setAccountMask("");
      setNotes("");
      onClose();
      onSuccess(res.message ?? "Account created.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Financial Account"
      description="Add an additional bank account, UPI business account, or cash drawer."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
          >
            {error}
          </div>
        )}
        <FormField label="Account Name" htmlFor="acc-name" required>
          <Input
            id="acc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. HDFC Business Current Account or Razorpay UPI"
            required
          />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Account Type" htmlFor="acc-type" required>
            <Select
              id="acc-type"
              value={accountType}
              onChange={(e) =>
                setAccountType(e.target.value as FinancialAccountType)
              }
            >
              {FINANCIAL_ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FINANCIAL_ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Bank / Provider" htmlFor="acc-inst">
            <Input
              id="acc-inst"
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              placeholder="Optional"
            />
          </FormField>
        </div>
        <FormField
          label="Mask / Identifier Label"
          htmlFor="acc-mask"
          hint="Non-sensitive label only (e.g. last 4 digits like ****4821)."
        >
          <Input
            id="acc-mask"
            value={accountMask}
            onChange={(e) => setAccountMask(e.target.value)}
            maxLength={32}
          />
        </FormField>
        <FormField label="Notes" htmlFor="acc-notes">
          <Textarea
            id="acc-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            Create Account
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SetOpeningBalanceModal({
  account,
  businessDate,
  onClose,
  onSuccess,
}: {
  account: FinancialAccountWithBalanceDto | null;
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [amountInr, setAmountInr] = useState("0.00");
  const [effectiveDate, setEffectiveDate] = useState(businessDate);
  const [description, setDescription] = useState(
    "Initial opening cash/bank balance",
  );
  const [error, setError] = useState<string | null>(null);

  const preview = tryParseInrToPaise(amountInr, { allowZero: true });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account) return;
    setError(null);
    startTransition(async () => {
      const res = await recordAccountOpeningBalanceAction({
        accountPublicId: account.publicId,
        amountInr: amountInr.trim(),
        effectiveDate,
        description: description.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to record opening balance.");
        return;
      }
      onClose();
      onSuccess(res.message ?? "Opening balance recorded.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={account !== null}
      onClose={onClose}
      title={
        account
          ? `Set Opening Balance · ${account.name}`
          : "Set Opening Balance"
      }
      description="Creates an immutable OPENING_BALANCE ledger entry. Excluded from revenue. ₹0.00 is permitted when genuinely zero."
      size="md"
    >
      {account && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
            >
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Initial Balance (INR)" htmlFor="ob-amount" required>
              <Input
                id="ob-amount"
                inputMode="decimal"
                value={amountInr}
                onChange={(e) => setAmountInr(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Effective Date" htmlFor="ob-date" required>
              <Input
                id="ob-date"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
              />
            </FormField>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3 py-2 text-xs">
            {preview.ok ? (
              <span>
                Recorded Opening Baseline:{" "}
                <strong className="font-mono text-text-primary tabular-nums">
                  {formatPaiseToInr(preview.paise)}
                </strong>
              </span>
            ) : (
              <span className="text-status-warning">{preview.error}</span>
            )}
          </div>
          <FormField label="Description" htmlFor="ob-desc" required>
            <Input
              id="ob-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              maxLength={500}
            />
          </FormField>
          <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={isPending}>
              Record Opening Balance
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function AdjustOpeningBalanceModal({
  account,
  businessDate,
  onClose,
  onSuccess,
}: {
  account: FinancialAccountWithBalanceDto | null;
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [deltaAmountInr, setDeltaAmountInr] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(businessDate);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const preview =
    deltaAmountInr.trim().length > 0
      ? tryParseSignedInrDeltaToPaise(deltaAmountInr)
      : null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account) return;
    setError(null);
    startTransition(async () => {
      const res = await adjustAccountOpeningBalanceAction({
        accountPublicId: account.publicId,
        deltaAmountInr: deltaAmountInr.trim(),
        effectiveDate,
        reason: reason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to adjust opening balance.");
        return;
      }
      setDeltaAmountInr("");
      setReason("");
      onClose();
      onSuccess(res.message ?? "Opening balance adjustment recorded.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={account !== null}
      onClose={onClose}
      title={
        account
          ? `Adjust Opening Balance · ${account.name}`
          : "Adjust Opening Balance"
      }
      description="Non-destructive correction: appends an immutable signed adjustment entry while preserving the original opening balance."
      size="md"
    >
      {account && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
            Current Effective Opening Balance:{" "}
            <strong className="font-mono text-text-primary tabular-nums">
              {formatPaiseToInr(account.openingBalancePaise)}
            </strong>
          </div>
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
            >
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Adjustment Delta (INR)"
              htmlFor="adj-delta"
              required
              hint="Use + or plain number to increase, - to decrease (e.g. -1500.00)."
            >
              <Input
                id="adj-delta"
                value={deltaAmountInr}
                onChange={(e) => setDeltaAmountInr(e.target.value)}
                placeholder="e.g. +2500 or -500.50"
                required
              />
            </FormField>
            <FormField label="Adjustment Date" htmlFor="adj-date" required>
              <Input
                id="adj-date"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
              />
            </FormField>
          </div>
          {preview && (
            <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3 py-2 text-xs">
              {preview.ok ? (
                <span>
                  New effective opening balance:{" "}
                  <strong className="font-mono text-text-primary tabular-nums">
                    {formatPaiseToInr(
                      account.openingBalancePaise + preview.paise,
                    )}
                  </strong>
                </span>
              ) : (
                <span className="text-status-warning">{preview.error}</span>
              )}
            </div>
          )}
          <FormField
            label="Reason for Adjustment"
            htmlFor="adj-reason"
            required
            hint="Minimum 5 characters. Logged permanently in Audit History."
          >
            <Textarea
              id="adj-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              maxLength={500}
            />
          </FormField>
          <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={isPending}>
              Post Immutable Adjustment
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function InternalTransferModal({
  open,
  accounts,
  businessDate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  accounts: FinancialAccountWithBalanceDto[];
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fromId, setFromId] = useState(accounts[0]?.publicId ?? "");
  const [toId, setToId] = useState(accounts[1]?.publicId ?? "");
  const [amountInr, setAmountInr] = useState("");
  const [transferDate, setTransferDate] = useState(businessDate);
  const [description, setDescription] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createAccountTransferAction({
        fromAccountPublicId: fromId,
        toAccountPublicId: toId,
        amountInr: amountInr.trim(),
        transferDate,
        description: description.trim(),
        referenceNumber,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to record transfer.");
        return;
      }
      setAmountInr("");
      setDescription("");
      setReferenceNumber("");
      onClose();
      onSuccess(res.message ?? "Internal transfer recorded.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Internal Account Transfer"
      description="Posts balanced OUTFLOW and INFLOW ledger legs. Consolidated company cash remains unchanged."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
          >
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="From Account" htmlFor="trf-from" required>
            <Select
              id="trf-from"
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.publicId} value={a.publicId}>
                  {a.name} ({formatPaiseToInr(a.currentBalancePaise)})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="To Account" htmlFor="trf-to" required>
            <Select
              id="trf-to"
              value={toId}
              onChange={(e) => setToId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.publicId} value={a.publicId}>
                  {a.name} ({formatPaiseToInr(a.currentBalancePaise)})
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Amount (INR)" htmlFor="trf-amount" required>
            <Input
              id="trf-amount"
              inputMode="decimal"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
              placeholder="e.g. 5000.00"
              required
            />
          </FormField>
          <FormField label="Transfer Date" htmlFor="trf-date" required>
            <Input
              id="trf-date"
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              required
            />
          </FormField>
        </div>
        <FormField label="Description" htmlFor="trf-desc" required>
          <Input
            id="trf-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. ATM cash withdrawal for office petty cash"
            required
          />
        </FormField>
        <FormField label="Reference #" htmlFor="trf-ref">
          <Input
            id="trf-ref"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
          />
        </FormField>
        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            Record Transfer
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReconcileHistoricalAccountModal({
  entry,
  accounts,
  onClose,
  onSuccess,
}: {
  entry: CashRegisterEntryDto | null;
  accounts: FinancialAccountWithBalanceDto[];
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [accountPublicId, setAccountPublicId] = useState(
    accounts[0]?.publicId ?? "",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!entry) return;
    setError(null);
    startTransition(async () => {
      const res = await reconcileHistoricalLedgerAccountAction({
        ledgerEntryPublicId: entry.publicId,
        accountPublicId,
        reason: reason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Could not reconcile account.");
        return;
      }
      setReason("");
      onClose();
      onSuccess(res.message ?? "Historical account reconciled.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={entry !== null}
      onClose={onClose}
      title={
        entry ? `Reconcile Account · ${entry.entryCode}` : "Reconcile Account"
      }
      description="Assign the real cash or bank account used for this historical Phase 4 transaction."
      size="sm"
    >
      {entry && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
            >
              {error}
            </div>
          )}
          <FormField label="Assign to Account" htmlFor="rec-acc" required>
            <Select
              id="rec-acc"
              value={accountPublicId}
              onChange={(e) => setAccountPublicId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.publicId} value={a.publicId}>
                  {a.name} ({a.accountCode})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Reconciliation Note" htmlFor="rec-reason" required>
            <Textarea
              id="rec-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Verified against bank statement UTR"
              required
            />
          </FormField>
          <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={isPending}
              disabled={reason.trim().length < 5}
            >
              Assign Account
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function VoidTransferModal({
  transfer,
  onClose,
  onSuccess,
}: {
  transfer: AccountTransferDto | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!transfer) return;
    setError(null);
    startTransition(async () => {
      const res = await voidAccountTransferAction({
        transferPublicId: transfer.publicId,
        voidReason: voidReason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to void transfer.");
        return;
      }
      setVoidReason("");
      onClose();
      onSuccess(res.message ?? "Transfer voided and reversed.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={transfer !== null}
      onClose={onClose}
      title={transfer ? `Void Transfer ${transfer.transferCode}` : "Void Transfer"}
      description="Posts two balanced reversal legs on today's IST date."
      size="sm"
    >
      {transfer && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-xs text-status-danger"
            >
              {error}
            </div>
          )}
          <FormField label="Void Reason" htmlFor="void-trf-reason" required>
            <Textarea
              id="void-trf-reason"
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              required
            />
          </FormField>
          <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={isPending}
              disabled={voidReason.trim().length < 5}
            >
              Confirm Void
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
