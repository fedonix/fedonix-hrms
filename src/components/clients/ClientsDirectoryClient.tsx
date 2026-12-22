"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Building2,
  FolderKanban,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  RotateCcw,
  Search,
  User,
  Users,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import {
  buildWhatsAppHref,
  CLIENT_TYPE_LABELS,
  type ClientFilterStatus,
  type ClientFilterType,
} from "@/lib/validators/clients";
import {
  archiveClientAction,
  restoreClientAction,
} from "@/server/actions/clients";
import type {
  ClientListItemDto,
  ClientListResult,
} from "@/server/queries/clients";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { ClientStatusBadge } from "@/components/ui/ProjectStatusBadge";
import { Select } from "@/components/ui/Select";
import { ClientFormModal } from "@/components/clients/ClientFormModal";

export function ClientsDirectoryClient({
  data,
  filters,
  businessTypes,
}: {
  data: ClientListResult;
  filters: {
    q: string;
    status: ClientFilterStatus;
    clientType: ClientFilterType;
    businessType: string;
  };
  businessTypes: string[];
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  const [searchInput, setSearchInput] = useState(filters.q);
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ClientListItemDto | null>(
    null,
  );
  const [restoreTarget, setRestoreTarget] = useState<ClientListItemDto | null>(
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
      clientType: next.clientType ?? filters.clientType,
      businessType: next.businessType ?? filters.businessType,
      page: next.page ?? 1,
    };

    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ACTIVE") params.set("status", merged.status);
    if (merged.clientType !== "ALL") params.set("clientType", merged.clientType);
    if (merged.businessType) params.set("businessType", merged.businessType);
    if (merged.page > 1) params.set("page", String(merged.page));

    const qs = params.toString();
    router.push(qs ? `/clients?${qs}` : "/clients");
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleResetFilters() {
    setSearchInput("");
    router.push("/clients");
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveClientAction({
        clientPublicId: archiveTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not archive client.");
        return;
      }
      setArchiveTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Client archived.",
      });
      router.refresh();
    });
  }

  function handleConfirmRestore() {
    if (!restoreTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreClientAction({
        clientPublicId: restoreTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not restore client.");
        return;
      }
      setRestoreTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Client restored.",
      });
      router.refresh();
    });
  }

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "ACTIVE" ||
    filters.clientType !== "ALL" ||
    Boolean(filters.businessType);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        description="Manage FEDONIX business and individual clients, contact details, and linked project history."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Clients" },
        ]}
        badge={
          <Badge tone="brand">
            <Users className="h-3 w-3" />
            {data.counts.active} Active
          </Badge>
        }
        actions={
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Client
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

      {/* Filter & Search Toolbar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          {/* Status Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                  onClick={() => pushFilters({ status: tab.key, page: 1 })}
                  className={`min-h-8 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                    filters.status === tab.key
                      ? "bg-brand-primary text-white"
                      : "text-text-muted hover:text-text-primary"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            )}
          </div>

          {/* Search + Dropdowns */}
          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, code, business, email, phone..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by client category"
                value={filters.clientType}
                onChange={(e) =>
                  pushFilters({
                    clientType: e.target.value as ClientFilterType,
                    page: 1,
                  })
                }
              >
                <option value="ALL">All Categories</option>
                <option value="BUSINESS">Business</option>
                <option value="INDIVIDUAL">Individual</option>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Filter by business type"
                value={filters.businessType}
                onChange={(e) =>
                  pushFilters({ businessType: e.target.value, page: 1 })
                }
              >
                <option value="">All Industries / Types</option>
                {businessTypes.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Button type="submit" variant="secondary" className="w-full">
                Search
              </Button>
            </div>
          </form>
        </div>
      </Card>

      {/* Results List */}
      {data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? "No matching clients found"
              : "No clients recorded yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search query, status tab, or category filters."
              : "Create your first business or individual client to start linking projects and tracking delivery."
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
            ) : (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                Add First Client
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
                    Client
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Contact
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Category / Type
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Projects
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Updated
                  </th>
                  <th className="px-4 py-3 text-right font-semibold uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.items.map((client) => {
                  const waHref = buildWhatsAppHref(client.whatsappNumber);
                  return (
                    <tr
                      key={client.publicId}
                      className="transition-colors hover:bg-bg-elevated/35"
                    >
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/clients/${client.publicId}`}
                          className="group block"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-brand-accent">
                              {client.clientCode}
                            </span>
                            <span className="font-semibold text-sm text-text-primary group-hover:text-brand-accent transition-colors">
                              {client.displayName}
                            </span>
                          </div>
                          {client.businessName &&
                            client.businessName !== client.displayName && (
                              <p className="mt-0.5 text-xs text-text-muted">
                                {client.businessName}
                              </p>
                            )}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="space-y-0.5 text-text-secondary">
                          {client.contactPerson && (
                            <p className="font-medium text-text-primary">
                              {client.contactPerson}
                            </p>
                          )}
                          {client.email && (
                            <p className="flex items-center gap-1.5 text-text-muted">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="truncate max-w-[180px]">
                                {client.email}
                              </span>
                            </p>
                          )}
                          {(client.phone || client.whatsappNumber) && (
                            <div className="flex flex-wrap items-center gap-2 text-text-muted">
                              {client.phone && (
                                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                                  <Phone className="h-3 w-3" />
                                  {client.phone}
                                </span>
                              )}
                              {waHref && (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-status-positive hover:underline"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  WhatsApp
                                </a>
                              )}
                            </div>
                          )}
                          {!client.contactPerson &&
                            !client.email &&
                            !client.phone &&
                            !client.whatsappNumber && (
                              <span className="text-text-muted">—</span>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone="neutral">
                            {client.clientType === "BUSINESS" ? (
                              <Building2 className="h-3 w-3" />
                            ) : (
                              <User className="h-3 w-3" />
                            )}
                            {CLIENT_TYPE_LABELS[client.clientType]}
                          </Badge>
                          {client.businessType && (
                            <span className="text-xs text-text-muted">
                              {client.businessType}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/clients/${client.publicId}`}
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-text-secondary hover:text-brand-accent tabular-nums"
                        >
                          <FolderKanban className="h-3.5 w-3.5 text-text-muted" />
                          <span>{client.totalProjects}</span>
                          {client.activeProjects > 0 && (
                            <span className="text-[11px] text-status-info">
                              ({client.activeProjects} active)
                            </span>
                          )}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <ClientStatusBadge status={client.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-text-muted tabular-nums">
                        {formatIstDateTime(client.updatedAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Link
                            href={`/clients/${client.publicId}`}
                            className="inline-flex min-h-8 items-center rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
                          >
                            View
                          </Link>
                          {client.status === "ACTIVE" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setDialogError(null);
                                setArchiveTarget(client);
                              }}
                              title="Archive client"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setDialogError(null);
                                setRestoreTarget(client);
                              }}
                              title="Restore client"
                            >
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            </Button>
                          )}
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
            {data.items.map((client) => (
              <div key={client.publicId} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/clients/${client.publicId}`}
                    className="min-w-0 flex-1"
                  >
                    <p className="font-mono text-[11px] text-brand-accent">
                      {client.clientCode}
                    </p>
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {client.displayName}
                    </p>
                    {client.businessName &&
                      client.businessName !== client.displayName && (
                        <p className="truncate text-xs text-text-muted">
                          {client.businessName}
                        </p>
                      )}
                  </Link>
                  <ClientStatusBadge status={client.status} />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                  <Badge tone="neutral">
                    {CLIENT_TYPE_LABELS[client.clientType]}
                  </Badge>
                  {client.businessType && (
                    <Badge tone="neutral">{client.businessType}</Badge>
                  )}
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <FolderKanban className="h-3.5 w-3.5" />
                    {client.totalProjects} project(s)
                  </span>
                </div>

                {(client.contactPerson || client.phone || client.email) && (
                  <div className="space-y-1 text-xs text-text-secondary">
                    {client.contactPerson && <p>{client.contactPerson}</p>}
                    {client.phone && (
                      <p className="font-mono text-text-muted">
                        {client.phone}
                      </p>
                    )}
                    {client.email && (
                      <p className="truncate text-text-muted">{client.email}</p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <Link
                    href={`/clients/${client.publicId}`}
                    className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary"
                  >
                    View Profile
                  </Link>
                  {client.status === "ACTIVE" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setDialogError(null);
                        setArchiveTarget(client);
                      }}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archive
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setDialogError(null);
                        setRestoreTarget(client);
                      }}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Restore
                    </Button>
                  )}
                </div>
              </div>
            ))}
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

      {/* Create Client Modal */}
      <ClientFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        mode="create"
        businessTypeSuggestions={businessTypes}
        onSuccess={({ clientCode }) =>
          setBanner({
            type: "ok",
            text: `Client ${clientCode} created successfully.`,
          })
        }
      />

      {/* Archive Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archive Client"
        confirmLabel="Archive Client"
        confirmVariant="danger"
        loading={isMutating}
        error={dialogError}
        description={
          archiveTarget ? (
            <>
              Are you sure you want to archive{" "}
              <span className="font-semibold text-text-primary">
                {archiveTarget.displayName} ({archiveTarget.clientCode})
              </span>
              ? Archived clients cannot be selected for new projects until
              restored.
            </>
          ) : null
        }
        warning={
          archiveTarget ? (
            <>
              This client has{" "}
              <strong className="font-semibold">
                {archiveTarget.totalProjects} associated project(s)
              </strong>
              {archiveTarget.activeProjects > 0
                ? ` (${archiveTarget.activeProjects} currently active)`
                : ""}
              . Archiving this client will{" "}
              <strong>not delete or modify</strong> any associated projects or
              historical records.
            </>
          ) : null
        }
      />

      {/* Restore Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
        title="Restore Client"
        confirmLabel="Restore to Active"
        confirmVariant="primary"
        loading={isMutating}
        error={dialogError}
        description={
          restoreTarget ? (
            <>
              Restore{" "}
              <span className="font-semibold text-text-primary">
                {restoreTarget.displayName} ({restoreTarget.clientCode})
              </span>{" "}
              to Active status? The client will again be available when creating
              new projects.
            </>
          ) : null
        }
      />
    </div>
  );
}
