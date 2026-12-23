"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, TrendingUp, UserCheck } from "lucide-react";
import { EMPLOYEE_STATUSES, type EmployeeStatus } from "@/lib/constants/enums";
import {
  formatCalendarDate,
  formatSalaryPeriod,
  getEffectivePayrollPeriodForRevision,
  isValidCalendarDate,
} from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import {
  EMPLOYEE_STATUS_LABELS,
  SALARY_PAYMENT_KIND_LABELS,
  SALARY_PERIOD_STATUS_LABELS,
} from "@/lib/validators/employees";
import { PAYMENT_METHOD_LABELS } from "@/lib/validators/finance";
import {
  createSalaryRevisionAction,
  updateEmployeeAction,
} from "@/server/actions/employees";
import type {
  EmployeeProfileDto,
  LinkableUserOptionDto,
} from "@/server/queries/employees";
import {
  ReceiptAttachmentsModal,
  ReceiptTriggerButton,
  type ReceiptModalTarget,
} from "@/components/attachments/ReceiptAttachmentsModal";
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

export function EmployeeDetailClient({
  data,
  users,
  businessDate,
}: {
  data: EmployeeProfileDto;
  users: LinkableUserOptionDto[];
  businessDate: string;
}) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [revOpen, setRevOpen] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptModalTarget | null>(
    null,
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const { employee } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={employee.fullName}
        description={`${employee.employeeCode} · ${employee.designation}${employee.department ? ` · ${employee.department}` : ""}`}
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Employees", href: "/employees" },
          { label: employee.employeeCode },
        ]}
        badge={
          <Badge
            tone={
              employee.employmentStatus === "ACTIVE"
                ? "positive"
                : employee.employmentStatus === "EXITED"
                  ? "danger"
                  : "warning"
            }
          >
            {EMPLOYEE_STATUS_LABELS[employee.employmentStatus]}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Profile
            </Button>
            <Button type="button" size="sm" onClick={() => setRevOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Salary Revision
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

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Current Monthly Salary
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {data.currentMonthlySalaryPaise !== null
                ? formatPaiseToInr(data.currentMonthlySalaryPaise)
                : "Not Set"}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.revisions.length} revision record(s)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Total Salary Accrued
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-text-primary">
              {formatPaiseToInr(data.totals.totalAccruedPaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Across {data.periods.length} payroll period(s)
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Total Paid Toward Base
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-status-positive tabular-nums">
              {formatPaiseToInr(data.totals.totalPaidTowardBasePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Advances: {formatPaiseToInr(data.totals.totalAdvancesPaidPaise)} ·
              Bonus: {formatPaiseToInr(data.totals.totalBonusesPaidPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <span className="text-xs uppercase tracking-wider text-text-muted">
              Remaining Payable
            </span>
            <p
              className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                data.totals.totalRemainingPayablePaise > 0
                  ? "text-status-warning"
                  : "text-status-positive"
              }`}
            >
              {formatPaiseToInr(data.totals.totalRemainingPayablePaise)}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              <Link
                href="/finance/salaries"
                className="text-brand-accent hover:underline"
              >
                Manage payouts in Salaries →
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Profile Details & Effective-Dated Salary Revision History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Staff Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-muted">App Login</span>
              {employee.linkedUser ? (
                <Badge tone="brand">
                  <UserCheck className="h-3 w-3" />@{employee.linkedUser.username}
                </Badge>
              ) : (
                <span className="text-text-secondary">No app login</span>
              )}
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-muted">Joining Date</span>
              <span className="font-mono text-text-primary">
                {formatCalendarDate(employee.joiningDate)}
              </span>
            </div>
            {employee.exitDate && (
              <div className="flex justify-between border-b border-border-subtle pb-2">
                <span className="text-text-muted">Exit Date</span>
                <span className="font-mono text-status-danger">
                  {formatCalendarDate(employee.exitDate)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-muted">Email</span>
              <span className="text-text-primary">{employee.email ?? "—"}</span>
            </div>
            <div className="flex justify-between border-b border-border-subtle pb-2">
              <span className="text-text-muted">Phone</span>
              <span className="font-mono text-text-primary">
                {employee.phone ?? "—"}
              </span>
            </div>
            {employee.notes && (
              <div className="pt-1">
                <p className="text-text-muted">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-text-secondary">
                  {employee.notes}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Immutable Salary Revision History</CardTitle>
                <CardDescription>
                  Historical salary rates are never overwritten. Mid-month
                  revisions apply starting the 1st of the following month (no
                  automatic pro-rata).
                </CardDescription>
              </div>
              <Button type="button" size="sm" onClick={() => setRevOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                New Revision
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.revisions.length === 0 ? (
              <EmptyState
                icon={<TrendingUp className="h-5 w-5" />}
                title="No salary revisions recorded"
                description="Add an initial monthly salary revision to enable payroll generation for this employee."
                action={
                  <Button type="button" size="sm" onClick={() => setRevOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Set Initial Monthly Salary
                  </Button>
                }
              />
            ) : (
              data.revisions.map((rev) => (
                <div
                  key={rev.publicId}
                  className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold text-text-primary tabular-nums">
                        {formatPaiseToInr(rev.monthlySalaryPaise)} / month
                      </span>
                      {rev.isCurrent && <Badge tone="positive">Current</Badge>}
                      <Badge tone="brand">
                        Payroll from{" "}
                        {formatSalaryPeriod(rev.effectivePayrollPeriod)}
                      </Badge>
                    </div>
                    <p className="text-text-secondary">{rev.revisionReason}</p>
                    <p className="font-mono text-[11px] text-text-muted">
                      Effective {formatCalendarDate(rev.effectiveFrom)} →{" "}
                      {rev.effectiveTo
                        ? formatCalendarDate(rev.effectiveTo)
                        : "Present"}
                      {rev.recordedBy ? ` · by @${rev.recordedBy.username}` : ""}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Payroll Periods & Payout History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Monthly Salary Periods ({data.periods.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {data.periods.length === 0 ? (
              <p className="text-text-muted">No monthly payroll periods yet.</p>
            ) : (
              data.periods.map((p) => (
                <div
                  key={p.publicId}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-text-primary">
                        {formatSalaryPeriod(p.periodKey)}
                      </span>
                      <Badge
                        tone={
                          p.summary.status === "PAID"
                            ? "positive"
                            : p.summary.status === "PARTIALLY_PAID"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {SALARY_PERIOD_STATUS_LABELS[p.summary.status]}
                      </Badge>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-text-muted">
                      Net: {formatPaiseToInr(p.summary.netPayablePaise)} · Paid:{" "}
                      {formatPaiseToInr(p.summary.paidTowardBasePaise)}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-[11px] text-text-muted">Remaining</p>
                    <p
                      className={`font-bold ${
                        p.summary.remainingPayablePaise > 0
                          ? "text-status-warning"
                          : "text-status-positive"
                      }`}
                    >
                      {formatPaiseToInr(p.summary.remainingPayablePaise)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Salary Disbursements ({data.payments.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {data.payments.length === 0 ? (
              <p className="text-text-muted">No salary payouts recorded yet.</p>
            ) : (
              data.payments.map((pay) => (
                <div
                  key={pay.publicId}
                  className={`flex items-center justify-between rounded-lg border border-border-subtle bg-bg-canvas/60 p-3 ${
                    pay.isVoided ? "opacity-65" : ""
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-brand-accent">
                        {pay.paymentCode}
                      </span>
                      <Badge tone="brand">
                        {SALARY_PAYMENT_KIND_LABELS[pay.paymentKind]}
                      </Badge>
                      {pay.isVoided && <Badge tone="danger">Voided</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-text-muted">
                      {formatCalendarDate(pay.paymentDate)} ·{" "}
                      {formatSalaryPeriod(pay.periodKey)} ·{" "}
                      {PAYMENT_METHOD_LABELS[pay.paymentMethod]} ({pay.accountName})
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`font-mono font-bold tabular-nums ${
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
                          subtitle: `${employee.fullName} · ${formatSalaryPeriod(pay.periodKey)}`,
                        })
                      }
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Employee Modal */}
      <EditEmployeeModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        employee={employee}
        users={users}
        onSuccess={(msg) => setFeedback(msg)}
      />

      {/* Add Salary Revision Modal */}
      <AddSalaryRevisionModal
        open={revOpen}
        onClose={() => setRevOpen(false)}
        employeePublicId={employee.publicId}
        employeeName={employee.fullName}
        hasExistingRevisions={data.revisions.length > 0}
        defaultEffectiveFrom={`${businessDate.slice(0, 7)}-01`}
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

function EditEmployeeModal({
  open,
  onClose,
  employee,
  users,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  employee: EmployeeProfileDto["employee"];
  users: LinkableUserOptionDto[];
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fullName, setFullName] = useState(employee.fullName);
  const [designation, setDesignation] = useState(employee.designation);
  const [department, setDepartment] = useState(employee.department ?? "");
  const [linkedUserPublicId, setLinkedUserPublicId] = useState(
    employee.linkedUser?.publicId ?? "",
  );
  const [email, setEmail] = useState(employee.email ?? "");
  const [phone, setPhone] = useState(employee.phone ?? "");
  const [employmentStatus, setEmploymentStatus] = useState<EmployeeStatus>(
    employee.employmentStatus,
  );
  const [joiningDate, setJoiningDate] = useState(employee.joiningDate);
  const [exitDate, setExitDate] = useState(employee.exitDate ?? "");
  const [notes, setNotes] = useState(employee.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const linkOptions = users.filter(
    (u) =>
      u.linkedEmployeeCode === null ||
      u.linkedEmployeeCode === employee.employeeCode,
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await updateEmployeeAction({
        employeePublicId: employee.publicId,
        fullName: fullName.trim(),
        designation: designation.trim(),
        department,
        linkedUserPublicId: linkedUserPublicId || null,
        email,
        phone,
        employmentStatus,
        joiningDate,
        exitDate: exitDate || null,
        notes,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to update employee.");
        return;
      }
      onClose();
      onSuccess(res.message ?? "Employee updated.");
      router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Edit Employee Profile" size="lg">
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
          <FormField label="Full Name" htmlFor="edit-emp-name" required>
            <Input
              id="edit-emp-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Designation" htmlFor="edit-emp-desig" required>
            <Input
              id="edit-emp-desig"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Department" htmlFor="edit-emp-dept">
            <Input
              id="edit-emp-dept"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            />
          </FormField>
          <FormField label="Status" htmlFor="edit-emp-status" required>
            <Select
              id="edit-emp-status"
              value={employmentStatus}
              onChange={(e) =>
                setEmploymentStatus(e.target.value as EmployeeStatus)
              }
            >
              {EMPLOYEE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {EMPLOYEE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Joining Date" htmlFor="edit-emp-join" required>
            <Input
              id="edit-emp-join"
              type="date"
              value={joiningDate}
              onChange={(e) => setJoiningDate(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Exit Date" htmlFor="edit-emp-exit">
            <Input
              id="edit-emp-exit"
              type="date"
              value={exitDate}
              onChange={(e) => setExitDate(e.target.value)}
            />
          </FormField>
        </div>

        <FormField label="Linked Login Account" htmlFor="edit-emp-user">
          <Select
            id="edit-emp-user"
            value={linkedUserPublicId}
            onChange={(e) => setLinkedUserPublicId(e.target.value)}
          >
            <option value="">No linked application login</option>
            {linkOptions.map((u) => (
              <option key={u.publicId} value={u.publicId}>
                {u.displayName} (@{u.username} · {u.role})
              </option>
            ))}
          </Select>
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Email" htmlFor="edit-emp-email">
            <Input
              id="edit-emp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField label="Phone" htmlFor="edit-emp-phone">
            <Input
              id="edit-emp-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </FormField>
        </div>

        <FormField label="Notes" htmlFor="edit-emp-notes">
          <Textarea
            id="edit-emp-notes"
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
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AddSalaryRevisionModal({
  open,
  onClose,
  employeePublicId,
  employeeName,
  hasExistingRevisions,
  defaultEffectiveFrom,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  employeePublicId: string;
  employeeName: string;
  hasExistingRevisions: boolean;
  defaultEffectiveFrom: string;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [monthlySalaryInr, setMonthlySalaryInr] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(defaultEffectiveFrom);
  const [revisionReason, setRevisionReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const effectivePeriodPreview = isValidCalendarDate(effectiveFrom)
    ? getEffectivePayrollPeriodForRevision(effectiveFrom, !hasExistingRevisions)
    : null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createSalaryRevisionAction({
        employeePublicId,
        monthlySalaryInr: monthlySalaryInr.trim(),
        effectiveFrom,
        revisionReason: revisionReason.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to record salary revision.");
        return;
      }
      setMonthlySalaryInr("");
      setRevisionReason("");
      onClose();
      onSuccess(res.message ?? "Salary revision recorded.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Add Salary Revision · ${employeeName}`}
      description="Appends an immutable revision without overwriting historical salary rates. Mid-month revisions apply starting the 1st of the following month."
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
          <FormField
            label="New Monthly Salary (INR)"
            htmlFor="rev-salary"
            required
          >
            <Input
              id="rev-salary"
              inputMode="decimal"
              value={monthlySalaryInr}
              onChange={(e) => setMonthlySalaryInr(e.target.value)}
              placeholder="e.g. 30000.00"
              required
            />
          </FormField>
          <FormField label="Effective-From Date" htmlFor="rev-date" required>
            <Input
              id="rev-date"
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              required
            />
          </FormField>
        </div>

        {effectivePeriodPreview && (
          <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3.5 py-2 text-xs text-text-secondary">
            Effective payroll start month:{" "}
            <strong className="font-mono text-brand-accent">
              {formatSalaryPeriod(effectivePeriodPreview)} ({effectivePeriodPreview})
            </strong>
            {hasExistingRevisions && effectiveFrom.slice(8, 10) !== "01" && (
              <span className="ml-1 text-status-warning">
                (mid-month revision applies from next month — no automatic
                pro-rata)
              </span>
            )}
          </div>
        )}

        <FormField label="Revision Reason" htmlFor="rev-reason" required>
          <Input
            id="rev-reason"
            value={revisionReason}
            onChange={(e) => setRevisionReason(e.target.value)}
            placeholder="e.g. Annual increment, Role promotion"
            required
            maxLength={300}
          />
        </FormField>

        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            Save Immutable Revision
          </Button>
        </div>
      </form>
    </Modal>
  );
}
