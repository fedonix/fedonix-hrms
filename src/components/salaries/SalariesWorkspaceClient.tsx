"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, CalendarCheck, Pencil, Plus, Wallet } from "lucide-react";
import {
  PAYMENT_METHODS,
  SALARY_PAYMENT_KINDS,
  type PaymentMethod,
  type SalaryPaymentKind,
} from "@/lib/constants/enums";
import { formatCalendarDate, formatSalaryPeriod } from "@/lib/dates";
import {
  formatPaiseToInr,
  paiseToInputString,
  tryParseInrToPaise,
} from "@/lib/money";
import {
  SALARY_PAYMENT_KIND_LABELS,
  SALARY_PERIOD_STATUS_LABELS,
} from "@/lib/validators/employees";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import { uploadMultipleReceiptsToTransaction } from "@/lib/client/receipt-upload";
import {
  createSalaryPaymentAction,
  generateSalaryPeriodsAction,
  updateSalaryPeriodAction,
  voidSalaryPaymentAction,
} from "@/server/actions/salaries";
import type { FinancialAccountOptionDto } from "@/server/queries/company-finance";
import type {
  MonthlyPayrollRowDto,
  MonthlySalaryPaymentDto,
  MonthlySalaryWorkspaceDto,
} from "@/server/queries/salaries";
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
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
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

export function SalariesWorkspaceClient({
  data,
  accounts,
  businessDate,
}: {
  data: MonthlySalaryWorkspaceDto;
  accounts: FinancialAccountOptionDto[];
  businessDate: string;
}) {
  const router = useRouter();
  const [generating, startGenerating] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [editPeriodTarget, setEditPeriodTarget] =
    useState<MonthlyPayrollRowDto | null>(null);
  const [payPeriodTarget, setPayPeriodTarget] =
    useState<MonthlyPayrollRowDto | null>(null);
  const [advanceBonusOpen, setAdvanceBonusOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<MonthlySalaryPaymentDto | null>(
    null,
  );
  const [receiptTarget, setReceiptTarget] = useState<ReceiptModalTarget | null>(
    null,
  );

  function handleGenerateBatch() {
    setFeedback(null);
    setErrorBanner(null);
    startGenerating(async () => {
      const res = await generateSalaryPeriodsAction({
        periodKey: data.periodKey,
      });
      if (!res.ok) {
        setErrorBanner(res.error ?? "Could not generate payroll.");
        return;
      }
      setFeedback(res.message ?? "Monthly payroll generated.");
      router.refresh();
    });
  }

  const { totals } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Salary Management · ${formatSalaryPeriod(data.periodKey)}`}
        description="Monthly payroll accrual (unpaid liability) strictly separated from actual salary cash disbursements. Payouts post 1:1 to the Company Cash Register."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance", href: "/finance" },
          { label: "Salaries" },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-input px-2.5 py-1.5 text-xs">
              <span className="text-text-muted">Period</span>
              <input
                type="month"
                value={data.periodKey}
                onChange={(e) => {
                  if (e.target.value) {
                    router.push(`/finance/salaries?period=${e.target.value}`);
                  }
                }}
                className="bg-transparent font-mono text-xs text-text-primary focus:outline-none"
              />
            </label>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAdvanceBonusOpen(true)}
              disabled={data.allEmployees.length === 0}
            >
              <Plus className="h-3.5 w-3.5" />
              Advance / Bonus
            </Button>
            <Button
              type="button"
              size="sm"
              loading={generating}
              onClick={handleGenerateBatch}
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              Generate Month Payroll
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

      {errorBanner && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-4 py-3 text-xs text-status-danger"
        >
          {errorBanner}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Salary Accrued (Net Payable)
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(totals.totalNetPayablePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Gross: {formatPaiseToInr(totals.totalGrossPaise)} · Ded.:{" "}
              {formatPaiseToInr(totals.totalDeductionsPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Paid Toward {formatSalaryPeriod(data.periodKey)}
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-status-positive tabular-nums">
              {formatPaiseToInr(totals.totalPaidTowardBasePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {totals.paidCount} paid · {totals.partiallyPaidCount} partial ·{" "}
              {totals.unpaidCount} unpaid
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Remaining Salary Payable
            </span>
            <p
              className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                totals.totalRemainingPayablePaise > 0
                  ? "text-status-warning"
                  : "text-status-positive"
              }`}
            >
              {formatPaiseToInr(totals.totalRemainingPayablePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Unpaid liability · Does NOT reduce company cash
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Cash Disbursed in Month
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-status-danger tabular-nums">
              {formatPaiseToInr(totals.cashOutflowInMonthPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Advances: {formatPaiseToInr(totals.totalAdvancesForPeriodPaise)} ·
              Bonuses: {formatPaiseToInr(totals.totalBonusesForPeriodPaise)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Unaccrued Eligible Notice */}
      {data.unaccruedEligibleEmployees.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-brand-primary/35 bg-brand-muted/30 px-4 py-3 text-xs text-text-secondary sm:flex-row sm:items-center sm:justify-between">
          <span>
            <strong>{data.unaccruedEligibleEmployees.length}</strong> active
            employee(s) do not yet have a payroll accrual row for{" "}
            <strong>{formatSalaryPeriod(data.periodKey)}</strong>.
          </span>
          <Button
            type="button"
            size="sm"
            loading={generating}
            onClick={handleGenerateBatch}
          >
            Generate Missing Periods
          </Button>
        </div>
      )}

      {/* Monthly Payroll Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            Monthly Payroll Accrual ({data.payrollRows.length})
          </CardTitle>
          <CardDescription>
            Adjust authorized gross/deductions before payout, then record full
            or partial salary disbursements.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.payrollRows.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<Wallet className="h-5 w-5" />}
                title={`No payroll accrued for ${formatSalaryPeriod(data.periodKey)}`}
                description="Add employees with salary revisions in the Employee Directory, then click 'Generate Month Payroll' to create monthly salary obligations."
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/employees"
                      className="inline-flex min-h-9 items-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-secondary hover:text-text-primary"
                    >
                      Go to Employees
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      loading={generating}
                      onClick={handleGenerateBatch}
                    >
                      Generate Month Payroll
                    </Button>
                  </div>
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
                        Employee
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Gross
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Deductions
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Net Payable
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Paid
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Remaining
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Status
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.payrollRows.map((row) => (
                      <tr
                        key={row.periodPublicId}
                        className="hover:bg-bg-elevated/40 transition-colors"
                      >
                        <td className="px-3 py-3.5">
                          <Link
                            href={`/employees/${row.employeePublicId}`}
                            className="font-semibold text-brand-accent hover:underline"
                          >
                            {row.employeeName}
                          </Link>
                          <p className="font-mono text-[11px] text-text-muted">
                            {row.employeeCode} · {row.designation}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono tabular-nums">
                          {formatPaiseToInr(row.summary.grossSalaryPaise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-text-secondary tabular-nums">
                          {row.summary.deductionsPaise > 0
                            ? `-${formatPaiseToInr(row.summary.deductionsPaise)}`
                            : "₹0.00"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-semibold tabular-nums">
                          {formatPaiseToInr(row.summary.netPayablePaise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-status-positive tabular-nums">
                          {formatPaiseToInr(row.summary.paidTowardBasePaise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-bold tabular-nums">
                          <span
                            className={
                              row.summary.remainingPayablePaise > 0
                                ? "text-status-warning"
                                : "text-status-positive"
                            }
                          >
                            {formatPaiseToInr(row.summary.remainingPayablePaise)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5">
                          <Badge
                            tone={
                              row.summary.status === "PAID"
                                ? "positive"
                                : row.summary.status === "PARTIALLY_PAID"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {SALARY_PERIOD_STATUS_LABELS[row.summary.status]}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditPeriodTarget(row)}
                            >
                              <Pencil className="h-3 w-3" />
                              Adjust
                            </Button>
                            {row.summary.remainingPayablePaise > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => setPayPeriodTarget(row)}
                              >
                                Pay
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
                {data.payrollRows.map((row) => (
                  <div
                    key={row.periodPublicId}
                    className="space-y-2 p-4 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/employees/${row.employeePublicId}`}
                          className="font-semibold text-sm text-brand-accent"
                        >
                          {row.employeeName}
                        </Link>
                        <p className="font-mono text-[11px] text-text-muted">
                          {row.employeeCode} · {row.designation}
                        </p>
                      </div>
                      <Badge
                        tone={
                          row.summary.status === "PAID"
                            ? "positive"
                            : row.summary.status === "PARTIALLY_PAID"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {SALARY_PERIOD_STATUS_LABELS[row.summary.status]}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                      <span>
                        Net: {formatPaiseToInr(row.summary.netPayablePaise)}
                      </span>
                      <span className="text-right text-status-warning font-bold">
                        Rem: {formatPaiseToInr(row.summary.remainingPayablePaise)}
                      </span>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditPeriodTarget(row)}
                      >
                        Adjust
                      </Button>
                      {row.summary.remainingPayablePaise > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setPayPeriodTarget(row)}
                        >
                          Record Payout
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

      {/* Disbursements History for Period */}
      <Card>
        <CardHeader>
          <CardTitle>
            Salary Disbursement Ledger · {formatSalaryPeriod(data.periodKey)} (
            {data.payments.length})
          </CardTitle>
          <CardDescription>
            Every payout posts 1:1 to the Company Cash Register (never
            duplicated in Company Operating Expenses).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {data.payments.length === 0 ? (
            <p className="text-xs text-text-muted">
              No salary disbursements recorded for this period yet.
            </p>
          ) : (
            data.payments.map((pay) => (
              <div
                key={pay.publicId}
                className={`flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                  pay.isVoided ? "opacity-65" : ""
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-brand-accent">
                      {pay.paymentCode}
                    </span>
                    <span className="font-semibold text-text-primary">
                      {pay.employeeName} ({pay.employeeCode})
                    </span>
                    <Badge tone="brand">
                      {SALARY_PAYMENT_KIND_LABELS[pay.paymentKind]}
                    </Badge>
                    {pay.isVoided && <Badge tone="danger">Voided</Badge>}
                  </div>
                  <p className="text-[11px] text-text-muted">
                    Paid {formatCalendarDate(pay.paymentDate)} ·{" "}
                    {PAYMENT_METHOD_LABELS[pay.paymentMethod]} ({pay.accountName})
                    {pay.referenceNumber ? ` · Ref: ${pay.referenceNumber}` : ""}
                  </p>
                  {pay.isVoided && pay.voidReason && (
                    <p className="text-status-danger">
                      Voided: {pay.voidReason}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      pay.isVoided
                        ? "text-text-muted line-through"
                        : "text-status-positive"
                    }`}
                  >
                    {formatPaiseToInr(pay.amountPaise)}
                  </span>
                  <ReceiptTriggerButton
                    count={pay.attachmentCount}
                    compact
                    onClick={() =>
                      setReceiptTarget({
                        transactionType: "SALARY_PAYMENT",
                        transactionPublicId: pay.publicId,
                        referenceCode: pay.paymentCode,
                        subtitle: `${pay.employeeName} · ${formatSalaryPeriod(pay.periodKey)}`,
                      })
                    }
                  />
                  {!pay.isVoided && (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setVoidTarget(pay)}
                    >
                      <Ban className="h-3 w-3" />
                      Void
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Modals */}
      <EditSalaryPeriodModal
        row={editPeriodTarget}
        onClose={() => setEditPeriodTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <RecordPeriodPayoutModal
        row={payPeriodTarget}
        accounts={accounts}
        businessDate={businessDate}
        onClose={() => setPayPeriodTarget(null)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <RecordAdvanceOrBonusModal
        open={advanceBonusOpen}
        periodKey={data.periodKey}
        employees={data.allEmployees}
        payrollRows={data.payrollRows}
        accounts={accounts}
        businessDate={businessDate}
        onClose={() => setAdvanceBonusOpen(false)}
        onSuccess={(msg) => setFeedback(msg)}
      />

      <VoidSalaryPaymentModal
        payment={voidTarget}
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

function EditSalaryPeriodModal({
  row,
  onClose,
  onSuccess,
}: {
  row: MonthlyPayrollRowDto | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  return (
    <Modal
      open={row !== null}
      onClose={onClose}
      title={row ? `Adjust Payroll · ${row.employeeName}` : "Adjust Payroll"}
      description="Authorized gross and deduction adjustments for this month only. Preserves employee salary revision history untouched."
      size="md"
    >
      {row && (
        <EditSalaryPeriodFormBody
          key={row.periodPublicId}
          row={row}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function EditSalaryPeriodFormBody({
  row,
  onClose,
  onSuccess,
}: {
  row: MonthlyPayrollRowDto;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [grossInr, setGrossInr] = useState(
    paiseToInputString(row.summary.grossSalaryPaise),
  );
  const [grossReason, setGrossReason] = useState(
    row.grossAdjustmentReason ?? "",
  );
  const [deductionsInr, setDeductionsInr] = useState(
    paiseToInputString(row.summary.deductionsPaise),
  );
  const [deductionReason, setDeductionReason] = useState(
    row.deductionReason ?? "",
  );
  const [notes, setNotes] = useState(row.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await updateSalaryPeriodAction({
        salaryPeriodPublicId: row.periodPublicId,
        grossSalaryInr: grossInr.trim(),
        grossAdjustmentReason: grossReason,
        deductionsInr: deductionsInr.trim(),
        deductionReason,
        notes,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to update payroll period.");
        return;
      }
      onClose();
      onSuccess(res.message ?? "Salary period updated.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
        Revision Base Rate:{" "}
        <strong className="font-mono text-text-primary tabular-nums">
          {formatPaiseToInr(row.baseRevisionSalaryPaise)}
        </strong>{" "}
        · Already Paid:{" "}
        <strong className="font-mono text-status-positive tabular-nums">
          {formatPaiseToInr(row.summary.paidTowardBasePaise)}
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
        <FormField label="Gross Salary (INR)" htmlFor="sp-gross" required>
          <Input
            id="sp-gross"
            inputMode="decimal"
            value={grossInr}
            onChange={(e) => setGrossInr(e.target.value)}
            required
          />
        </FormField>
        <FormField label="Deductions (INR)" htmlFor="sp-ded" required>
          <Input
            id="sp-ded"
            inputMode="decimal"
            value={deductionsInr}
            onChange={(e) => setDeductionsInr(e.target.value)}
            required
          />
        </FormField>
      </div>
      <FormField
        label="Gross Adjustment Reason"
        htmlFor="sp-gross-reason"
        hint="Required if gross differs from the revision base rate."
      >
        <Input
          id="sp-gross-reason"
          value={grossReason}
          onChange={(e) => setGrossReason(e.target.value)}
        />
      </FormField>
      <FormField
        label="Deduction Reason"
        htmlFor="sp-ded-reason"
        hint="Required if deductions > ₹0.00 (e.g. Unpaid leave, Salary advance recovery)."
      >
        <Input
          id="sp-ded-reason"
          value={deductionReason}
          onChange={(e) => setDeductionReason(e.target.value)}
        />
      </FormField>
      <FormField label="Notes" htmlFor="sp-notes">
        <Textarea
          id="sp-notes"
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
          Save Adjustments
        </Button>
      </div>
    </form>
  );
}

function RecordPeriodPayoutModal({
  row,
  accounts,
  businessDate,
  onClose,
  onSuccess,
}: {
  row: MonthlyPayrollRowDto | null;
  accounts: FinancialAccountOptionDto[];
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  return (
    <Modal
      open={row !== null}
      onClose={onClose}
      title={row ? `Pay Salary · ${row.employeeName}` : "Record Salary Payout"}
      description="Records actual cash outflow in the Company Cash Register and reduces remaining salary payable."
      size="lg"
    >
      {row && (
        <RecordPeriodPayoutFormBody
          key={row.periodPublicId}
          row={row}
          accounts={accounts}
          businessDate={businessDate}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function RecordPeriodPayoutFormBody({
  row,
  accounts,
  businessDate,
  onClose,
  onSuccess,
}: {
  row: MonthlyPayrollRowDto;
  accounts: FinancialAccountOptionDto[];
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const defaultKind: SalaryPaymentKind =
    row.summary.paidTowardBasePaise > 0 ? "PARTIAL" : "REGULAR";

  const [paymentKind, setPaymentKind] = useState<SalaryPaymentKind>(defaultKind);
  const [amountInr, setAmountInr] = useState(
    paiseToInputString(row.summary.remainingPayablePaise),
  );
  const [paymentDate, setPaymentDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("BANK_TRANSFER");
  const [accountPublicId, setAccountPublicId] = useState(() =>
    defaultAccountForMethod("BANK_TRANSFER", accounts),
  );
  const [manualAccount, setManualAccount] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const preview =
    amountInr.trim().length > 0
      ? tryParseInrToPaise(amountInr, { allowZero: false })
      : null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setUploadStatus(null);
    startTransition(async () => {
      const res = await createSalaryPaymentAction({
        employeePublicId: row.employeePublicId,
        salaryPeriodPublicId: row.periodPublicId,
        periodKey: row.periodKey,
        paymentKind,
        amountInr: amountInr.trim(),
        paymentDate,
        paymentMethod,
        accountPublicId,
        referenceNumber,
        notes,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Unable to record salary payout.");
        return;
      }

      let finalMessage = res.message ?? "Salary payout recorded.";
      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "SALARY_PAYMENT",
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
      <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
        Period:{" "}
        <strong className="text-text-primary">
          {formatSalaryPeriod(row.periodKey)}
        </strong>{" "}
        · Remaining Payable:{" "}
        <strong className="font-mono text-status-warning tabular-nums">
          {formatPaiseToInr(row.summary.remainingPayablePaise)}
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField label="Payout Kind" htmlFor="pay-kind" required>
          <Select
            id="pay-kind"
            value={paymentKind}
            onChange={(e) =>
              setPaymentKind(e.target.value as SalaryPaymentKind)
            }
          >
            {SALARY_PAYMENT_KINDS.filter(
              (k) => k === "REGULAR" || k === "PARTIAL" || k === "ADJUSTMENT",
            ).map((k) => (
              <option key={k} value={k}>
                {SALARY_PAYMENT_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Amount (INR)" htmlFor="pay-amount" required>
          <Input
            id="pay-amount"
            inputMode="decimal"
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            required
          />
        </FormField>
        <FormField label="Payment Date" htmlFor="pay-date" required>
          <Input
            id="pay-date"
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            required
          />
        </FormField>
      </div>
      {preview && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3 py-2 text-xs">
          {preview.ok ? (
            <span>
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Payment Method" htmlFor="pay-method" required>
          <Select
            id="pay-method"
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
        <FormField label="Paid From Account" htmlFor="pay-account" required>
          <Select
            id="pay-account"
            value={accountPublicId}
            onChange={(e) => {
              setAccountPublicId(e.target.value);
              setManualAccount(true);
            }}
          >
            {accounts.map((a) => (
              <option key={a.publicId} value={a.publicId}>
                {a.name} ({a.accountCode})
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField label="Reference #" htmlFor="pay-ref">
        <Input
          id="pay-ref"
          value={referenceNumber}
          onChange={(e) => setReferenceNumber(e.target.value)}
        />
      </FormField>
      <FormField label="Notes" htmlFor="pay-notes">
        <Textarea
          id="pay-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </FormField>
      <ReceiptDropzoneInput
        files={receiptFiles}
        onChange={setReceiptFiles}
        disabled={isPending}
        label="Attach Payout Slip / Receipt (Optional)"
      />
      {uploadStatus && (
        <div className="rounded-lg border border-brand-primary/35 bg-brand-muted/30 px-3.5 py-2 text-xs text-brand-accent">
          {uploadStatus}
        </div>
      )}
      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={isPending}>
          Record Salary Payout
        </Button>
      </div>
    </form>
  );
}

function RecordAdvanceOrBonusModal({
  open,
  periodKey,
  employees,
  payrollRows,
  accounts,
  businessDate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  periodKey: string;
  employees: MonthlySalaryWorkspaceDto["allEmployees"];
  payrollRows: MonthlyPayrollRowDto[];
  accounts: FinancialAccountOptionDto[];
  businessDate: string;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [employeePublicId, setEmployeePublicId] = useState(
    employees[0]?.publicId ?? "",
  );
  const [paymentKind, setPaymentKind] = useState<"ADVANCE" | "BONUS">("ADVANCE");
  const [amountInr, setAmountInr] = useState("");
  const [paymentDate, setPaymentDate] = useState(businessDate);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
  const [accountPublicId, setAccountPublicId] = useState(() =>
    defaultAccountForMethod("UPI", accounts),
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setUploadStatus(null);
    const matchingPeriod = payrollRows.find(
      (r) => r.employeePublicId === employeePublicId,
    );
    startTransition(async () => {
      const res = await createSalaryPaymentAction({
        employeePublicId,
        salaryPeriodPublicId: matchingPeriod?.periodPublicId ?? null,
        periodKey,
        paymentKind,
        amountInr: amountInr.trim(),
        paymentDate,
        paymentMethod,
        accountPublicId,
        referenceNumber,
        notes,
      });
      if (!res.ok || !res.data) {
        setError(res.error ?? "Unable to record payout.");
        return;
      }

      let finalMessage = res.message ?? "Advance/Bonus payout recorded.";
      if (receiptFiles.length > 0) {
        setUploadStatus(`Uploading ${receiptFiles.length} receipt(s)...`);
        const uploaded = await uploadMultipleReceiptsToTransaction({
          files: receiptFiles,
          transactionType: "SALARY_PAYMENT",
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

      setAmountInr("");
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
      title="Record Salary Advance or Bonus"
      description="Posts an immediate cash outflow to the Company Cash Register. Recover advances via period deductions so cash is never double-counted."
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
          <FormField label="Employee" htmlFor="ab-emp" required>
            <Select
              id="ab-emp"
              value={employeePublicId}
              onChange={(e) => setEmployeePublicId(e.target.value)}
            >
              {employees.map((e) => (
                <option key={e.publicId} value={e.publicId}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Kind" htmlFor="ab-kind" required>
            <Select
              id="ab-kind"
              value={paymentKind}
              onChange={(e) =>
                setPaymentKind(e.target.value as "ADVANCE" | "BONUS")
              }
            >
              <option value="ADVANCE">Salary Advance</option>
              <option value="BONUS">Bonus</option>
            </Select>
          </FormField>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Amount (INR)" htmlFor="ab-amt" required>
            <Input
              id="ab-amt"
              inputMode="decimal"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Payment Date" htmlFor="ab-date" required>
            <Input
              id="ab-date"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              required
            />
          </FormField>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Method" htmlFor="ab-method" required>
            <Select
              id="ab-method"
              value={paymentMethod}
              onChange={(e) => {
                const next = e.target.value as PaymentMethod;
                setPaymentMethod(next);
                setAccountPublicId(defaultAccountForMethod(next, accounts));
              }}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Account" htmlFor="ab-acc" required>
            <Select
              id="ab-acc"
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
        </div>
        <FormField label="Reference #" htmlFor="ab-ref">
          <Input
            id="ab-ref"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
          />
        </FormField>
        <FormField label="Notes" htmlFor="ab-notes">
          <Textarea
            id="ab-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
        <ReceiptDropzoneInput
          files={receiptFiles}
          onChange={setReceiptFiles}
          disabled={isPending}
          label="Attach Receipt / Proof (Optional)"
        />
        {uploadStatus && (
          <div className="rounded-lg border border-brand-primary/35 bg-brand-muted/30 px-3.5 py-2 text-xs text-brand-accent">
            {uploadStatus}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            Record {paymentKind === "ADVANCE" ? "Advance" : "Bonus"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VoidSalaryPaymentModal({
  payment,
  onClose,
  onSuccess,
}: {
  payment: MonthlySalaryPaymentDto | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [voidReason, setVoidReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!payment) return;
    setError(null);
    startTransition(async () => {
      const res = await voidSalaryPaymentAction({
        employeePublicId: payment.employeePublicId,
        paymentPublicId: payment.publicId,
        voidReason: voidReason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to void salary payment.");
        return;
      }
      setVoidReason("");
      onClose();
      onSuccess(res.message ?? "Salary payment voided and reversed.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={payment !== null}
      onClose={onClose}
      title={payment ? `Void ${payment.paymentCode}` : "Void Salary Payment"}
      description="Posts a compensating INFLOW reversal to the Cash Register on today's IST date and restores remaining salary payable."
      size="sm"
    >
      {payment && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 p-3 text-xs">
            <div className="flex justify-between font-mono font-semibold">
              <span className="text-brand-accent">{payment.paymentCode}</span>
              <span className="text-status-positive">
                {formatPaiseToInr(payment.amountPaise)}
              </span>
            </div>
            <p className="mt-1 text-text-secondary">
              {payment.employeeName} · {formatSalaryPeriod(payment.periodKey)}
            </p>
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
            htmlFor="void-sal-reason"
            required
            hint="Minimum 5 characters."
          >
            <Textarea
              id="void-sal-reason"
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              required
              maxLength={500}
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
              Confirm Void & Reversal
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
