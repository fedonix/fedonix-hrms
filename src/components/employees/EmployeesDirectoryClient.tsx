"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Search, UserCheck, Users } from "lucide-react";
import { EMPLOYEE_STATUSES, type EmployeeStatus } from "@/lib/constants/enums";
import { formatCalendarDate } from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import { EMPLOYEE_STATUS_LABELS } from "@/lib/validators/employees";
import { createEmployeeAction } from "@/server/actions/employees";
import type {
  EmployeeListRowDto,
  LinkableUserOptionDto,
} from "@/server/queries/employees";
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

function statusTone(status: EmployeeStatus) {
  if (status === "ACTIVE") return "positive" as const;
  if (status === "ON_LEAVE") return "warning" as const;
  if (status === "EXITED") return "danger" as const;
  return "neutral" as const;
}

export function EmployeesDirectoryClient({
  data,
  users,
  filters,
  businessDate,
}: {
  data: {
    items: EmployeeListRowDto[];
    counts: {
      total: number;
      active: number;
      onLeave: number;
      inactive: number;
      exited: number;
      linked: number;
      staffOnly: number;
    };
  };
  users: LinkableUserOptionDto[];
  filters: {
    q: string;
    status: "ALL" | EmployeeStatus;
    linked: "ALL" | "LINKED" | "UNLINKED";
  };
  businessDate: string;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [q, setQ] = useState(filters.q);
  const [status, setStatus] = useState(filters.status);
  const [linked, setLinked] = useState(filters.linked);

  function applyFilters(e: FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (status !== "ALL") params.set("status", status);
    if (linked !== "ALL") params.set("linked", linked);
    const qs = params.toString();
    router.push(`/employees${qs ? `?${qs}` : ""}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Directory"
        description="Company staff profiles decoupled from login accounts. Supports linked internal users and staff without application logins."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Employees" },
        ]}
        actions={
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Employee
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

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <span className="text-[11px] uppercase tracking-wider text-text-muted">
              Total Staff
            </span>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
              {data.counts.total}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {data.counts.active} active · {data.counts.exited} exited
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-[11px] uppercase tracking-wider text-text-muted">
              Active / On Leave
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-status-positive tabular-nums">
              {data.counts.active + data.counts.onLeave}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Eligible for monthly payroll
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-[11px] uppercase tracking-wider text-text-muted">
              Linked Login Accounts
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-brand-accent tabular-nums">
              {data.counts.linked}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Connected to FEDONIX users
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <span className="text-[11px] uppercase tracking-wider text-text-muted">
              Staff Without Login
            </span>
            <p className="mt-2 font-mono text-2xl font-bold text-status-info tabular-nums">
              {data.counts.staffOnly}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Payroll-tracked staff profiles
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={applyFilters}
            className="grid grid-cols-1 gap-3 sm:grid-cols-4"
          >
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, code, designation..."
            />
            <Select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "ALL" | EmployeeStatus)
              }
            >
              <option value="ALL">All Statuses</option>
              {EMPLOYEE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {EMPLOYEE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select
              value={linked}
              onChange={(e) =>
                setLinked(e.target.value as "ALL" | "LINKED" | "UNLINKED")
              }
            >
              <option value="ALL">All Staff Types</option>
              <option value="LINKED">Linked to App Login</option>
              <option value="UNLINKED">No App Login</option>
            </Select>
            <div className="flex gap-2">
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
                  setStatus("ALL");
                  setLinked("ALL");
                  router.push("/employees");
                }}
              >
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Roster */}
      <Card>
        <CardHeader>
          <CardTitle>Staff Roster ({data.items.length})</CardTitle>
          <CardDescription>
            Click any employee to inspect contact details, effective-dated
            salary revisions, and payout history.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {data.items.length === 0 ? (
            <div className="p-5 sm:p-0">
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="No employees added yet"
                description="Add existing company members (optionally linking their login account) or payroll-only staff members to manage salary revisions and monthly payroll."
                action={
                  <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    Add First Employee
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
                        Employee
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Role & Department
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        App Account
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Joined
                      </th>
                      <th className="px-3 py-3 text-right font-semibold uppercase tracking-wider">
                        Current Salary
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.items.map((emp) => (
                      <tr
                        key={emp.publicId}
                        className="hover:bg-bg-elevated/40 transition-colors"
                      >
                        <td className="px-3 py-3.5">
                          <Link
                            href={`/employees/${emp.publicId}`}
                            className="font-semibold text-brand-accent hover:underline"
                          >
                            {emp.fullName}
                          </Link>
                          <p className="font-mono text-[11px] text-text-muted">
                            {emp.employeeCode}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="text-text-primary">{emp.designation}</p>
                          {emp.department && (
                            <p className="text-[11px] text-text-muted">
                              {emp.department}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          {emp.linkedUser ? (
                            <Badge tone="brand">
                              <UserCheck className="h-3 w-3" />@
                              {emp.linkedUser.username}
                            </Badge>
                          ) : (
                            <Badge tone="neutral">No App Login</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 font-mono text-text-secondary">
                          {formatCalendarDate(emp.joiningDate)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-semibold tabular-nums">
                          {emp.currentMonthlySalaryPaise !== null ? (
                            formatPaiseToInr(emp.currentMonthlySalaryPaise)
                          ) : (
                            <span className="text-text-muted">Not set</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5">
                          <Badge tone={statusTone(emp.employmentStatus)}>
                            {EMPLOYEE_STATUS_LABELS[emp.employmentStatus]}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border-subtle md:hidden">
                {data.items.map((emp) => (
                  <Link
                    key={emp.publicId}
                    href={`/employees/${emp.publicId}`}
                    className="block space-y-2 p-4 text-xs hover:bg-bg-elevated/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-brand-accent">
                          {emp.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-text-muted">
                          {emp.employeeCode} · {emp.designation}
                        </p>
                      </div>
                      <Badge tone={statusTone(emp.employmentStatus)}>
                        {EMPLOYEE_STATUS_LABELS[emp.employmentStatus]}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between text-text-secondary">
                      <span>
                        {emp.linkedUser
                          ? `@${emp.linkedUser.username}`
                          : "No app login"}
                      </span>
                      <span className="font-mono font-semibold text-text-primary tabular-nums">
                        {emp.currentMonthlySalaryPaise !== null
                          ? formatPaiseToInr(emp.currentMonthlySalaryPaise)
                          : "Salary not set"}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <AddEmployeeModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        users={users}
        businessDate={businessDate}
        onSuccess={(msg) => setFeedback(msg)}
      />
    </div>
  );
}

function AddEmployeeModal({
  open,
  onClose,
  users,
  businessDate,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  users: LinkableUserOptionDto[];
  businessDate: string;
  onSuccess: (msg: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fullName, setFullName] = useState("");
  const [designation, setDesignation] = useState("");
  const [department, setDepartment] = useState("");
  const [linkedUserPublicId, setLinkedUserPublicId] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [joiningDate, setJoiningDate] = useState(businessDate);
  const [initialMonthlySalaryInr, setInitialMonthlySalaryInr] = useState("");
  const [initialSalaryReason, setInitialSalaryReason] = useState(
    "Initial joining salary",
  );
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const availableUsers = users.filter((u) => u.linkedEmployeeCode === null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createEmployeeAction({
        fullName: fullName.trim(),
        designation: designation.trim(),
        department,
        linkedUserPublicId: linkedUserPublicId || null,
        email,
        phone,
        joiningDate,
        initialMonthlySalaryInr: initialMonthlySalaryInr.trim() || null,
        initialSalaryReason,
        notes,
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to create employee.");
        return;
      }
      setFullName("");
      setDesignation("");
      setDepartment("");
      setLinkedUserPublicId("");
      setEmail("");
      setPhone("");
      setInitialMonthlySalaryInr("");
      setNotes("");
      onClose();
      onSuccess(res.message ?? "Employee created.");
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Employee"
      description="Add an employee to the company staff roster. Linking an application login account is optional."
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
          <FormField label="Full Name" htmlFor="emp-name" required>
            <Input
              id="emp-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Designation" htmlFor="emp-desig" required>
            <Input
              id="emp-desig"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g. Full-Stack Developer, Designer"
              required
            />
          </FormField>
          <FormField label="Department" htmlFor="emp-dept">
            <Input
              id="emp-dept"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Optional (e.g. Engineering)"
            />
          </FormField>
          <FormField label="Joining Date" htmlFor="emp-join" required>
            <Input
              id="emp-join"
              type="date"
              value={joiningDate}
              onChange={(e) => setJoiningDate(e.target.value)}
              required
            />
          </FormField>
        </div>

        <FormField
          label="Optional Linked Login Account"
          htmlFor="emp-user"
          hint="Leave blank for staff who do not need an HRMS login account."
        >
          <Select
            id="emp-user"
            value={linkedUserPublicId}
            onChange={(e) => {
              const val = e.target.value;
              setLinkedUserPublicId(val);
              if (val && !fullName) {
                const u = availableUsers.find((x) => x.publicId === val);
                if (u) setFullName(u.displayName);
              }
            }}
          >
            <option value="">No linked application login</option>
            {availableUsers.map((u) => (
              <option key={u.publicId} value={u.publicId}>
                {u.displayName} (@{u.username} · {u.role})
              </option>
            ))}
          </Select>
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Email" htmlFor="emp-email">
            <Input
              id="emp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </FormField>
          <FormField label="Phone" htmlFor="emp-phone">
            <Input
              id="emp-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </FormField>
        </div>

        <div className="rounded-xl border border-border-subtle bg-bg-canvas/60 p-4 space-y-3">
          <p className="text-xs font-semibold text-text-primary">
            Initial Monthly Salary (Optional — creates immutable revision #1)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              label="Monthly Salary (INR)"
              htmlFor="emp-init-sal"
              hint="Optional; can also be added later on the employee profile."
            >
              <Input
                id="emp-init-sal"
                inputMode="decimal"
                value={initialMonthlySalaryInr}
                onChange={(e) => setInitialMonthlySalaryInr(e.target.value)}
                placeholder="e.g. 25000.00"
              />
            </FormField>
            <FormField label="Revision Reason" htmlFor="emp-init-reason">
              <Input
                id="emp-init-reason"
                value={initialSalaryReason}
                onChange={(e) => setInitialSalaryReason(e.target.value)}
              />
            </FormField>
          </div>
        </div>

        <FormField label="Notes" htmlFor="emp-notes">
          <Textarea
            id="emp-notes"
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
            Create Employee
          </Button>
        </div>
      </form>
    </Modal>
  );
}
