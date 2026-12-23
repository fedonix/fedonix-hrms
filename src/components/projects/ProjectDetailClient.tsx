"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  History,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Save,
  StickyNote,
  User,
  Users,
  X,
} from "lucide-react";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/constants/enums";
import {
  diffCalendarDays,
  formatCalendarDate,
  formatIstDateTime,
} from "@/lib/dates";
import { formatPaiseToInr } from "@/lib/money";
import {
  buildWhatsAppHref,
  CLIENT_TYPE_LABELS,
} from "@/lib/validators/clients";
import {
  canArchiveProjectStatus,
  PROJECT_STATUS_LABELS,
} from "@/lib/validators/projects";
import {
  archiveProjectAction,
  restoreProjectAction,
  updateProjectNotesAction,
  updateProjectStatusAction,
} from "@/server/actions/projects";
import type { ClientOptionDto } from "@/server/queries/clients";
import type {
  AssignableUserDto,
  ProjectDetailDto,
} from "@/server/queries/projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  ClientStatusBadge,
  ProjectStatusBadge,
} from "@/components/ui/ProjectStatusBadge";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { ProjectFormModal } from "@/components/projects/ProjectFormModal";
import { ProjectTeamModal } from "@/components/projects/ProjectTeamModal";

function formatAuditSummary(
  action: string,
  metadata: Record<string, unknown> | null,
): string | null {
  if (!metadata) return null;

  if (action === "PROJECT_STATUS_CHANGED") {
    const prev = metadata.previousStatus ? String(metadata.previousStatus) : "";
    const next = metadata.newStatus ? String(metadata.newStatus) : "";
    const comp = metadata.newCompletionDate
      ? ` · Completion: ${String(metadata.newCompletionDate)}`
      : "";
    return prev && next ? `${prev} → ${next}${comp}` : null;
  }

  if (action === "PROJECT_TEAM_UPDATED") {
    const parts: string[] = [];
    const added = Array.isArray(metadata.added) ? metadata.added : [];
    const removed = Array.isArray(metadata.removed) ? metadata.removed : [];
    const updated = Array.isArray(metadata.updatedRoles)
      ? metadata.updatedRoles
      : [];
    if (added.length > 0) parts.push(`Added ${added.join(", ")}`);
    if (removed.length > 0) parts.push(`Removed ${removed.join(", ")}`);
    if (updated.length > 0) parts.push(`Roles updated (${updated.length})`);
    return parts.join(" · ") || null;
  }

  if (action === "PROJECT_UPDATED") {
    const changed = Array.isArray(metadata.changedFields)
      ? metadata.changedFields
      : [];
    return changed.length > 0 ? `Updated: ${changed.join(", ")}` : null;
  }

  if (action === "PROJECT_NOTES_UPDATED") {
    const hasNotes = Boolean(metadata.hasNotes);
    return hasNotes
      ? `Internal notes saved (${String(metadata.notesLength ?? 0)} chars)`
      : "Internal notes cleared";
  }

  if (action === "PROJECT_ARCHIVED") {
    return metadata.statusAtArchive
      ? `Archived with status ${String(metadata.statusAtArchive)}`
      : "Project archived";
  }

  if (action === "PROJECT_RESTORED") {
    return metadata.restoredStatus
      ? `Restored with status ${String(metadata.restoredStatus)}`
      : "Project restored";
  }

  if (action === "PROJECT_CREATED") {
    const assigned = Array.isArray(metadata.assignedUsernames)
      ? metadata.assignedUsernames
      : [];
    return assigned.length > 0
      ? `Initial team: ${assigned.map((u) => `@${String(u)}`).join(", ")}`
      : "Project initialized";
  }

  if (action === "PROJECT_CONTRACT_UPDATED") {
    const prev =
      typeof metadata.previousContractAmountPaise === "number"
        ? formatPaiseToInr(metadata.previousContractAmountPaise)
        : null;
    const next =
      typeof metadata.newContractAmountPaise === "number"
        ? formatPaiseToInr(metadata.newContractAmountPaise)
        : null;
    return prev && next ? `Contract value: ${prev} → ${next}` : null;
  }

  if (action === "PAYMENT_CREATED" || action === "PAYMENT_VOIDED") {
    const code = metadata.paymentCode ? String(metadata.paymentCode) : "Payment";
    const amt =
      typeof metadata.amountPaise === "number"
        ? formatPaiseToInr(metadata.amountPaise)
        : "";
    const reason = metadata.voidReason
      ? ` · Reason: ${String(metadata.voidReason)}`
      : "";
    return `${code}${amt ? ` (${amt})` : ""}${reason}`;
  }

  if (action === "EXPENSE_CREATED" || action === "EXPENSE_VOIDED") {
    const code = metadata.expenseCode ? String(metadata.expenseCode) : "Expense";
    const amt =
      typeof metadata.amountPaise === "number"
        ? formatPaiseToInr(metadata.amountPaise)
        : "";
    const cat = metadata.category ? ` · ${String(metadata.category)}` : "";
    const reason = metadata.voidReason
      ? ` · Reason: ${String(metadata.voidReason)}`
      : "";
    return `${code}${amt ? ` (${amt})` : ""}${cat}${reason}`;
  }

  return null;
}

function getAuditTone(action: string) {
  if (action.includes("VOIDED")) return "danger" as const;
  if (action.includes("ARCHIVED")) return "warning" as const;
  if (action.includes("CREATED") || action.includes("RESTORED")) {
    return "positive" as const;
  }
  if (action.includes("STATUS") || action.includes("CONTRACT")) {
    return "brand" as const;
  }
  return "info" as const;
}

export function ProjectDetailClient({
  project,
  businessDate,
  activeClients,
  allUsers,
  projectTypes,
}: {
  project: ProjectDetailDto;
  businessDate: string;
  activeClients: ClientOptionDto[];
  allUsers: AssignableUserDto[];
  projectTypes: string[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [editOpen, setEditOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(project.internalNotes ?? "");

  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const archivable =
    !project.isArchived && canArchiveProjectStatus(project.status);
  const waHref = buildWhatsAppHref(project.client.whatsappNumber);

  // Schedule indicator calculation (Asia/Kolkata calendar dates)
  const scheduleBadge = (() => {
    if (project.status === "CANCELLED") {
      return { tone: "danger" as const, label: "Cancelled" };
    }
    if (project.status === "COMPLETED") {
      if (project.expectedDeliveryDate && project.actualCompletionDate) {
        const diff = diffCalendarDays(
          project.actualCompletionDate,
          project.expectedDeliveryDate,
        );
        if (diff > 0) {
          return {
            tone: "positive" as const,
            label: `Completed ${diff}d early`,
          };
        }
        if (diff === 0) {
          return { tone: "positive" as const, label: "Completed on time" };
        }
        return {
          tone: "warning" as const,
          label: `Completed ${Math.abs(diff)}d after target`,
        };
      }
      return { tone: "positive" as const, label: "Completed" };
    }
    if (!project.expectedDeliveryDate) {
      return { tone: "neutral" as const, label: "No delivery target set" };
    }
    const remaining = diffCalendarDays(
      businessDate,
      project.expectedDeliveryDate,
    );
    if (remaining < 0) {
      return {
        tone: "danger" as const,
        label: `Overdue by ${Math.abs(remaining)} day(s)`,
      };
    }
    if (remaining === 0) {
      return { tone: "warning" as const, label: "Due today" };
    }
    if (remaining <= 7) {
      return {
        tone: "warning" as const,
        label: `Due in ${remaining} day(s)`,
      };
    }
    return {
      tone: "info" as const,
      label: `Due in ${remaining} day(s)`,
    };
  })();

  function handleQuickStatusChange(nextStatus: ProjectStatus) {
    if (nextStatus === project.status) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProjectStatusAction({
        projectPublicId: project.publicId,
        status: nextStatus,
      });
      setFeedback({
        type: res.ok ? "ok" : "error",
        text: res.ok
          ? (res.message ?? "Status updated.")
          : (res.error ?? "Unable to update status."),
      });
      if (res.ok) router.refresh();
    });
  }

  function handleSaveNotes() {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProjectNotesAction({
        projectPublicId: project.publicId,
        internalNotes: notesDraft,
      });
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Unable to save internal notes.",
        });
        return;
      }
      setEditingNotes(false);
      setFeedback({ type: "ok", text: res.message ?? "Internal notes saved." });
      router.refresh();
    });
  }

  function handleArchive() {
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveProjectAction({
        projectPublicId: project.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to archive project.");
        return;
      }
      setArchiveOpen(false);
      setFeedback({ type: "ok", text: res.message ?? "Project archived." });
      router.refresh();
    });
  }

  function handleRestore() {
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreProjectAction({
        projectPublicId: project.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to restore project.");
        return;
      }
      setRestoreOpen(false);
      setFeedback({ type: "ok", text: res.message ?? "Project restored." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* Archived Read-Only Banner */}
      {project.isArchived && (
        <div className="flex flex-col gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Archived Project — Read-Only Mode
              </p>
              <p className="mt-0.5 opacity-90">
                Archived{" "}
                {project.archivedAt
                  ? formatIstDateTime(project.archivedAt)
                  : ""}
                {project.archivedBy ? ` by @${project.archivedBy.username}` : ""}
                . Status ({PROJECT_STATUS_LABELS[project.status]}) and all
                history are preserved. Restore this project to enable editing.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => {
              setDialogError(null);
              setRestoreOpen(true);
            }}
          >
            <ArchiveRestore className="h-3.5 w-3.5" />
            Restore Project
          </Button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            feedback.type === "ok"
              ? "border-status-positive/35 bg-status-positive-bg text-status-positive"
              : "border-status-danger/35 bg-status-danger-bg text-status-danger"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Workspace Layout */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Left 2 Columns: Overview, Timeline, Internal Notes, Activity */}
        <div className="space-y-6 xl:col-span-2">
          {/* SECTION 1: OVERVIEW */}
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>1. Project Overview</CardTitle>
                  <CardDescription>
                    Scope, status lifecycle, flexible project type, and key
                    identifiers.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!project.isArchived && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditOpen(true)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Project
                    </Button>
                  )}
                  {project.isArchived ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setDialogError(null);
                        setRestoreOpen(true);
                      }}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Restore
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={!archivable}
                      title={
                        archivable
                          ? "Archive project"
                          : "Mark project Completed or Cancelled before archiving"
                      }
                      onClick={() => {
                        setDialogError(null);
                        setArchiveOpen(true);
                      }}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archive
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Quick Status Transition Row */}
              <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-canvas/55 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Lifecycle Status
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <ProjectStatusBadge status={project.status} />
                    {!project.isArchived && !archivable && (
                      <span className="text-[11px] text-text-muted">
                        Only Completed or Cancelled projects can be archived.
                      </span>
                    )}
                  </div>
                </div>
                {!project.isArchived && (
                  <div className="flex items-center gap-2 sm:w-56">
                    <Select
                      aria-label="Change project status"
                      value={project.status}
                      disabled={isPending}
                      onChange={(e) =>
                        handleQuickStatusChange(e.target.value as ProjectStatus)
                      }
                    >
                      {PROJECT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {PROJECT_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>

              {/* Overview Metadata Grid */}
              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Project Code & Type
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-brand-accent">
                      {project.projectCode}
                    </span>
                    <Badge tone="neutral">
                      {project.projectType ?? "Unspecified Type"}
                    </Badge>
                  </div>
                </div>

                <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    <Globe className="h-3.5 w-3.5" />
                    Website / Staging URL
                  </p>
                  {project.websiteUrl ? (
                    <a
                      href={project.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 break-all text-xs font-medium text-brand-accent hover:underline"
                    >
                      <span>{project.websiteUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <p className="mt-2 text-xs text-text-muted">
                      No website URL recorded.
                    </p>
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Project Description
                </h3>
                <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-4 text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
                  {project.description ??
                    "No project description added yet. Use Edit Project to document scope and deliverables."}
                </div>
              </div>

              {/* Creator & Updated Footer */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border-subtle pt-3 text-[11px] text-text-muted">
                <span>
                  Created:{" "}
                  <strong className="font-mono text-text-secondary">
                    {formatIstDateTime(project.createdAt)}
                  </strong>
                  {project.createdBy ? ` by @${project.createdBy.username}` : ""}
                </span>
                <span>
                  Updated:{" "}
                  <strong className="font-mono text-text-secondary">
                    {formatIstDateTime(project.updatedAt)}
                  </strong>
                  {project.updatedBy ? ` by @${project.updatedBy.username}` : ""}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* SECTION 3: PROJECT TIMELINE */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-brand-accent" />
                    3. Project Timeline
                  </CardTitle>
                  <CardDescription>
                    Pure calendar milestones evaluated against Asia/Kolkata
                    business date ({formatCalendarDate(businessDate)}).
                  </CardDescription>
                </div>
                <Badge tone={scheduleBadge.tone}>
                  {scheduleBadge.tone === "danger" ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : scheduleBadge.tone === "positive" ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <Clock className="h-3 w-3" />
                  )}
                  {scheduleBadge.label}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-border-subtle bg-bg-canvas/50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Start Date
                  </p>
                  <p className="mt-2 font-mono text-base font-semibold text-text-primary tabular-nums">
                    {formatCalendarDate(project.startDate)}
                  </p>
                </div>
                <div className="rounded-xl border border-border-subtle bg-bg-canvas/50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Expected Delivery
                  </p>
                  <p className="mt-2 font-mono text-base font-semibold text-text-primary tabular-nums">
                    {formatCalendarDate(project.expectedDeliveryDate)}
                  </p>
                </div>
                <div className="rounded-xl border border-border-subtle bg-bg-canvas/50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    Actual Completion
                  </p>
                  <p className="mt-2 font-mono text-base font-semibold text-text-primary tabular-nums">
                    {formatCalendarDate(project.actualCompletionDate)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SECTION 5: INTERNAL NOTES */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <StickyNote className="h-4 w-4 text-brand-accent" />
                      5. Internal Notes
                    </CardTitle>
                    <Badge tone="warning">INTERNAL ONLY</Badge>
                  </div>
                  <CardDescription>
                    Private team remarks. Strictly excluded from future
                    client-facing handover PDFs and portfolio exports.
                  </CardDescription>
                </div>

                {!project.isArchived && !editingNotes && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setNotesDraft(project.internalNotes ?? "");
                      setEditingNotes(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Notes
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {editingNotes ? (
                <div className="space-y-3">
                  <Textarea
                    rows={5}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Add internal engineering notes, risks, client preferences, or coordination details..."
                    maxLength={10000}
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isPending}
                      onClick={() => {
                        setNotesDraft(project.internalNotes ?? "");
                        setEditingNotes(false);
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      loading={isPending}
                      onClick={handleSaveNotes}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save Notes
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-border-subtle bg-bg-canvas/40 p-4 text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
                  {project.internalNotes ??
                    "No internal notes added for this project."}
                </div>
              )}
            </CardContent>
          </Card>

          {/* SECTION 6: ACTIVITY HISTORY */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="h-4 w-4 text-brand-accent" />
                6. Activity History
              </CardTitle>
              <CardDescription>
                Chronological, append-only project audit history in Asia/Kolkata
                (IST) time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {project.activity.length === 0 ? (
                <p className="text-xs text-text-muted">
                  No project activity events recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {project.activity.map((event) => {
                    const summary = formatAuditSummary(
                      event.action,
                      event.metadata,
                    );
                    return (
                      <div
                        key={event.publicId}
                        className="flex flex-col gap-1.5 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={getAuditTone(event.action)}>
                              {event.action}
                            </Badge>
                            <span className="font-mono text-xs text-text-primary">
                              {event.actorUsername
                                ? `@${event.actorUsername}`
                                : "system"}
                            </span>
                            {event.actorRole && (
                              <span className="text-[11px] text-text-muted">
                                ({event.actorRole})
                              </span>
                            )}
                          </div>
                          {summary && (
                            <p className="text-xs text-text-secondary">
                              {summary}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-text-muted tabular-nums">
                          {formatIstDateTime(event.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Client Information & Assigned Team */}
        <div className="space-y-6">
          {/* SECTION 2: CLIENT INFORMATION */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>2. Client Information</CardTitle>
                <ClientStatusBadge status={project.client.status} />
              </div>
              <CardDescription>
                Account profile linked to this project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div>
                <p className="font-mono text-[11px] text-brand-accent">
                  {project.client.clientCode}
                </p>
                <Link
                  href={`/clients/${project.client.publicId}`}
                  className="mt-0.5 block text-base font-semibold text-text-primary hover:text-brand-accent transition-colors"
                >
                  {project.client.displayName}
                </Link>
                {project.client.businessName &&
                  project.client.businessName !== project.client.displayName && (
                    <p className="mt-0.5 text-xs text-text-muted">
                      {project.client.businessName}
                    </p>
                  )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">
                    {project.client.clientType === "BUSINESS" ? (
                      <Building2 className="h-3 w-3" />
                    ) : (
                      <User className="h-3 w-3" />
                    )}
                    {CLIENT_TYPE_LABELS[project.client.clientType]}
                  </Badge>
                  {project.client.businessType && (
                    <Badge tone="neutral">{project.client.businessType}</Badge>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 border-t border-border-subtle pt-3">
                {project.client.contactPerson && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-text-muted">Contact</span>
                    <span className="text-right font-medium text-text-primary">
                      {project.client.contactPerson}
                    </span>
                  </div>
                )}

                {project.client.email && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-text-muted">
                      <Mail className="h-3 w-3" />
                      Email
                    </span>
                    <a
                      href={`mailto:${project.client.email}`}
                      className="break-all text-right text-brand-accent hover:underline"
                    >
                      {project.client.email}
                    </a>
                  </div>
                )}

                {project.client.phone && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-text-muted">
                      <Phone className="h-3 w-3" />
                      Phone
                    </span>
                    <a
                      href={`tel:${project.client.phone}`}
                      className="font-mono text-right text-text-primary hover:text-brand-accent"
                    >
                      {project.client.phone}
                    </a>
                  </div>
                )}

                {project.client.whatsappNumber && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-text-muted">
                      <MessageCircle className="h-3 w-3" />
                      WhatsApp
                    </span>
                    <div className="text-right">
                      <span className="block font-mono text-text-primary">
                        {project.client.whatsappNumber}
                      </span>
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-status-positive hover:underline"
                        >
                          Open WhatsApp
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {project.client.address && (
                  <div className="space-y-1 border-t border-border-subtle pt-2.5">
                    <span className="inline-flex items-center gap-1 text-text-muted">
                      <MapPin className="h-3 w-3" />
                      Address
                    </span>
                    <p className="whitespace-pre-wrap text-text-secondary leading-relaxed">
                      {project.client.address}
                    </p>
                  </div>
                )}
              </div>

              <Link
                href={`/clients/${project.client.publicId}`}
                className="flex min-h-9 w-full items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary transition-colors hover:border-brand-primary/50 hover:text-brand-accent"
              >
                Open Full Client Profile →
              </Link>
            </CardContent>
          </Card>

          {/* SECTION 4: ASSIGNED TEAM */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-brand-accent" />
                  4. Assigned Team ({project.assignees.length})
                </CardTitle>
                {!project.isArchived && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setTeamOpen(true)}
                  >
                    Manage
                  </Button>
                )}
              </div>
              <CardDescription>
                Internal operational owners for this project. All active
                FEDONIX accounts retain project visibility.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {project.assignees.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border-strong/70 bg-bg-canvas/40 p-4 text-center">
                  <p className="text-xs font-medium text-text-primary">
                    No team members assigned yet
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Assign one or more internal team members to track delivery
                    ownership.
                  </p>
                  {!project.isArchived && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="mt-3"
                      onClick={() => setTeamOpen(true)}
                    >
                      Assign Team Members
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {project.assignees.map((member) => (
                    <div
                      key={member.userPublicId}
                      className={`flex items-start gap-3 rounded-lg border p-3 ${
                        member.isActive
                          ? "border-border-subtle bg-bg-canvas/50"
                          : "border-status-warning/35 bg-status-warning-bg/35"
                      }`}
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-muted text-xs font-bold text-brand-accent">
                        {member.displayName.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-text-primary">
                            {member.displayName}
                          </span>
                          {!member.isActive && (
                            <Badge tone="warning">Deactivated</Badge>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-text-muted">
                          @{member.username}
                        </p>
                        {member.assignmentRole && (
                          <div className="mt-1.5">
                            <Badge tone="brand">{member.assignmentRole}</Badge>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Edit Project Modal */}
      <ProjectFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        mode="edit"
        initialProject={{
          publicId: project.publicId,
          projectCode: project.projectCode,
          name: project.name,
          clientPublicId: project.client.publicId,
          clientCode: project.client.clientCode,
          clientDisplayName: project.client.displayName,
          clientIsArchived: project.client.status === "ARCHIVED",
          projectType: project.projectType,
          description: project.description,
          websiteUrl: project.websiteUrl,
          status: project.status,
          contractAmountPaise: project.contractAmountPaise,
          startDate: project.startDate,
          expectedDeliveryDate: project.expectedDeliveryDate,
          actualCompletionDate: project.actualCompletionDate,
          internalNotes: project.internalNotes,
        }}
        activeClients={activeClients}
        projectTypeSuggestions={projectTypes}
        onSuccess={() =>
          setFeedback({ type: "ok", text: "Project details updated." })
        }
      />

      {/* Manage Team Assignments Modal */}
      <ProjectTeamModal
        open={teamOpen}
        onClose={() => setTeamOpen(false)}
        projectPublicId={project.publicId}
        projectCode={project.projectCode}
        currentAssignees={project.assignees}
        allUsers={allUsers}
      />

      {/* Archive Project Confirmation */}
      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={handleArchive}
        title="Archive Project"
        confirmLabel="Archive Project"
        confirmVariant="danger"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Archive{" "}
            <span className="font-semibold text-text-primary">
              {project.name} ({project.projectCode})
            </span>
            ? Archived projects become read-only while preserving their status (
            {PROJECT_STATUS_LABELS[project.status]}) and all historical records.
          </>
        }
      />

      {/* Restore Project Confirmation */}
      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onConfirm={handleRestore}
        title="Restore Project"
        confirmLabel="Restore Project"
        confirmVariant="primary"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Restore{" "}
            <span className="font-semibold text-text-primary">
              {project.name} ({project.projectCode})
            </span>
            ? Its status ({PROJECT_STATUS_LABELS[project.status]}) will be
            preserved and editing will be re-enabled.
          </>
        }
      />
    </div>
  );
}
