"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Calendar,
  FolderKanban,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
} from "lucide-react";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/constants/enums";
import { formatCalendarDate } from "@/lib/dates";
import {
  canArchiveProjectStatus,
  PROJECT_STATUS_LABELS,
  type ProjectArchiveFilter,
} from "@/lib/validators/projects";
import {
  archiveProjectAction,
  restoreProjectAction,
} from "@/server/actions/projects";
import type { ClientOptionDto } from "@/server/queries/clients";
import type {
  AssignableUserDto,
  ProjectListItemDto,
  ProjectListResult,
} from "@/server/queries/projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { ProjectStatusBadge } from "@/components/ui/ProjectStatusBadge";
import { Select } from "@/components/ui/Select";
import { ProjectFormModal } from "@/components/projects/ProjectFormModal";

export function ProjectsDirectoryClient({
  data,
  filters,
  currentUserPublicId,
  businessDate,
  activeClients,
  allClientOptions,
  allTeamUsers,
  projectTypes,
  initialNewForClient,
}: {
  data: ProjectListResult;
  filters: {
    q: string;
    status: "ALL" | ProjectStatus;
    archive: ProjectArchiveFilter;
    clientPublicId: string;
    assigneePublicId: string;
    projectType: string;
  };
  currentUserPublicId: string;
  businessDate: string;
  activeClients: ClientOptionDto[];
  allClientOptions: ClientOptionDto[];
  allTeamUsers: AssignableUserDto[];
  projectTypes: string[];
  initialNewForClient?: string;
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  const [searchInput, setSearchInput] = useState(filters.q);
  const [createOpen, setCreateOpen] = useState(Boolean(initialNewForClient));
  const [archiveTarget, setArchiveTarget] = useState<ProjectListItemDto | null>(
    null,
  );
  const [restoreTarget, setRestoreTarget] = useState<ProjectListItemDto | null>(
    null,
  );
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function pushFilters(next: Partial<typeof filters> & { page?: number }) {
    const merged = {
      q: next.q ?? filters.q,
      status: next.status ?? filters.status,
      archive: next.archive ?? filters.archive,
      clientPublicId: next.clientPublicId ?? filters.clientPublicId,
      assigneePublicId: next.assigneePublicId ?? filters.assigneePublicId,
      projectType: next.projectType ?? filters.projectType,
      page: next.page ?? 1,
    };

    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ALL") params.set("status", merged.status);
    if (merged.archive !== "ACTIVE") params.set("archive", merged.archive);
    if (merged.clientPublicId) {
      params.set("clientPublicId", merged.clientPublicId);
    }
    if (merged.assigneePublicId) {
      params.set("assigneePublicId", merged.assigneePublicId);
    }
    if (merged.projectType) params.set("projectType", merged.projectType);
    if (merged.page > 1) params.set("page", String(merged.page));

    const qs = params.toString();
    router.push(qs ? `/projects?${qs}` : "/projects");
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleResetFilters() {
    setSearchInput("");
    router.push("/projects");
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveProjectAction({
        projectPublicId: archiveTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to archive project.");
        return;
      }
      setArchiveTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Project archived.",
      });
      router.refresh();
    });
  }

  function handleConfirmRestore() {
    if (!restoreTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreProjectAction({
        projectPublicId: restoreTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to restore project.");
        return;
      }
      setRestoreTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Project restored.",
      });
      router.refresh();
    });
  }

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "ALL" ||
    filters.archive !== "ACTIVE" ||
    Boolean(filters.clientPublicId) ||
    Boolean(filters.assigneePublicId) ||
    Boolean(filters.projectType);

  const isAssignedToMeActive =
    filters.assigneePublicId === currentUserPublicId;

  function isProjectOverdue(project: ProjectListItemDto): boolean {
    if (project.isArchived) return false;
    if (project.status === "COMPLETED" || project.status === "CANCELLED") {
      return false;
    }
    return Boolean(
      project.expectedDeliveryDate &&
        project.expectedDeliveryDate < businessDate,
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Track client projects, flexible project types, delivery timelines, assigned team members, and archived history."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Projects" },
        ]}
        badge={
          <Badge tone="brand">
            <FolderKanban className="h-3 w-3" />
            {data.counts.active} Active
          </Badge>
        }
        actions={
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Project
          </Button>
        }
      />

      {banner && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            banner.type === "ok"
              ? "border-status-positive/35 bg-status-positive-bg text-status-positive"
              : "border-status-danger/35 bg-status-danger-bg text-status-danger"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Archive Segmented Tabs */}
            <div className="inline-flex rounded-lg border border-border-subtle bg-bg-canvas p-1">
              {(
                [
                  { key: "ACTIVE", label: `Active (${data.counts.active})` },
                  {
                    key: "ARCHIVED",
                    label: `Archived (${data.counts.archived})`,
                  },
                  {
                    key: "ALL",
                    label: `All (${data.counts.active + data.counts.archived})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => pushFilters({ archive: tab.key, page: 1 })}
                  className={`min-h-8 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                    filters.archive === tab.key
                      ? "bg-brand-primary text-white"
                      : "text-text-muted hover:text-text-primary"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={isAssignedToMeActive ? "primary" : "secondary"}
                onClick={() =>
                  pushFilters({
                    assigneePublicId: isAssignedToMeActive
                      ? ""
                      : currentUserPublicId,
                    page: 1,
                  })
                }
              >
                <UserCheck className="h-3.5 w-3.5" />
                Assigned to Me
              </Button>

              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleResetFilters}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </Button>
              )}
            </div>
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search code, project name, client, type..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by status"
                value={filters.status}
                onChange={(e) =>
                  pushFilters({
                    status: e.target.value as "ALL" | ProjectStatus,
                    page: 1,
                  })
                }
              >
                <option value="ALL">All Statuses</option>
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PROJECT_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by client"
                value={filters.clientPublicId}
                onChange={(e) =>
                  pushFilters({ clientPublicId: e.target.value, page: 1 })
                }
              >
                <option value="">All Clients</option>
                {allClientOptions.map((c) => (
                  <option key={c.publicId} value={c.publicId}>
                    {c.displayName} ({c.clientCode})
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by assigned team member"
                value={filters.assigneePublicId}
                onChange={(e) =>
                  pushFilters({ assigneePublicId: e.target.value, page: 1 })
                }
              >
                <option value="">All Assignees</option>
                {allTeamUsers.map((u) => (
                  <option key={u.publicId} value={u.publicId}>
                    {u.displayName} (@{u.username})
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2 flex gap-2">
              <Select
                aria-label="Filter by project type"
                value={filters.projectType}
                onChange={(e) =>
                  pushFilters({ projectType: e.target.value, page: 1 })
                }
                className="min-w-0 flex-1"
              >
                <option value="">All Types</option>
                {projectTypes.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="secondary" className="shrink-0">
                Go
              </Button>
            </div>
          </form>
        </div>
      </Card>

      {/* Projects Table / Mobile Cards */}
      {data.items.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? "No matching projects found"
              : "No projects created yet"
          }
          description={
            hasActiveFilters
              ? "Adjust your search term, status, client, assignee, or archive filter."
              : activeClients.length === 0
                ? "Create at least one active client first, then create your first project."
                : "Create your first client project to track milestones, status, internal notes, and team assignments."
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="secondary"
                onClick={handleResetFilters}
              >
                Clear Filters
              </Button>
            ) : activeClients.length === 0 ? (
              <Link
                href="/clients"
                className="inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-hover"
              >
                Go to Clients
              </Link>
            ) : (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Create First Project
              </Button>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle bg-bg-elevated/40 text-text-muted">
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Project
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Client
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Type
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Delivery
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Assigned Team
                  </th>
                  <th className="px-4 py-3 text-right font-semibold uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.items.map((project) => {
                  const overdue = isProjectOverdue(project);
                  const archivable =
                    !project.isArchived &&
                    canArchiveProjectStatus(project.status);
                  return (
                    <tr
                      key={project.publicId}
                      className="transition-colors hover:bg-bg-elevated/35"
                    >
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/projects/${project.publicId}`}
                          className="group block"
                        >
                          <span className="font-mono text-[11px] text-brand-accent">
                            {project.projectCode}
                          </span>
                          <p className="font-semibold text-sm text-text-primary group-hover:text-brand-accent transition-colors">
                            {project.name}
                          </p>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/clients/${project.client.publicId}`}
                          className="block text-text-secondary hover:text-brand-accent"
                        >
                          <span className="font-medium text-text-primary">
                            {project.client.displayName}
                          </span>
                          <span className="ml-1.5 font-mono text-[10px] text-text-muted">
                            {project.client.clientCode}
                          </span>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 text-text-secondary">
                        {project.projectType ?? "—"}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ProjectStatusBadge status={project.status} />
                          {project.isArchived && (
                            <Badge tone="warning">Archived</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="space-y-0.5 font-mono text-[11px] tabular-nums">
                          <div
                            className={`flex items-center gap-1.5 ${
                              overdue
                                ? "text-status-danger font-semibold"
                                : "text-text-secondary"
                            }`}
                          >
                            {overdue ? (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Calendar className="h-3 w-3 shrink-0 text-text-muted" />
                            )}
                            <span>
                              {formatCalendarDate(project.expectedDeliveryDate)}
                            </span>
                          </div>
                          {overdue && (
                            <span className="block font-sans text-[10px] text-status-danger">
                              Overdue
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {project.assignees.length === 0 ? (
                          <span className="text-text-muted">Unassigned</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {project.assignees.slice(0, 3).map((member) => (
                              <Badge
                                key={member.userPublicId}
                                tone={member.isActive ? "neutral" : "warning"}
                              >
                                @{member.username}
                                {!member.isActive ? " (Deactivated)" : ""}
                              </Badge>
                            ))}
                            {project.assignees.length > 3 && (
                              <Badge tone="neutral">
                                +{project.assignees.length - 3}
                              </Badge>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Link
                            href={`/projects/${project.publicId}`}
                            className="inline-flex min-h-8 items-center rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
                          >
                            Open
                          </Link>
                          {project.isArchived ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title="Restore project"
                              onClick={() => {
                                setDialogError(null);
                                setRestoreTarget(project);
                              }}
                            >
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            </Button>
                          ) : archivable ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title="Archive project"
                              onClick={() => {
                                setDialogError(null);
                                setArchiveTarget(project);
                              }}
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="divide-y divide-border-subtle md:hidden">
            {data.items.map((project) => {
              const overdue = isProjectOverdue(project);
              return (
                <div key={project.publicId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/projects/${project.publicId}`}
                      className="min-w-0 flex-1"
                    >
                      <p className="font-mono text-[11px] text-brand-accent">
                        {project.projectCode}
                      </p>
                      <p className="truncate text-sm font-semibold text-text-primary">
                        {project.name}
                      </p>
                      <p className="truncate text-xs text-text-muted">
                        {project.client.displayName} ({project.client.clientCode})
                      </p>
                    </Link>
                    <div className="flex flex-col items-end gap-1">
                      <ProjectStatusBadge status={project.status} />
                      {project.isArchived && (
                        <Badge tone="warning">Archived</Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {project.projectType && (
                      <Badge tone="neutral">{project.projectType}</Badge>
                    )}
                    <span
                      className={`font-mono text-[11px] ${
                        overdue
                          ? "font-semibold text-status-danger"
                          : "text-text-muted"
                      }`}
                    >
                      Due: {formatCalendarDate(project.expectedDeliveryDate)}
                      {overdue ? " (Overdue)" : ""}
                    </span>
                  </div>

                  {project.assignees.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {project.assignees.map((m) => (
                        <Badge
                          key={m.userPublicId}
                          tone={m.isActive ? "neutral" : "warning"}
                        >
                          @{m.username}
                          {!m.isActive ? " (Deactivated)" : ""}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <Link
                      href={`/projects/${project.publicId}`}
                      className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary"
                    >
                      Open Workspace
                    </Link>
                    {project.isArchived ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setDialogError(null);
                          setRestoreTarget(project);
                        }}
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Restore
                      </Button>
                    ) : canArchiveProjectStatus(project.status) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setDialogError(null);
                          setArchiveTarget(project);
                        }}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            totalItems={data.total}
            pageSize={data.pageSize}
            onPageChange={(nextPage) => pushFilters({ page: nextPage })}
          />
        </Card>
      )}

      {/* Create Project Modal */}
      <ProjectFormModal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          if (initialNewForClient) {
            router.replace("/projects");
          }
        }}
        mode="create"
        defaultClientPublicId={initialNewForClient}
        activeClients={activeClients}
        assignableUsers={allTeamUsers}
        projectTypeSuggestions={projectTypes}
        onSuccess={({ projectCode }) =>
          setBanner({
            type: "ok",
            text: `Project ${projectCode} created successfully.`,
          })
        }
      />

      {/* Archive Project Dialog */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archive Project"
        confirmLabel="Archive Project"
        confirmVariant="danger"
        loading={isMutating}
        error={dialogError}
        description={
          archiveTarget ? (
            <>
              Archive{" "}
              <span className="font-semibold text-text-primary">
                {archiveTarget.name} ({archiveTarget.projectCode})
              </span>
              ? Archived projects become read-only while preserving their status
              ({PROJECT_STATUS_LABELS[archiveTarget.status]}), team history, and
              future financial records.
            </>
          ) : null
        }
      />

      {/* Restore Project Dialog */}
      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
        title="Restore Project"
        confirmLabel="Restore Project"
        confirmVariant="primary"
        loading={isMutating}
        error={dialogError}
        description={
          restoreTarget ? (
            <>
              Restore{" "}
              <span className="font-semibold text-text-primary">
                {restoreTarget.name} ({restoreTarget.projectCode})
              </span>
              ? Its original status (
              {PROJECT_STATUS_LABELS[restoreTarget.status]}) will be preserved
              and editing will be re-enabled.
            </>
          ) : null
        }
      />
    </div>
  );
}
