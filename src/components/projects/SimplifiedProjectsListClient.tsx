"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { Archive, ArrowRight, FolderKanban, Plus, Search } from "lucide-react";
import {
  SIMPLIFIED_PROJECT_STATUSES,
  type SimplifiedProjectStatus,
} from "@/db/schema/simplified";
import { formatPaiseToInr, paiseToInputString } from "@/lib/money-simplified";
import {
  archiveSimplifiedProjectAction,
  createSimplifiedProjectAction,
  updateSimplifiedProjectAction,
} from "@/server/actions/simplified-projects";
import type { SimplifiedProjectListItem } from "@/server/queries/simplified-projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";

const STATUS_TONE: Record<
  SimplifiedProjectStatus,
  "brand" | "positive" | "warning" | "info" | "neutral"
> = {
  PLANNING: "info",
  ACTIVE: "positive",
  ON_HOLD: "warning",
  COMPLETED: "brand",
  ARCHIVED: "neutral",
};

export function SimplifiedProjectsListClient({
  initialProjects,
}: {
  initialProjects: SimplifiedProjectListItem[];
}) {
  const [projects, setProjects] =
    useState<SimplifiedProjectListItem[]>(initialProjects);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [isPending, startTransition] = useTransition();

  // Create / Edit modal state
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingProject, setEditingProject] =
    useState<SimplifiedProjectListItem | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<SimplifiedProjectStatus>("ACTIVE");
  const [startDate, setStartDate] = useState("");
  const [completionDate, setCompletionDate] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [bdaExecutiveName, setBdaExecutiveName] = useState("");
  const [contractAmountInr, setContractAmountInr] = useState("0");

  // Archive confirmation
  const [archiveTarget, setArchiveTarget] =
    useState<SimplifiedProjectListItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, search, statusFilter]);

  function openCreateModal() {
    setEditingProject(null);
    setName("");
    setDescription("");
    setStatus("ACTIVE");
    setStartDate("");
    setCompletionDate("");
    setWebsiteUrl("");
    setBdaExecutiveName("");
    setContractAmountInr("0");
    setModalMode("create");
    setFeedback(null);
  }

  function openEditModal(p: SimplifiedProjectListItem) {
    setEditingProject(p);
    setName(p.name);
    setDescription("");
    setStatus(p.status);
    setStartDate(p.startDate ?? "");
    setCompletionDate(p.completionDate ?? "");
    setWebsiteUrl("");
    setBdaExecutiveName(p.bdaExecutiveName ?? "");
    setContractAmountInr(paiseToInputString(p.contractAmountPaise));
    setModalMode("edit");
    setFeedback(null);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      if (modalMode === "create") {
        const res = await createSimplifiedProjectAction({
          name,
          description,
          status,
          startDate,
          completionDate,
          websiteUrl,
          bdaExecutiveName,
          contractAmountInr,
        });
        if (!res.ok || !res.data?.project) {
          setFeedback({
            type: "error",
            text: res.error ?? "Failed to create project.",
          });
          return;
        }
        setProjects((prev) => [res.data!.project, ...prev]);
        setModalMode(null);
        setFeedback({ type: "ok", text: res.message ?? "Project created." });
      } else if (modalMode === "edit" && editingProject) {
        const res = await updateSimplifiedProjectAction({
          projectPublicId: editingProject.publicId,
          name,
          description,
          status,
          startDate,
          completionDate,
          websiteUrl,
          bdaExecutiveName,
          contractAmountInr,
        });
        if (!res.ok || !res.data) {
          setFeedback({
            type: "error",
            text: res.error ?? "Failed to update project.",
          });
          return;
        }
        const contractBig = BigInt(res.data.contractAmountPaise);
        setProjects((prev) =>
          prev.map((item) => {
            if (item.publicId !== editingProject.publicId) return item;
            const recBig = BigInt(item.receivedPaise);
            return {
              ...item,
              name,
              status,
              startDate: startDate || null,
              completionDate: completionDate || null,
              bdaExecutiveName: bdaExecutiveName.trim() || null,
              contractAmountPaise: Number(contractBig),
              pendingPaise:
                contractBig > recBig ? Number(contractBig - recBig) : 0,
              overpaymentPaise:
                recBig > contractBig ? Number(recBig - contractBig) : 0,
            };
          }),
        );
        setModalMode(null);
        setFeedback({ type: "ok", text: res.message ?? "Project updated." });
      }
    });
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setFeedback(null);
    startTransition(async () => {
      const res = await archiveSimplifiedProjectAction(target.publicId);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to archive project.",
        });
        return;
      }
      setProjects((prev) =>
        prev.map((p) =>
          p.publicId === target.publicId ? { ...p, status: "ARCHIVED" } : p,
        ),
      );
      setArchiveTarget(null);
      setFeedback({ type: "ok", text: res.message ?? "Project archived." });
    });
  }

  return (
    <div className="space-y-5">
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

      {/* Search, Status Filter & Create Button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search projects by name"
              className="pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="h-10 rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            {SIMPLIFIED_PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <Button type="button" onClick={openCreateModal}>
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {/* Create/Edit Modal Card */}
      {modalMode && (
        <Card className="border-brand-primary/40">
          <CardHeader>
            <CardTitle className="text-base">
              {modalMode === "create"
                ? "Create Project"
                : `Edit Project: ${editingProject?.name}`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="Project Name"
                  htmlFor="proj-name"
                  info="Enter the project or client engagement title (e.g. Fedonix Website Redesign)."
                  required
                >
                  <Input
                    id="proj-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  label="Status"
                  htmlFor="proj-status"
                  info="Select the current stage of the project (e.g. ACTIVE, PLANNING, COMPLETED)."
                >
                  <select
                    id="proj-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as SimplifiedProjectStatus)
                    }
                    className="h-10 w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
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
                  htmlFor="proj-bda"
                  info="Business Development Executive who closed this project for commission tracking (e.g. Rahul Sharma)."
                >
                  <Input
                    id="proj-bda"
                    value={bdaExecutiveName}
                    onChange={(e) => setBdaExecutiveName(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Contract Amount (INR)"
                  htmlFor="proj-contract"
                  info="Total agreed project value in INR (e.g. 50000 or 25000.50)."
                >
                  <Input
                    id="proj-contract"
                    value={contractAmountInr}
                    onChange={(e) => setContractAmountInr(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Start Date"
                  htmlFor="proj-start"
                  info="Project kickoff date in YYYY-MM-DD format."
                >
                  <Input
                    id="proj-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Completion Date"
                  htmlFor="proj-end"
                  info="Expected or actual delivery date in YYYY-MM-DD format."
                >
                  <Input
                    id="proj-end"
                    type="date"
                    value={completionDate}
                    onChange={(e) => setCompletionDate(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Website URL"
                  htmlFor="proj-url"
                  info="Live website or staging URL starting with http:// or https:// (e.g. https://example.com)."
                >
                  <Input
                    id="proj-url"
                    type="url"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                  />
                </FormField>
              </div>

              <FormField
                label="Description"
                htmlFor="proj-desc"
                info="Optional scope summary, deliverables, or internal notes (e.g. E-commerce site with Razorpay integration)."
              >
                <textarea
                  id="proj-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
              </FormField>

              <div className="flex gap-2">
                <Button type="submit" loading={isPending}>
                  {modalMode === "create" ? "Create Project" : "Save Changes"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setModalMode(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Archive Confirmation */}
      {archiveTarget && (
        <Card className="border-status-warning/40">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-text-primary">
              Archive project <strong>{archiveTarget.name}</strong>? Its data
              and finance history will be preserved.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="danger"
                size="sm"
                loading={isPending}
                onClick={handleConfirmArchive}
              >
                Confirm Archive
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setArchiveTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Projects List */}
      {filteredProjects.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <FolderKanban className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No projects match your filter
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Create a new project or adjust your search query.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredProjects.map((p) => (
            <Card
              key={p.publicId}
              className="transition-colors hover:border-brand-primary/40"
            >
              <CardContent className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/projects/${p.publicId}`}
                      className="text-base font-semibold text-text-primary hover:text-brand-accent"
                    >
                      {p.name}
                    </Link>
                    <p className="mt-1 text-xs text-text-muted">
                      {p.startDate ? `Start: ${p.startDate}` : "No start date"}
                      {p.completionDate ? ` · Done: ${p.completionDate}` : ""}
                      {p.bdaExecutiveName
                        ? ` · BDA: ${p.bdaExecutiveName}`
                        : ""}
                    </p>
                  </div>
                  <Badge tone={STATUS_TONE[p.status]}>{p.status}</Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3 text-xs">
                  <div>
                    <p className="text-text-muted">Contract</p>
                    <p className="mt-0.5 font-mono font-semibold text-text-primary">
                      {formatPaiseToInr(p.contractAmountPaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">Received</p>
                    <p className="mt-0.5 font-mono font-semibold text-status-positive">
                      {formatPaiseToInr(p.receivedPaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">
                      {p.overpaymentPaise > 0 ? "Overpaid" : "Pending"}
                    </p>
                    <p
                      className={`mt-0.5 font-mono font-semibold ${
                        p.overpaymentPaise > 0
                          ? "text-status-info"
                          : "text-status-warning"
                      }`}
                    >
                      {formatPaiseToInr(
                        p.overpaymentPaise > 0
                          ? p.overpaymentPaise
                          : p.pendingPaise,
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(p)}
                    >
                      Edit
                    </Button>
                    {p.status !== "ARCHIVED" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setArchiveTarget(p)}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </Button>
                    )}
                  </div>
                  <Link
                    href={`/projects/${p.publicId}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-accent hover:underline"
                  >
                    Open Workspace
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
