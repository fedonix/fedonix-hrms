"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  History,
  KeyRound,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  HandoverItemType,
  HandoverTrainingStatus,
} from "@/lib/constants/enums";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import {
  HANDOVER_STATUS_LABELS,
  HANDOVER_TRAINING_LABELS,
} from "@/lib/validators/handovers";
import {
  addHandoverItemAction,
  completeHandoverAction,
  createHandoverAction,
  deleteHandoverItemAction,
  reorderHandoverItemsAction,
  reopenHandoverAction,
  toggleHandoverItemAction,
  updateHandoverDetailsAction,
} from "@/server/actions/handovers";
import type {
  HandoverItemDto,
  HandoverWorkspaceData,
} from "@/server/queries/handovers";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export function HandoverWorkspaceClient({
  workspace,
}: {
  workspace: HandoverWorkspaceData;
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();
  const { project, handover, availableCredentials, assignableUsers } =
    workspace;

  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Form states for details
  const [status, setStatus] = useState<
    "NOT_STARTED" | "IN_PROGRESS" | "READY_FOR_HANDOVER"
  >(
    handover && handover.status !== "COMPLETED"
      ? handover.status
      : "IN_PROGRESS",
  );
  const [hostingProvider, setHostingProvider] = useState(
    handover?.hostingProvider ?? "",
  );
  const [hostingNotes, setHostingNotes] = useState(
    handover?.hostingNotes ?? "",
  );
  const [domainName, setDomainName] = useState(handover?.domainName ?? "");
  const [domainRegistrar, setDomainRegistrar] = useState(
    handover?.domainRegistrar ?? "",
  );
  const [domainExpiresOn, setDomainExpiresOn] = useState(
    handover?.domainExpiresOn ?? "",
  );
  const [dnsNotes, setDnsNotes] = useState(handover?.dnsNotes ?? "");
  const [trainingStatus, setTrainingStatus] = useState<HandoverTrainingStatus>(
    handover?.trainingStatus ?? "PENDING",
  );
  const [trainingDate, setTrainingDate] = useState(
    handover?.trainingDate ?? "",
  );
  const [trainerName, setTrainerName] = useState(handover?.trainerName ?? "");
  const [trainingNotes, setTrainingNotes] = useState(
    handover?.trainingNotes ?? "",
  );
  const [handoverNotes, setHandoverNotes] = useState(
    handover?.handoverNotes ?? "",
  );

  // Add item modal
  const [addModalType, setAddModalType] = useState<HandoverItemType | null>(
    null,
  );
  const [itemTitle, setItemTitle] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemLink, setItemLink] = useState("");
  const [itemCredId, setItemCredId] = useState("");
  const [itemAssigneeId, setItemAssigneeId] = useState("");
  const [itemDueDate, setItemDueDate] = useState("");
  const [itemRequired, setItemRequired] = useState(true);
  const [modalError, setModalError] = useState<string | null>(null);

  // Complete / Reopen modals
  const [completeOpen, setCompleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [acceptanceNote, setAcceptanceNote] = useState("");
  const [acceptedOn, setAcceptedOn] = useState("");
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  function handleInitialize() {
    setBanner(null);
    startTransition(async () => {
      const res = await createHandoverAction({
        projectPublicId: project.publicId,
      });
      if (!res.ok) {
        setBanner({
          type: "error",
          text: res.error ?? "Could not initialize handover.",
        });
        return;
      }
      setBanner({ type: "ok", text: res.message ?? "Initialized." });
      router.refresh();
    });
  }

  if (!handover) {
    return (
      <div className="space-y-4">
        {banner && (
          <div
            role="alert"
            className="rounded-xl border border-status-danger/40 bg-status-danger-bg px-4 py-3 text-xs text-status-danger"
          >
            {banner.text}
          </div>
        )}
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="No handover checklist yet"
          description={
            project.isArchived
              ? "This project is archived, so a new handover cannot be created."
              : "Initialize a structured handover checklist with deliverables, hosting/domain notes, training status, and Credential Vault references."
          }
          action={
            !project.isArchived ? (
              <Button onClick={handleInitialize} loading={isMutating}>
                <Plus className="h-4 w-4" />
                Initialize Handover Checklist
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const isCompleted = handover.status === "COMPLETED";
  const isReadOnly = project.isArchived || isCompleted;
  const openRequiredCount = handover.items.filter(
    (i) => i.isRequired && !i.isDone,
  ).length;

  function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    if (!handover) return;
    setBanner(null);
    startTransition(async () => {
      const res = await updateHandoverDetailsAction({
        handoverPublicId: handover.publicId,
        status,
        hostingProvider,
        hostingNotes,
        domainName,
        domainRegistrar,
        domainExpiresOn,
        dnsNotes,
        trainingStatus,
        trainingDate,
        trainerName,
        trainingNotes,
        handoverNotes,
      });
      if (!res.ok) {
        setBanner({
          type: "error",
          text: res.error ?? "Could not save handover details.",
        });
        return;
      }
      setBanner({ type: "ok", text: res.message ?? "Saved." });
      router.refresh();
    });
  }

  function handleToggle(item: HandoverItemDto) {
    if (!handover || isReadOnly) return;
    setBanner(null);
    startTransition(async () => {
      const res = await toggleHandoverItemAction({
        handoverPublicId: handover.publicId,
        itemPublicId: item.publicId,
        isDone: !item.isDone,
      });
      if (!res.ok) {
        setBanner({
          type: "error",
          text: res.error ?? "Could not update item.",
        });
        return;
      }
      router.refresh();
    });
  }

  function handleMove(
    sectionItems: HandoverItemDto[],
    itemType: HandoverItemType,
    idx: number,
    dir: -1 | 1,
  ) {
    if (!handover || isReadOnly) return;
    const target = idx + dir;
    if (target < 0 || target >= sectionItems.length) return;
    const next = [...sectionItems];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved!);

    startTransition(async () => {
      const res = await reorderHandoverItemsAction({
        handoverPublicId: handover.publicId,
        itemType,
        orderedItemPublicIds: next.map((x) => x.publicId),
      });
      if (!res.ok) {
        setBanner({ type: "error", text: res.error ?? "Reorder failed." });
        return;
      }
      router.refresh();
    });
  }

  function handleDeleteItem(item: HandoverItemDto) {
    if (!handover || isReadOnly) return;
    setBanner(null);
    startTransition(async () => {
      const res = await deleteHandoverItemAction({
        handoverPublicId: handover.publicId,
        itemPublicId: item.publicId,
      });
      if (!res.ok) {
        setBanner({ type: "error", text: res.error ?? "Delete failed." });
        return;
      }
      router.refresh();
    });
  }

  function openAddModal(type: HandoverItemType) {
    setModalError(null);
    setItemTitle("");
    setItemDesc("");
    setItemLink("");
    setItemCredId("");
    setItemAssigneeId("");
    setItemDueDate("");
    setItemRequired(type !== "PENDING_TASK");
    setAddModalType(type);
  }

  function handleAddItem(e: FormEvent) {
    e.preventDefault();
    if (!handover || !addModalType) return;
    setModalError(null);

    startTransition(async () => {
      const res = await addHandoverItemAction({
        handoverPublicId: handover.publicId,
        item: {
          itemType: addModalType,
          title: itemTitle,
          description: itemDesc,
          linkUrl: addModalType === "DELIVERABLE" ? itemLink : undefined,
          credentialPublicId:
            addModalType === "CREDENTIAL_REFERENCE"
              ? itemCredId || undefined
              : undefined,
          assignedUserPublicId: itemAssigneeId || undefined,
          dueDate: itemDueDate || undefined,
          isRequired: itemRequired,
        },
      });
      if (!res.ok) {
        setModalError(res.error ?? "Could not add item.");
        return;
      }
      setAddModalType(null);
      router.refresh();
    });
  }

  function handleComplete() {
    if (!handover) return;
    setModalError(null);
    startTransition(async () => {
      const res = await completeHandoverAction({
        handoverPublicId: handover.publicId,
        confirmationText: confirmText.trim(),
        clientAcceptanceNote: acceptanceNote,
        clientAcceptedOn: acceptedOn,
      });
      if (!res.ok) {
        setModalError(res.error ?? "Could not complete handover.");
        return;
      }
      setCompleteOpen(false);
      setConfirmText("");
      setBanner({ type: "ok", text: res.message ?? "Completed." });
      router.refresh();
    });
  }

  function handleReopen() {
    if (!handover) return;
    setModalError(null);
    startTransition(async () => {
      const res = await reopenHandoverAction({
        handoverPublicId: handover.publicId,
        reason: reopenReason,
      });
      if (!res.ok) {
        setModalError(res.error ?? "Could not reopen handover.");
        return;
      }
      setReopenOpen(false);
      setReopenReason("");
      setBanner({ type: "ok", text: res.message ?? "Reopened." });
      router.refresh();
    });
  }

  const sections: Array<{
    type: HandoverItemType;
    title: string;
    emptyText: string;
  }> = [
    {
      type: "CHECKLIST",
      title: "Handover Checklist",
      emptyText: "No checklist items yet.",
    },
    {
      type: "DELIVERABLE",
      title: "Deliverables",
      emptyText: "No deliverables listed yet.",
    },
    {
      type: "CREDENTIAL_REFERENCE",
      title: "Credential Vault References",
      emptyText:
        "No credentials referenced yet. Secrets stay encrypted in the Credential Vault.",
    },
    {
      type: "PENDING_TASK",
      title: "Pending Tasks & Follow-Ups",
      emptyText: "No pending follow-up tasks.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top status bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              tone={
                isCompleted
                  ? "positive"
                  : handover.status === "READY_FOR_HANDOVER"
                    ? "warning"
                    : "info"
              }
            >
              {HANDOVER_STATUS_LABELS[handover.status]}
            </Badge>
            <span className="text-xs text-text-muted">
              {openRequiredCount === 0
                ? "All required items completed"
                : `${openRequiredCount} required item(s) remaining`}
            </span>
            {handover.completedAt && (
              <span className="text-xs text-text-muted">
                · Completed {formatIstDateTime(handover.completedAt)}
                {handover.completedBy
                  ? ` by @${handover.completedBy.username}`
                  : ""}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/projects/${project.publicId}/handover/print`}>
              <Button type="button" size="sm" variant="secondary">
                <Printer className="h-4 w-4" />
                Print Summary
              </Button>
            </Link>

            {!isCompleted && !project.isArchived && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setModalError(null);
                  setConfirmText("");
                  setCompleteOpen(true);
                }}
              >
                <CheckCircle2 className="h-4 w-4" />
                Complete Handover
              </Button>
            )}

            {isCompleted && !project.isArchived && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setModalError(null);
                  setReopenReason("");
                  setReopenOpen(true);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Reopen Handover
              </Button>
            )}
          </div>
        </div>
      </Card>

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-xs ${
            banner.type === "ok"
              ? "border-status-positive/40 bg-status-positive-bg text-status-positive"
              : "border-status-danger/40 bg-status-danger-bg text-status-danger"
          }`}
        >
          {banner.text}
        </div>
      )}

      {isCompleted && project.status !== "COMPLETED" && (
        <div className="flex flex-col gap-2 rounded-xl border border-brand-primary/40 bg-brand-muted/30 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <span className="text-text-primary">
            <strong>Handover completed.</strong> Project status is still{" "}
            <span className="font-mono">{project.status}</span> — if all work is
            finished, consider marking the project Completed in Project Details.
          </span>
          <Link href={`/projects/${project.publicId}`}>
            <Button size="sm" variant="secondary">
              Review Project Status
            </Button>
          </Link>
        </div>
      )}

      {isReadOnly && (
        <div className="flex items-center gap-2.5 rounded-xl border border-border-strong bg-bg-elevated px-4 py-3 text-xs text-text-secondary">
          {project.isArchived ? (
            <Archive className="h-4 w-4 shrink-0 text-status-warning" />
          ) : (
            <Lock className="h-4 w-4 shrink-0 text-status-positive" />
          )}
          <span>
            {project.isArchived
              ? "This project is archived, so the handover is read-only."
              : "This handover is Completed and read-only. Use Reopen Handover (with a reason) if further edits are needed."}
          </span>
        </div>
      )}

      {/* Checklist, Deliverables, Credential References, Pending Tasks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {sections.map((sec) => {
          const items = handover.items.filter((i) => i.itemType === sec.type);
          return (
            <Card key={sec.type}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{sec.title}</CardTitle>
                  {!isReadOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openAddModal(sec.type)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {items.length === 0 ? (
                  <p className="text-xs text-text-muted">{sec.emptyText}</p>
                ) : (
                  items.map((item, idx) => (
                    <div
                      key={item.publicId}
                      className="flex items-start justify-between gap-3 rounded-xl border border-border-subtle bg-bg-canvas/40 p-3 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={item.isDone}
                          disabled={isReadOnly || isMutating}
                          onChange={() => handleToggle(item)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-brand-primary cursor-pointer disabled:cursor-not-allowed"
                          aria-label={`Mark ${item.title} complete`}
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-medium ${
                                item.isDone
                                  ? "line-through text-text-muted"
                                  : "text-text-primary"
                              }`}
                            >
                              {item.title}
                            </span>
                            {item.isRequired && (
                              <Badge tone="warning">Required</Badge>
                            )}
                          </div>

                          {item.description && (
                            <p className="text-text-muted">{item.description}</p>
                          )}

                          {item.linkUrl && (
                            <a
                              href={item.linkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-brand-accent hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Deliverable link
                            </a>
                          )}

                          {item.itemType === "CREDENTIAL_REFERENCE" &&
                            item.credentialRef && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5">
                                <KeyRound className="h-3.5 w-3.5 text-status-vault" />
                                <span className="font-mono text-[11px] text-text-secondary">
                                  {item.credentialRef.credentialCode}
                                </span>
                                <span className="text-text-primary">
                                  {item.credentialRef.name} (
                                  {item.credentialRef.platform})
                                </span>
                                {item.credentialRef.status === "ARCHIVED" && (
                                  <Badge tone="neutral">Archived</Badge>
                                )}
                                <Link
                                  href={`/credentials/${item.credentialRef.publicId}`}
                                  className="ml-auto text-[11px] font-semibold text-brand-accent hover:underline"
                                >
                                  Open in Vault →
                                </Link>
                              </div>
                            )}

                          {(item.assignedUser || item.dueDate) && (
                            <p className="text-[11px] text-text-muted">
                              {item.assignedUser
                                ? `Owner: @${item.assignedUser.username}`
                                : ""}
                              {item.dueDate
                                ? ` · Due ${formatCalendarDate(item.dueDate)}`
                                : ""}
                            </p>
                          )}
                        </div>
                      </div>

                      {!isReadOnly && (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === 0 || isMutating}
                            onClick={() =>
                              handleMove(items, sec.type, idx, -1)
                            }
                            aria-label="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === items.length - 1 || isMutating}
                            onClick={() =>
                              handleMove(items, sec.type, idx, 1)
                            }
                            aria-label="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isMutating}
                            onClick={() => handleDeleteItem(item)}
                            aria-label="Delete item"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Hosting, Domain, Training & Internal Notes */}
      <form onSubmit={handleSaveDetails} className="space-y-6">
        <div className="flex items-start gap-2.5 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3 text-xs text-status-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Never store passwords, API keys, or tokens here.</strong>{" "}
            Store all secrets in the{" "}
            <Link href="/credentials" className="underline font-semibold">
              Credential Vault
            </Link>{" "}
            and link them under Credential Vault References above.
          </span>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Hosting, Domain, Training &amp; Internal Notes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Handover Status" htmlFor="ho-status">
                <Select
                  id="ho-status"
                  value={status}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setStatus(
                      e.target.value as
                        | "NOT_STARTED"
                        | "IN_PROGRESS"
                        | "READY_FOR_HANDOVER",
                    )
                  }
                >
                  <option value="NOT_STARTED">Not started</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="READY_FOR_HANDOVER">Ready for handover</option>
                </Select>
              </FormField>

              <FormField label="Hosting Provider" htmlFor="ho-host">
                <Input
                  id="ho-host"
                  value={hostingProvider}
                  disabled={isReadOnly}
                  onChange={(e) => setHostingProvider(e.target.value)}
                  placeholder="e.g. Vercel, Hostinger, AWS"
                  maxLength={120}
                />
              </FormField>
            </div>

            <FormField
              label="Hosting &amp; Deployment Notes (non-secret)"
              htmlFor="ho-host-notes"
            >
              <Textarea
                id="ho-host-notes"
                rows={3}
                value={hostingNotes}
                disabled={isReadOnly}
                onChange={(e) => setHostingNotes(e.target.value)}
                placeholder="Server region, build command, renewal schedule (no passwords/keys)..."
              />
            </FormField>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Domain Name" htmlFor="ho-domain">
                <Input
                  id="ho-domain"
                  value={domainName}
                  disabled={isReadOnly}
                  onChange={(e) => setDomainName(e.target.value)}
                  placeholder="example.com"
                  maxLength={190}
                />
              </FormField>
              <FormField label="Registrar" htmlFor="ho-reg">
                <Input
                  id="ho-reg"
                  value={domainRegistrar}
                  disabled={isReadOnly}
                  onChange={(e) => setDomainRegistrar(e.target.value)}
                  placeholder="GoDaddy, Cloudflare, Namecheap"
                  maxLength={120}
                />
              </FormField>
              <FormField label="Domain Expiry" htmlFor="ho-exp">
                <Input
                  id="ho-exp"
                  type="date"
                  value={domainExpiresOn}
                  disabled={isReadOnly}
                  onChange={(e) => setDomainExpiresOn(e.target.value)}
                />
              </FormField>
            </div>

            <FormField label="DNS Notes" htmlFor="ho-dns">
              <Textarea
                id="ho-dns"
                rows={2}
                value={dnsNotes}
                disabled={isReadOnly}
                onChange={(e) => setDnsNotes(e.target.value)}
                placeholder="Nameservers, SPF/DKIM status, MX provider..."
              />
            </FormField>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="Client Training Status" htmlFor="ho-tr-status">
                <Select
                  id="ho-tr-status"
                  value={trainingStatus}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setTrainingStatus(e.target.value as HandoverTrainingStatus)
                  }
                >
                  {Object.entries(HANDOVER_TRAINING_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Training Date" htmlFor="ho-tr-date">
                <Input
                  id="ho-tr-date"
                  type="date"
                  value={trainingDate}
                  disabled={isReadOnly}
                  onChange={(e) => setTrainingDate(e.target.value)}
                />
              </FormField>
              <FormField label="Trainer Name" htmlFor="ho-tr-name">
                <Input
                  id="ho-tr-name"
                  value={trainerName}
                  disabled={isReadOnly}
                  onChange={(e) => setTrainerName(e.target.value)}
                  maxLength={120}
                />
              </FormField>
            </div>

            <FormField
              label="Training &amp; Documentation Notes"
              htmlFor="ho-tr-notes"
            >
              <Textarea
                id="ho-tr-notes"
                rows={2}
                value={trainingNotes}
                disabled={isReadOnly}
                onChange={(e) => setTrainingNotes(e.target.value)}
              />
            </FormField>

            <FormField
              label="Internal Handover Notes (never printed or shared publicly)"
              htmlFor="ho-internal-notes"
            >
              <Textarea
                id="ho-internal-notes"
                rows={3}
                value={handoverNotes}
                disabled={isReadOnly}
                onChange={(e) => setHandoverNotes(e.target.value)}
                placeholder="Internal team notes only..."
              />
            </FormField>

            {!isReadOnly && (
              <div className="flex justify-end">
                <Button type="submit" loading={isMutating}>
                  Save Handover Details
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </form>

      {/* Audit History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-brand-accent" />
            Handover Activity History
          </CardTitle>
        </CardHeader>
        <CardContent>
          {handover.history.length === 0 ? (
            <p className="text-xs text-text-muted">No activity recorded yet.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {handover.history.map((h) => (
                <li
                  key={h.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-canvas/40 px-3 py-2"
                >
                  <span className="font-mono text-[11px] text-text-primary">
                    {h.action}
                  </span>
                  <span className="text-text-muted">
                    {h.actorUsername ? `@${h.actorUsername} · ` : ""}
                    {formatIstDateTime(h.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Add Item Modal */}
      <Modal
        open={Boolean(addModalType)}
        onClose={() => setAddModalType(null)}
        title="Add Handover Item"
        size="md"
      >
        <form onSubmit={handleAddItem} className="space-y-4">
          {modalError && (
            <p className="text-xs text-status-danger" role="alert">
              {modalError}
            </p>
          )}

          {addModalType === "CREDENTIAL_REFERENCE" && (
            <FormField
              label="Credential Vault Entry"
              htmlFor="ho-add-cred"
              required
              hint="Only active credentials for this project/client are listed. Secrets are never copied here."
            >
              <Select
                id="ho-add-cred"
                value={itemCredId}
                required
                onChange={(e) => {
                  setItemCredId(e.target.value);
                  const found = availableCredentials.find(
                    (c) => c.publicId === e.target.value,
                  );
                  if (found && !itemTitle.trim()) {
                    setItemTitle(`${found.name} (${found.platform})`);
                  }
                }}
              >
                <option value="">Select credential...</option>
                {availableCredentials.map((c) => (
                  <option key={c.publicId} value={c.publicId}>
                    {c.credentialCode} — {c.name} ({c.platform})
                  </option>
                ))}
              </Select>
            </FormField>
          )}

          <FormField label="Title" htmlFor="ho-add-title" required>
            <Input
              id="ho-add-title"
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              maxLength={200}
              required
            />
          </FormField>

          <FormField label="Description (optional)" htmlFor="ho-add-desc">
            <Textarea
              id="ho-add-desc"
              rows={2}
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              maxLength={1000}
            />
          </FormField>

          {addModalType === "DELIVERABLE" && (
            <FormField label="Deliverable URL (optional)" htmlFor="ho-add-url">
              <Input
                id="ho-add-url"
                type="url"
                value={itemLink}
                onChange={(e) => setItemLink(e.target.value)}
                placeholder="https://..."
                maxLength={512}
              />
            </FormField>
          )}

          {addModalType === "PENDING_TASK" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Assignee" htmlFor="ho-add-assignee">
                <Select
                  id="ho-add-assignee"
                  value={itemAssigneeId}
                  onChange={(e) => setItemAssigneeId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {assignableUsers.map((u) => (
                    <option key={u.publicId} value={u.publicId}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Due Date" htmlFor="ho-add-due">
                <Input
                  id="ho-add-due"
                  type="date"
                  value={itemDueDate}
                  onChange={(e) => setItemDueDate(e.target.value)}
                />
              </FormField>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={itemRequired}
              onChange={(e) => setItemRequired(e.target.checked)}
              className="h-4 w-4 accent-brand-primary"
            />
            Required before marking handover complete
          </label>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAddModalType(null)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={isMutating}>
              Add Item
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Handover Modal */}
      <Modal
        open={completeOpen}
        onClose={() => setCompleteOpen(false)}
        title="Confirm Handover Completion"
        size="md"
      >
        <div className="space-y-4 text-xs">
          {openRequiredCount > 0 && (
            <div className="rounded-xl border border-status-danger/40 bg-status-danger-bg p-3 text-status-danger">
              {openRequiredCount} required item(s) are still open. Complete all
              required items before finalizing handover.
            </div>
          )}
          {modalError && (
            <p className="text-status-danger" role="alert">
              {modalError}
            </p>
          )}
          <FormField label="Client Acceptance Note (optional)" htmlFor="ho-acc">
            <Input
              id="ho-acc"
              value={acceptanceNote}
              onChange={(e) => setAcceptanceNote(e.target.value)}
              maxLength={500}
              placeholder="e.g. Confirmed via email by client"
            />
          </FormField>
          <FormField label="Client Acceptance Date (optional)" htmlFor="ho-acc-date">
            <Input
              id="ho-acc-date"
              type="date"
              value={acceptedOn}
              onChange={(e) => setAcceptedOn(e.target.value)}
            />
          </FormField>
          <FormField
            label='Type "COMPLETE" to confirm'
            htmlFor="ho-confirm-word"
            required
          >
            <Input
              id="ho-confirm-word"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="COMPLETE"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCompleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleComplete}
              loading={isMutating}
              disabled={openRequiredCount > 0 || confirmText.trim() !== "COMPLETE"}
            >
              Mark Handover Completed
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reopen Modal */}
      <Modal
        open={reopenOpen}
        onClose={() => setReopenOpen(false)}
        title="Reopen Completed Handover"
        size="sm"
      >
        <div className="space-y-4 text-xs">
          {modalError && (
            <p className="text-status-danger" role="alert">
              {modalError}
            </p>
          )}
          <FormField
            label="Reason for reopening"
            htmlFor="ho-reopen-reason"
            required
            hint="Mandatory (minimum 5 characters). Recorded in the audit trail."
          >
            <Textarea
              id="ho-reopen-reason"
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              maxLength={500}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setReopenOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleReopen}
              loading={isMutating}
              disabled={reopenReason.trim().length < 5}
            >
              Reopen Handover
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
