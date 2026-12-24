"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  Layers,
  MessageSquareShare,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  SIMPLIFIED_PROJECT_STATUSES,
  type SimplifiedProjectStatus,
} from "@/db/schema/simplified";
import {
  calculateSimplifiedProjectFinance,
  formatPaiseToInr,
  paiseToInputString,
} from "@/lib/money-simplified";
import {
  addProjectCustomFieldAction,
  addProjectExpenseAction,
  addProjectPaymentAction,
  archiveSimplifiedProjectAction,
  deleteProjectCustomFieldAction,
  deleteProjectExpenseAction,
  deleteProjectPaymentAction,
  updateProjectCustomFieldAction,
  updateProjectExpenseAction,
  updateProjectPaymentAction,
  updateSimplifiedProjectAction,
} from "@/server/actions/simplified-projects";
import type {
  SimplifiedCustomFieldDto,
  SimplifiedExpenseDto,
  SimplifiedPaymentDto,
  SimplifiedProjectWorkspaceDto,
} from "@/server/queries/simplified-projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { HandoverNoteModal } from "@/components/projects/HandoverNoteModal";
import { ProjectCredentialsSection } from "@/components/projects/ProjectCredentialsSection";

type WorkspaceTab = "overview" | "fields" | "finance" | "credentials";

const EXPENSE_CATEGORIES = [
  "Commission",
  "Domain / Hosting",
  "Software / API",
  "Design / Assets",
  "Outsourcing",
  "Other",
] as const;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeIdempotencyKey(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function SimplifiedProjectWorkspaceClient({
  initialWorkspace,
}: {
  initialWorkspace: SimplifiedProjectWorkspaceDto;
}) {
  const [project, setProject] = useState(initialWorkspace.project);
  const [customFields, setCustomFields] = useState<SimplifiedCustomFieldDto[]>(
    initialWorkspace.customFields,
  );
  const [payments, setPayments] = useState<SimplifiedPaymentDto[]>(
    initialWorkspace.payments,
  );
  const [expenses, setExpenses] = useState<SimplifiedExpenseDto[]>(
    initialWorkspace.expenses,
  );
  const [credentials, setCredentials] = useState(initialWorkspace.credentials);
  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Live BigInt recalculation whenever payments, expenses, or contract change
  const finance = useMemo(
    () =>
      calculateSimplifiedProjectFinance({
        contractAmountPaise: project.contractAmountPaise,
        paymentAmountsPaise: payments.map((p) => p.amountPaise),
        expenses: expenses.map((e) => ({
          amountPaise: e.amountPaise,
          category: e.category,
        })),
      }),
    [project.contractAmountPaise, payments, expenses],
  );

  // Overview edit state
  const [editingOverview, setEditingOverview] = useState(false);
  const [ovName, setOvName] = useState(project.name);
  const [ovStatus, setOvStatus] = useState<SimplifiedProjectStatus>(
    project.status,
  );
  const [ovStart, setOvStart] = useState(project.startDate ?? "");
  const [ovEnd, setOvEnd] = useState(project.completionDate ?? "");
  const [ovUrl, setOvUrl] = useState(project.websiteUrl ?? "");
  const [ovBda, setOvBda] = useState(project.bdaExecutiveName ?? "");
  const [ovContract, setOvContract] = useState(
    paiseToInputString(project.contractAmountPaise),
  );
  const [ovDesc, setOvDesc] = useState(project.description ?? "");
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Custom field state
  const [showAddFieldModal, setShowAddFieldModal] = useState(false);
  const [newFieldName, setNewFieldName] = useState("");
  const [newFieldValue, setNewFieldValue] = useState("");
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editFieldName, setEditFieldName] = useState("");
  const [editFieldValue, setEditFieldValue] = useState("");

  // Payment form state
  const [paymentFormMode, setPaymentFormMode] = useState<
    "add" | "edit" | null
  >(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payMethod, setPayMethod] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payDesc, setPayDesc] = useState("");
  const [payIdempotency, setPayIdempotency] = useState(makeIdempotencyKey());
  const [deletePaymentId, setDeletePaymentId] = useState<string | null>(null);

  // Expense form state
  const [expenseFormMode, setExpenseFormMode] = useState<
    "add" | "edit" | null
  >(null);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expCategory, setExpCategory] = useState("Commission");
  const [expRecipient, setExpRecipient] = useState("");
  const [expDate, setExpDate] = useState(todayIsoDate());
  const [expNotes, setExpNotes] = useState("");
  const [expIdempotency, setExpIdempotency] = useState(makeIdempotencyKey());
  const [deleteExpenseId, setDeleteExpenseId] = useState<string | null>(null);

  // --- Handlers ---

  function handleSaveOverview(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateSimplifiedProjectAction({
        projectPublicId: project.publicId,
        name: ovName,
        status: ovStatus,
        startDate: ovStart,
        completionDate: ovEnd,
        websiteUrl: ovUrl,
        bdaExecutiveName: ovBda,
        contractAmountInr: ovContract,
        description: ovDesc,
      });
      if (!res.ok || !res.data) {
        setFeedback({ type: "error", text: res.error ?? "Update failed." });
        return;
      }
      setProject((prev) => ({
        ...prev,
        name: ovName,
        status: ovStatus,
        startDate: ovStart || null,
        completionDate: ovEnd || null,
        websiteUrl: ovUrl || null,
        bdaExecutiveName: ovBda.trim() || null,
        description: ovDesc || null,
        contractAmountPaise: res.data!.contractAmountPaise,
      }));
      setEditingOverview(false);
      setFeedback({ type: "ok", text: res.message ?? "Project updated." });
    });
  }

  function handleArchiveProject() {
    setFeedback(null);
    startTransition(async () => {
      const res = await archiveSimplifiedProjectAction(project.publicId);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error ?? "Archive failed." });
        return;
      }
      setProject((prev) => ({ ...prev, status: "ARCHIVED" }));
      setConfirmArchive(false);
      setFeedback({ type: "ok", text: res.message ?? "Project archived." });
    });
  }

  function handleAddField(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await addProjectCustomFieldAction({
        projectPublicId: project.publicId,
        fieldName: newFieldName,
        fieldValue: newFieldValue,
      });
      if (!res.ok || !res.data?.field) {
        setFeedback({ type: "error", text: res.error ?? "Could not add field." });
        return;
      }
      setCustomFields((prev) => [...prev, res.data!.field]);
      setNewFieldName("");
      setNewFieldValue("");
      setShowAddFieldModal(false);
      setFeedback({ type: "ok", text: "Custom field added." });
    });
  }

  function handleSaveField(e: FormEvent) {
    e.preventDefault();
    if (!editingFieldId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProjectCustomFieldAction({
        fieldPublicId: editingFieldId,
        fieldName: editFieldName,
        fieldValue: editFieldValue,
      });
      if (!res.ok || !res.data?.field) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not update field.",
        });
        return;
      }
      setCustomFields((prev) =>
        prev.map((f) =>
          f.publicId === editingFieldId ? res.data!.field : f,
        ),
      );
      setEditingFieldId(null);
      setFeedback({ type: "ok", text: "Custom field updated." });
    });
  }

  function handleDeleteField(fieldPublicId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteProjectCustomFieldAction(fieldPublicId);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete field.",
        });
        return;
      }
      setCustomFields((prev) =>
        prev.filter((f) => f.publicId !== fieldPublicId),
      );
      setFeedback({ type: "ok", text: "Custom field deleted." });
    });
  }

  function handlePaymentSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      if (paymentFormMode === "add") {
        const res = await addProjectPaymentAction({
          projectPublicId: project.publicId,
          amountInr: payAmount,
          paymentDate: payDate,
          paymentMethod: payMethod,
          referenceNumber: payRef,
          description: payDesc,
          idempotencyKey: payIdempotency,
        });
        if (!res.ok || !res.data?.payment) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not record payment.",
          });
          return;
        }
        setPayments((prev) => {
          if (prev.some((p) => p.publicId === res.data!.payment.publicId)) {
            return prev;
          }
          return [res.data!.payment, ...prev];
        });
        setPaymentFormMode(null);
        setPayIdempotency(makeIdempotencyKey());
        setFeedback({
          type: "ok",
          text: res.message ?? "Payment recorded.",
        });
      } else if (paymentFormMode === "edit" && editingPaymentId) {
        const res = await updateProjectPaymentAction({
          paymentPublicId: editingPaymentId,
          amountInr: payAmount,
          paymentDate: payDate,
          paymentMethod: payMethod,
          referenceNumber: payRef,
          description: payDesc,
        });
        if (!res.ok || !res.data?.payment) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not update payment.",
          });
          return;
        }
        setPayments((prev) =>
          prev.map((p) =>
            p.publicId === editingPaymentId ? res.data!.payment : p,
          ),
        );
        setPaymentFormMode(null);
        setFeedback({ type: "ok", text: "Payment updated." });
      }
    });
  }

  function handleConfirmDeletePayment() {
    if (!deletePaymentId) return;
    const id = deletePaymentId;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteProjectPaymentAction(id);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete payment.",
        });
        return;
      }
      setPayments((prev) => prev.filter((p) => p.publicId !== id));
      setDeletePaymentId(null);
      setFeedback({ type: "ok", text: "Payment deleted." });
    });
  }

  function handleExpenseSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      if (expenseFormMode === "add") {
        const res = await addProjectExpenseAction({
          projectPublicId: project.publicId,
          description: expDesc,
          amountInr: expAmount,
          category: expCategory,
          recipient: expRecipient,
          expenseDate: expDate,
          notes: expNotes,
          idempotencyKey: expIdempotency,
        });
        if (!res.ok || !res.data?.expense) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not record expense.",
          });
          return;
        }
        setExpenses((prev) => {
          if (prev.some((x) => x.publicId === res.data!.expense.publicId)) {
            return prev;
          }
          return [res.data!.expense, ...prev];
        });
        setExpenseFormMode(null);
        setExpIdempotency(makeIdempotencyKey());
        setFeedback({
          type: "ok",
          text: res.message ?? "Expense recorded.",
        });
      } else if (expenseFormMode === "edit" && editingExpenseId) {
        const res = await updateProjectExpenseAction({
          expensePublicId: editingExpenseId,
          description: expDesc,
          amountInr: expAmount,
          category: expCategory,
          recipient: expRecipient,
          expenseDate: expDate,
          notes: expNotes,
        });
        if (!res.ok || !res.data?.expense) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not update expense.",
          });
          return;
        }
        setExpenses((prev) =>
          prev.map((x) =>
            x.publicId === editingExpenseId ? res.data!.expense : x,
          ),
        );
        setExpenseFormMode(null);
        setFeedback({ type: "ok", text: "Expense updated." });
      }
    });
  }

  function handleConfirmDeleteExpense() {
    if (!deleteExpenseId) return;
    const id = deleteExpenseId;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteProjectExpenseAction(id);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete expense.",
        });
        return;
      }
      setExpenses((prev) => prev.filter((x) => x.publicId !== id));
      setDeleteExpenseId(null);
      setFeedback({ type: "ok", text: "Expense deleted." });
    });
  }

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "fields", label: `Custom Fields (${customFields.length})` },
    { id: "finance", label: "Finance" },
    { id: "credentials", label: `Credentials (${credentials.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.name}
        description={project.description ?? "Project workspace"}
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Projects", href: "/projects" },
          { label: project.name },
        ]}
        badge={<Badge tone="brand">{project.status}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setShowHandoverModal(true)}
            >
              <MessageSquareShare className="h-3.5 w-3.5" />
              Generate Handover Note
            </Button>
            <Link
              href="/projects"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Projects
            </Link>
          </div>
        }
      />

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "border-status-positive/30 bg-status-positive/10 text-status-positive"
              : "border-status-danger/30 bg-status-danger/10 text-status-danger"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Workspace Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border-subtle pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-9 rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === tab.id
                ? "bg-brand-primary text-white"
                : "border border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW TAB */}
      {activeTab === "overview" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle>Project Overview</CardTitle>
              <CardDescription>
                Core details, dates, website, and contract value.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setEditingOverview((v) => !v)}
              >
                <Pencil className="h-3.5 w-3.5" />
                {editingOverview ? "Cancel" : "Edit"}
              </Button>
              {project.status !== "ARCHIVED" && (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={() => setConfirmArchive(true)}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {confirmArchive && (
              <div className="flex flex-col gap-3 rounded-lg border border-status-warning/40 bg-bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-text-primary">
                  Confirm archiving <strong>{project.name}</strong>?
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    loading={isPending}
                    onClick={handleArchiveProject}
                  >
                    Confirm Archive
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setConfirmArchive(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <Modal
              open={editingOverview}
              onClose={() => setEditingOverview(false)}
              title="Edit Project Details"
              size="lg"
            >
              <form onSubmit={handleSaveOverview} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    label="Project Name"
                    htmlFor="ov-name"
                    info="Enter the project or client engagement title (e.g. Fedonix Website Redesign)."
                    required
                  >
                    <Input
                      id="ov-name"
                      value={ovName}
                      onChange={(e) => setOvName(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField
                    label="Status"
                    htmlFor="ov-status"
                    info="Select the current project status (e.g. ACTIVE, PLANNING, COMPLETED)."
                  >
                    <select
                      id="ov-status"
                      value={ovStatus}
                      onChange={(e) =>
                        setOvStatus(e.target.value as SimplifiedProjectStatus)
                      }
                      className="h-10 w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary"
                    >
                      {SIMPLIFIED_PROJECT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField
                    label="BDA Executive Name"
                    htmlFor="ov-bda"
                    info="Business Development Executive who closed this project for commission tracking (e.g. Rahul Sharma)."
                  >
                    <Input
                      id="ov-bda"
                      value={ovBda}
                      onChange={(e) => setOvBda(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Contract Amount (INR)"
                    htmlFor="ov-contract"
                    info="Total agreed project value in INR (e.g. 50000 or 25000.50)."
                  >
                    <Input
                      id="ov-contract"
                      value={ovContract}
                      onChange={(e) => setOvContract(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Start Date"
                    htmlFor="ov-start"
                    info="Project kickoff date in YYYY-MM-DD format."
                  >
                    <Input
                      id="ov-start"
                      type="date"
                      value={ovStart}
                      onChange={(e) => setOvStart(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Completion Date"
                    htmlFor="ov-end"
                    info="Expected or actual delivery date in YYYY-MM-DD format."
                  >
                    <Input
                      id="ov-end"
                      type="date"
                      value={ovEnd}
                      onChange={(e) => setOvEnd(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label="Website URL"
                    htmlFor="ov-url"
                    info="Live website or staging URL starting with http:// or https:// (e.g. https://example.com)."
                  >
                    <Input
                      id="ov-url"
                      type="url"
                      value={ovUrl}
                      onChange={(e) => setOvUrl(e.target.value)}
                    />
                  </FormField>
                </div>
                <FormField
                  label="Description"
                  htmlFor="ov-desc"
                  info="Optional scope summary, deliverables, or internal notes (e.g. E-commerce site with Razorpay integration)."
                >
                  <textarea
                    id="ov-desc"
                    rows={3}
                    value={ovDesc}
                    onChange={(e) => setOvDesc(e.target.value)}
                    className="w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-text-primary"
                  />
                </FormField>
                <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEditingOverview(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={isPending}>
                    Save Overview
                  </Button>
                </div>
              </form>
            </Modal>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                <div>
                  <p className="text-xs text-text-muted">Status</p>
                  <p className="mt-1 font-medium text-text-primary">
                    {project.status}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">BDA Executive</p>
                  <p className="mt-1 font-medium text-text-primary">
                    {project.bdaExecutiveName ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Start Date</p>
                  <p className="mt-1 font-mono text-text-primary">
                    {project.startDate ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Completion Date</p>
                  <p className="mt-1 font-mono text-text-primary">
                    {project.completionDate ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Contract Amount</p>
                  <p className="mt-1 font-mono font-semibold text-text-primary">
                    {formatPaiseToInr(project.contractAmountPaise)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">Website URL</p>
                  {project.websiteUrl ? (
                    <a
                      href={project.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-brand-accent hover:underline"
                    >
                      {project.websiteUrl}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <p className="mt-1 text-text-muted">—</p>
                  )}
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <p className="text-xs text-text-muted">Description</p>
                  <p className="mt-1 text-text-secondary whitespace-pre-wrap">
                    {project.description ?? "No description provided."}
                  </p>
                </div>
              </div>
          </CardContent>
        </Card>
      )}

      {/* 2. CUSTOM FIELDS TAB */}
      {activeTab === "fields" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <Layers className="h-4 w-4 text-brand-accent" />
                Custom Fields ({customFields.length})
              </h3>
              <p className="text-xs text-text-muted">
                Project-specific key/value pairs (e.g., Technology: Next.js,
                Hosting: Vercel).
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAddFieldModal(true)}
            >
              <Plus className="h-4 w-4" />
              Add Custom Field
            </Button>
          </div>

          <Modal
            open={showAddFieldModal}
            onClose={() => setShowAddFieldModal(false)}
            title="Add Custom Field"
            description="Add any project-specific key/value pair (e.g., Technology: Next.js, Hosting: Vercel, Domain: example.com)."
            size="md"
          >
            <form onSubmit={handleAddField} className="space-y-4">
              <FormField
                label="Field Name"
                htmlFor="cf-name"
                info="Custom attribute label (e.g. Hosting, Technology, Domain)."
                required
              >
                <Input
                  id="cf-name"
                  value={newFieldName}
                  onChange={(e) => setNewFieldName(e.target.value)}
                  required
                />
              </FormField>
              <FormField
                label="Field Value"
                htmlFor="cf-value"
                info="Value for this custom field (e.g. Vercel, Next.js, example.com)."
                required
              >
                <Input
                  id="cf-value"
                  value={newFieldValue}
                  onChange={(e) => setNewFieldValue(e.target.value)}
                  required
                />
              </FormField>
              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowAddFieldModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  <Plus className="h-4 w-4" />
                  Add Field
                </Button>
              </div>
            </form>
          </Modal>

          <Modal
            open={Boolean(editingFieldId)}
            onClose={() => setEditingFieldId(null)}
            title="Edit Custom Field"
            size="sm"
          >
            <form onSubmit={handleSaveField} className="space-y-4">
              <FormField label="Field Name" htmlFor="edit-cf-name" required>
                <Input
                  id="edit-cf-name"
                  value={editFieldName}
                  onChange={(e) => setEditFieldName(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Field Value" htmlFor="edit-cf-value" required>
                <Input
                  id="edit-cf-value"
                  value={editFieldValue}
                  onChange={(e) => setEditFieldValue(e.target.value)}
                  required
                />
              </FormField>
              <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingFieldId(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={isPending}>
                  Save
                </Button>
              </div>
            </form>
          </Modal>

          <Card>
            <CardContent className="p-4 space-y-2">
              {customFields.length === 0 ? (
                <p className="py-6 text-center text-sm text-text-muted">
                  No custom fields added yet.
                </p>
              ) : (
                customFields.map((f) => (
                    <div
                      key={f.publicId}
                      className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                          {f.fieldName}
                        </p>
                        <p className="mt-0.5 text-sm text-text-primary break-words">
                          {f.fieldValue}
                        </p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditingFieldId(f.publicId);
                            setEditFieldName(f.fieldName);
                            setEditFieldValue(f.fieldValue);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={isPending}
                          onClick={() => handleDeleteField(f.publicId)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 3. FINANCE TAB */}
      {activeTab === "finance" && (
        <div className="space-y-6">
          {/* Summary Metrics */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Contract
                </p>
                <p className="mt-1.5 font-mono text-lg font-bold text-text-primary">
                  {formatPaiseToInr(finance.contractAmountPaise)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Received
                </p>
                <p className="mt-1.5 font-mono text-lg font-bold text-status-positive">
                  {formatPaiseToInr(finance.receivedPaise)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  {finance.overpaymentPaise > 0 ? "Overpayment" : "Pending"}
                </p>
                <p
                  className={`mt-1.5 font-mono text-lg font-bold ${
                    finance.overpaymentPaise > 0
                      ? "text-status-info"
                      : "text-status-warning"
                  }`}
                >
                  {formatPaiseToInr(
                    finance.overpaymentPaise > 0
                      ? finance.overpaymentPaise
                      : finance.pendingPaise,
                  )}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Project Expenses
                </p>
                <p className="mt-1.5 font-mono text-lg font-bold text-status-danger">
                  {formatPaiseToInr(finance.totalExpensesPaise)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Commission
                </p>
                <p className="mt-1.5 font-mono text-lg font-bold text-text-primary">
                  {formatPaiseToInr(finance.commissionExpensesPaise)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Project Profit
                </p>
                <p
                  className={`mt-1.5 font-mono text-lg font-bold ${
                    finance.profitPaise >= 0
                      ? "text-status-positive"
                      : "text-status-danger"
                  }`}
                >
                  {formatPaiseToInr(finance.profitPaise)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase tracking-wider text-text-muted">
                  Available Cash
                </p>
                <p
                  className={`mt-1.5 font-mono text-lg font-bold ${
                    finance.availableCashPaise >= 0
                      ? "text-status-positive"
                      : "text-status-danger"
                  }`}
                >
                  {formatPaiseToInr(finance.availableCashPaise)}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Payments Section */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Wallet className="h-4 w-4 text-status-positive" />
                  Payment History ({payments.length})
                </CardTitle>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setPaymentFormMode("add");
                  setEditingPaymentId(null);
                  setPayAmount("");
                  setPayDate(todayIsoDate());
                  setPayMethod("");
                  setPayRef("");
                  setPayDesc("");
                  setPayIdempotency(makeIdempotencyKey());
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Payment
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <Modal
                open={Boolean(paymentFormMode)}
                onClose={() => setPaymentFormMode(null)}
                title={
                  paymentFormMode === "add" ? "Record Payment" : "Edit Payment"
                }
                size="md"
              >
                <form onSubmit={handlePaymentSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField
                      label="Amount (INR)"
                      htmlFor="pay-amt"
                      info="Payment received in INR (e.g. 15000 or 15000.00)."
                      required
                    >
                      <Input
                        id="pay-amt"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField
                      label="Date"
                      htmlFor="pay-date"
                      info="Date the payment was received."
                      required
                    >
                      <Input
                        id="pay-date"
                        type="date"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        required
                      />
                    </FormField>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField
                      label="Method"
                      htmlFor="pay-method"
                      info="Payment mode used (e.g. UPI, Bank Transfer, NEFT, Cash)."
                    >
                      <Input
                        id="pay-method"
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value)}
                      />
                    </FormField>
                    <FormField
                      label="Reference"
                      htmlFor="pay-ref"
                      info="Optional transaction UTR, cheque, or reference number (e.g. UTR4123456789)."
                    >
                      <Input
                        id="pay-ref"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                      />
                    </FormField>
                  </div>
                  <FormField
                    label="Description"
                    htmlFor="pay-desc"
                    info="Milestone or note for this payment (e.g. Advance or Milestone 1)."
                  >
                    <Input
                      id="pay-desc"
                      value={payDesc}
                      onChange={(e) => setPayDesc(e.target.value)}
                    />
                  </FormField>
                  <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setPaymentFormMode(null)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" loading={isPending}>
                      {paymentFormMode === "add"
                        ? "Record Payment"
                        : "Save Payment"}
                    </Button>
                  </div>
                </form>
              </Modal>

              {deletePaymentId && (
                <div className="flex items-center justify-between rounded-lg border border-status-danger/40 bg-bg-canvas p-3 text-sm">
                  <span>Confirm deleting this payment?</span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      loading={isPending}
                      onClick={handleConfirmDeletePayment}
                    >
                      Delete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setDeletePaymentId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {payments.length === 0 ? (
                <p className="py-4 text-center text-sm text-text-muted">
                  No payments recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {payments.map((p) => (
                    <div
                      key={p.publicId}
                      className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-mono text-sm font-semibold text-status-positive">
                          {formatPaiseToInr(p.amountPaise)}
                        </p>
                        <p className="text-xs text-text-muted">
                          {p.paymentDate}
                          {p.paymentMethod ? ` · ${p.paymentMethod}` : ""}
                          {p.description ? ` · ${p.description}` : ""}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setPaymentFormMode("edit");
                            setEditingPaymentId(p.publicId);
                            setPayAmount(paiseToInputString(p.amountPaise));
                            setPayDate(p.paymentDate);
                            setPayMethod(p.paymentMethod ?? "");
                            setPayRef(p.referenceNumber ?? "");
                            setPayDesc(p.description ?? "");
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setDeletePaymentId(p.publicId)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Expenses Section */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">
                  Expense & Commission History ({expenses.length})
                </CardTitle>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setExpenseFormMode("add");
                  setEditingExpenseId(null);
                  setExpDesc("");
                  setExpAmount("");
                  setExpCategory("Commission");
                  setExpRecipient("");
                  setExpDate(todayIsoDate());
                  setExpNotes("");
                  setExpIdempotency(makeIdempotencyKey());
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <Modal
                open={Boolean(expenseFormMode)}
                onClose={() => setExpenseFormMode(null)}
                title={
                  expenseFormMode === "add" ? "Record Expense" : "Edit Expense"
                }
                size="lg"
              >
                <form onSubmit={handleExpenseSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField
                      label="Description"
                      htmlFor="exp-desc"
                      info="What this expense was for (e.g. BDA commission or Domain renewal)."
                      required
                    >
                      <Input
                        id="exp-desc"
                        value={expDesc}
                        onChange={(e) => setExpDesc(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField
                      label="Amount (INR)"
                      htmlFor="exp-amt"
                      info="Expense amount in INR (e.g. 2500 or 2500.00)."
                      required
                    >
                      <Input
                        id="exp-amt"
                        value={expAmount}
                        onChange={(e) => setExpAmount(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField
                      label="Category"
                      htmlFor="exp-cat"
                      info="Expense category (e.g. Commission, Domain / Hosting, Software / API)."
                      required
                    >
                      <select
                        id="exp-cat"
                        value={expCategory}
                        onChange={(e) => setExpCategory(e.target.value)}
                        className="h-10 w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary"
                      >
                        {EXPENSE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField
                      label="Recipient (optional)"
                      htmlFor="exp-recipient"
                      info="Person or vendor paid (e.g. BDA Executive or Hostinger)."
                    >
                      <Input
                        id="exp-recipient"
                        value={expRecipient}
                        onChange={(e) => setExpRecipient(e.target.value)}
                      />
                    </FormField>
                    <FormField
                      label="Date"
                      htmlFor="exp-date"
                      info="Date the expense occurred."
                      required
                    >
                      <Input
                        id="exp-date"
                        type="date"
                        value={expDate}
                        onChange={(e) => setExpDate(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField
                      label="Notes (optional)"
                      htmlFor="exp-notes"
                      info="Any extra context or invoice reference."
                    >
                      <Input
                        id="exp-notes"
                        value={expNotes}
                        onChange={(e) => setExpNotes(e.target.value)}
                      />
                    </FormField>
                  </div>
                  <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setExpenseFormMode(null)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" loading={isPending}>
                      {expenseFormMode === "add"
                        ? "Record Expense"
                        : "Save Expense"}
                    </Button>
                  </div>
                </form>
              </Modal>

              {deleteExpenseId && (
                <div className="flex items-center justify-between rounded-lg border border-status-danger/40 bg-bg-canvas p-3 text-sm">
                  <span>Confirm deleting this expense?</span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      loading={isPending}
                      onClick={handleConfirmDeleteExpense}
                    >
                      Delete
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setDeleteExpenseId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              {expenses.length === 0 ? (
                <p className="py-4 text-center text-sm text-text-muted">
                  No expenses recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {expenses.map((ex) => (
                    <div
                      key={ex.publicId}
                      className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-status-danger">
                            {formatPaiseToInr(ex.amountPaise)}
                          </span>
                          <Badge
                            tone={
                              ex.category.toLowerCase() === "commission"
                                ? "warning"
                                : "neutral"
                            }
                          >
                            {ex.category}
                          </Badge>
                          <span className="text-sm font-medium text-text-primary">
                            {ex.description}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-text-muted">
                          {ex.expenseDate}
                          {ex.recipient ? ` · Recipient: ${ex.recipient}` : ""}
                          {ex.notes ? ` · ${ex.notes}` : ""}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setExpenseFormMode("edit");
                            setEditingExpenseId(ex.publicId);
                            setExpDesc(ex.description);
                            setExpAmount(paiseToInputString(ex.amountPaise));
                            setExpCategory(ex.category);
                            setExpRecipient(ex.recipient ?? "");
                            setExpDate(ex.expenseDate);
                            setExpNotes(ex.notes ?? "");
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => setDeleteExpenseId(ex.publicId)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 4. CREDENTIALS TAB */}
      {activeTab === "credentials" && (
        <ProjectCredentialsSection
          projectPublicId={project.publicId}
          credentials={credentials}
          onCredentialsChange={setCredentials}
        />
      )}

      {showHandoverModal && (
        <HandoverNoteModal
          projectPublicId={project.publicId}
          projectName={project.name}
          description={project.description}
          websiteUrl={project.websiteUrl}
          customFields={customFields}
          credentials={credentials}
          onClose={() => setShowHandoverModal(false)}
        />
      )}
    </div>
  );
}
