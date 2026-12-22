import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Archive,
  Building2,
  Calendar,
  ExternalLink,
  FolderKanban,
  History,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  StickyNote,
  User,
} from "lucide-react";
import { formatCalendarDate, formatIstDateTime } from "@/lib/dates";
import {
  buildWhatsAppHref,
  CLIENT_TYPE_LABELS,
} from "@/lib/validators/clients";
import { requirePageUser } from "@/server/auth/guards";
import {
  getClientByPublicId,
  listDistinctBusinessTypes,
} from "@/server/queries/clients";
import { ClientProfileActions } from "@/components/clients/ClientProfileActions";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import {
  ClientStatusBadge,
  ProjectStatusBadge,
} from "@/components/ui/ProjectStatusBadge";

export const dynamic = "force-dynamic";

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [client, businessTypes] = await Promise.all([
    getClientByPublicId(publicId),
    listDistinctBusinessTypes(),
  ]);

  if (!client) {
    notFound();
  }

  const waHref = buildWhatsAppHref(client.whatsappNumber);

  return (
    <div className="space-y-6">
      <PageHeader
        title={client.displayName}
        description={
          client.businessName && client.businessName !== client.displayName
            ? client.businessName
            : `${CLIENT_TYPE_LABELS[client.clientType]} Client Profile`
        }
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Clients", href: "/clients" },
          { label: client.clientCode },
        ]}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">
              <span className="font-mono">{client.clientCode}</span>
            </Badge>
            <ClientStatusBadge status={client.status} />
          </div>
        }
        actions={
          <ClientProfileActions
            client={client}
            businessTypeSuggestions={businessTypes}
          />
        }
      />

      {client.status === "ARCHIVED" && (
        <div className="flex items-start gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning">
          <Archive className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">This client is archived</p>
            <p className="mt-0.5 opacity-90">
              Archived{" "}
              {client.archivedAt ? formatIstDateTime(client.archivedAt) : ""}
              {client.archivedBy ? ` by @${client.archivedBy.username}` : ""}.
              All associated historical projects remain preserved. Restore this
              client to create new projects under it.
            </p>
          </div>
        </div>
      )}

      {/* Client Details Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Contact Details */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Contact & Business Information</CardTitle>
            <CardDescription>
              Primary communication channels and account details for this
              client.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Category & Industry
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge tone="neutral">
                  {client.clientType === "BUSINESS" ? (
                    <Building2 className="h-3 w-3" />
                  ) : (
                    <User className="h-3 w-3" />
                  )}
                  {CLIENT_TYPE_LABELS[client.clientType]}
                </Badge>
                {client.businessType && (
                  <span className="text-xs text-text-secondary">
                    {client.businessType}
                  </span>
                )}
              </div>
              {client.businessName && (
                <p className="mt-2 text-xs text-text-muted">
                  Business Name:{" "}
                  <span className="text-text-primary">
                    {client.businessName}
                  </span>
                </p>
              )}
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Contact Person
              </p>
              <p className="mt-2 text-sm font-medium text-text-primary">
                {client.contactPerson ?? "—"}
              </p>
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                <Mail className="h-3.5 w-3.5" />
                Email
              </p>
              {client.email ? (
                <a
                  href={`mailto:${client.email}`}
                  className="mt-2 inline-block break-all text-sm text-brand-accent hover:underline"
                >
                  {client.email}
                </a>
              ) : (
                <p className="mt-2 text-sm text-text-muted">—</p>
              )}
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                <Phone className="h-3.5 w-3.5" />
                Phone & WhatsApp
              </p>
              <div className="mt-2 space-y-1.5">
                <p className="font-mono text-xs text-text-primary">
                  Phone:{" "}
                  {client.phone ? (
                    <a
                      href={`tel:${client.phone}`}
                      className="text-text-primary hover:text-brand-accent"
                    >
                      {client.phone}
                    </a>
                  ) : (
                    <span className="text-text-muted">—</span>
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-text-primary">
                  <span>
                    WhatsApp:{" "}
                    {client.whatsappNumber ?? (
                      <span className="text-text-muted">—</span>
                    )}
                  </span>
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-status-positive/35 bg-status-positive-bg px-2 py-0.5 font-sans text-[11px] font-medium text-status-positive hover:opacity-90"
                    >
                      <MessageCircle className="h-3 w-3" />
                      Open Chat
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5 sm:col-span-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                <MapPin className="h-3.5 w-3.5" />
                Address
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-text-secondary">
                {client.address ?? "No address recorded."}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Record Metadata & Notes */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Record Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Client ID</span>
                <span className="font-mono text-text-primary">
                  {client.clientCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Created</span>
                <span className="font-mono text-text-secondary tabular-nums">
                  {formatIstDateTime(client.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Created By</span>
                <span className="font-mono text-text-secondary">
                  {client.createdBy ? `@${client.createdBy.username}` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">Last Updated</span>
                <span className="font-mono text-text-secondary tabular-nums">
                  {formatIstDateTime(client.updatedAt)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <StickyNote className="h-4 w-4 text-brand-accent" />
                  Client Notes
                </CardTitle>
                <Badge tone="warning">Internal Only</Badge>
              </div>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-xs text-text-secondary leading-relaxed">
                {client.notes ?? "No internal notes recorded for this client."}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Associated Projects */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FolderKanban className="h-4 w-4 text-brand-accent" />
                Associated Projects ({client.projects.length})
              </CardTitle>
              <CardDescription>
                Complete list of active and historical projects commissioned by{" "}
                {client.displayName}.
              </CardDescription>
            </div>
            {client.status === "ACTIVE" && (
              <Link
                href={`/projects?newForClient=${client.publicId}`}
                className="inline-flex min-h-9 items-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary transition-colors hover:border-brand-primary/50 hover:text-brand-accent"
              >
                + Add Project
              </Link>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {client.projects.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium text-text-primary">
                No projects linked to this client yet
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Create a project from here or the Projects directory to start
                tracking delivery and team assignments.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle bg-bg-elevated/40 text-text-muted">
                      <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                        Project
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                        Type
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                        Status
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                        Timeline
                      </th>
                      <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                        Team
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase tracking-wider">
                        Open
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {client.projects.map((project) => (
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
                            <p className="font-semibold text-sm text-text-primary group-hover:text-brand-accent">
                              {project.name}
                            </p>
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
                        <td className="px-4 py-3.5 font-mono text-[11px] text-text-secondary tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="h-3 w-3 text-text-muted" />
                            <span>
                              {formatCalendarDate(project.startDate)} →{" "}
                              {formatCalendarDate(project.expectedDeliveryDate)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          {project.assignees.length === 0 ? (
                            <span className="text-text-muted">Unassigned</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {project.assignees.map((member) => (
                                <Badge
                                  key={member.userPublicId}
                                  tone={member.isActive ? "neutral" : "warning"}
                                >
                                  @{member.username}
                                  {!member.isActive ? " (Deactivated)" : ""}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <Link
                            href={`/projects/${project.publicId}`}
                            className="inline-flex min-h-8 items-center rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary"
                          >
                            Details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="divide-y divide-border-subtle md:hidden">
                {client.projects.map((project) => (
                  <Link
                    key={project.publicId}
                    href={`/projects/${project.publicId}`}
                    className="block space-y-2 p-4 hover:bg-bg-elevated/35"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] text-brand-accent">
                          {project.projectCode}
                        </p>
                        <p className="truncate text-sm font-semibold text-text-primary">
                          {project.name}
                        </p>
                      </div>
                      <ProjectStatusBadge status={project.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                      {project.projectType && <span>{project.projectType}</span>}
                      {project.isArchived && (
                        <Badge tone="warning">Archived</Badge>
                      )}
                      <span className="font-mono text-[11px]">
                        Due {formatCalendarDate(project.expectedDeliveryDate)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Client Audit History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-brand-accent" />
            Client Activity History
          </CardTitle>
          <CardDescription>
            Append-only audit trail for this client record (IST timestamps).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {client.recentActivity.length === 0 ? (
            <p className="text-xs text-text-muted">No activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-border-subtle">
              {client.recentActivity.map((log) => (
                <div
                  key={log.publicId}
                  className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge
                      tone={
                        log.action.includes("ARCHIVED")
                          ? "warning"
                          : log.action.includes("CREATED") ||
                              log.action.includes("RESTORED")
                            ? "positive"
                            : "info"
                      }
                    >
                      {log.action}
                    </Badge>
                    <span className="font-mono text-text-primary">
                      {log.actorUsername ? `@${log.actorUsername}` : "system"}
                    </span>
                    {log.actorRole && (
                      <span className="text-text-muted">({log.actorRole})</span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-text-muted tabular-nums">
                    {formatIstDateTime(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
