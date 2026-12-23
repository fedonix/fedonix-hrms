"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import type { CredentialFilterStatus } from "@/lib/validators/credentials";
import {
  archiveCredentialAction,
  restoreCredentialAction,
} from "@/server/actions/credentials";
import type { ClientOptionDto } from "@/server/queries/clients";
import type {
  CredentialListItemDto,
  CredentialListResult,
  ProjectOptionForCredentialDto,
} from "@/server/queries/credentials";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { CredentialFormModal } from "@/components/credentials/CredentialFormModal";

export function CredentialsDirectoryClient({
  data,
  filters,
  basePath = "/credentials",
  embeddedProjectContext,
  vaultConfigured,
  activeClients,
  allClients,
  projectOptions,
  platforms,
  categories,
}: {
  data: CredentialListResult;
  filters: {
    q: string;
    status: CredentialFilterStatus;
    clientPublicId: string;
    projectPublicId: string;
    platform: string;
    category: string;
  };
  basePath?: string;
  embeddedProjectContext?: {
    clientPublicId: string;
    projectPublicId: string;
    projectCode: string;
    projectName: string;
  };
  vaultConfigured: boolean;
  activeClients: ClientOptionDto[];
  allClients: ClientOptionDto[];
  projectOptions: ProjectOptionForCredentialDto[];
  platforms: string[];
  categories: string[];
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  const [searchInput, setSearchInput] = useState(filters.q);
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] =
    useState<CredentialListItemDto | null>(null);
  const [restoreTarget, setRestoreTarget] =
    useState<CredentialListItemDto | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function pushFilters(next: Partial<typeof filters> & { page?: number }) {
    const merged = {
      q: next.q ?? filters.q,
      status: next.status ?? filters.status,
      clientPublicId: embeddedProjectContext
        ? ""
        : (next.clientPublicId ?? filters.clientPublicId),
      projectPublicId: embeddedProjectContext
        ? ""
        : (next.projectPublicId ?? filters.projectPublicId),
      platform: next.platform ?? filters.platform,
      category: next.category ?? filters.category,
      page: next.page ?? 1,
    };

    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ACTIVE") params.set("status", merged.status);
    if (merged.clientPublicId) {
      params.set("clientPublicId", merged.clientPublicId);
    }
    if (merged.projectPublicId) {
      params.set("projectPublicId", merged.projectPublicId);
    }
    if (merged.platform) params.set("platform", merged.platform);
    if (merged.category) params.set("category", merged.category);
    if (merged.page > 1) params.set("page", String(merged.page));

    const qs = params.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath);
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleResetFilters() {
    setSearchInput("");
    router.push(basePath);
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveCredentialAction({
        credentialPublicId: archiveTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to archive credential.");
        return;
      }
      setArchiveTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Credential archived.",
      });
      router.refresh();
    });
  }

  function handleConfirmRestore() {
    if (!restoreTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreCredentialAction({
        credentialPublicId: restoreTarget.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to restore credential.");
        return;
      }
      setRestoreTarget(null);
      setBanner({
        type: "ok",
        text: res.message ?? "Credential restored.",
      });
      router.refresh();
    });
  }

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "ACTIVE" ||
    (!embeddedProjectContext && Boolean(filters.clientPublicId)) ||
    (!embeddedProjectContext && Boolean(filters.projectPublicId)) ||
    Boolean(filters.platform) ||
    Boolean(filters.category);

  const visibleProjectFilters = filters.clientPublicId
    ? projectOptions.filter((p) => p.clientPublicId === filters.clientPublicId)
    : projectOptions;

  return (
    <div className="space-y-6">
      {!embeddedProjectContext ? (
        <PageHeader
          title="Credential Vault"
          description="AES-256-GCM envelope-encrypted client and project credentials. Secrets stay masked in all lists and require explicit audited reveal or copy."
          breadcrumbs={[
            { label: "Dashboard", href: "/" },
            { label: "Credential Vault" },
          ]}
          badge={
            <Badge tone="vault">
              <KeyRound className="h-3 w-3" />
              {data.counts.active} Active
            </Badge>
          }
          actions={
            <Button
              type="button"
              onClick={() => setCreateOpen(true)}
              disabled={!vaultConfigured}
            >
              <Plus className="h-4 w-4" />
              Add Credential
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">
              Project Credentials ({data.counts.active} Active)
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Encrypted platform credentials linked to{" "}
              {embeddedProjectContext.projectCode}. All active FEDONIX accounts
              share operational access.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setCreateOpen(true)}
            disabled={!vaultConfigured}
          >
            <Plus className="h-4 w-4" />
            Add Project Credential
          </Button>
        </div>
      )}

      {!vaultConfigured && (
        <div className="flex items-start gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              Credential Vault Encryption Key Not Configured
            </p>
            <p className="mt-0.5 opacity-90">
              Set <code className="font-mono">CREDENTIAL_MASTER_KEY_V1</code>{" "}
              (base64 32-byte key) and{" "}
              <code className="font-mono">CREDENTIAL_ACTIVE_KEY_VERSION=1</code>{" "}
              in your server environment before storing or revealing encrypted
              credentials.
            </p>
          </div>
        </div>
      )}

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

      {/* Search & Filter Bar (Non-Secret Metadata Only) */}
      <Card className="p-4">
        <div className="flex flex-col gap-3">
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
                size="sm"
                variant="ghost"
                onClick={handleResetFilters}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            )}
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div
              className={`relative ${
                embeddedProjectContext ? "md:col-span-6" : "md:col-span-4"
              }`}
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, code, platform, username, email..."
                className="pl-9"
              />
            </div>

            {!embeddedProjectContext && (
              <>
                <div className="md:col-span-2">
                  <Select
                    aria-label="Filter by client"
                    value={filters.clientPublicId}
                    onChange={(e) =>
                      pushFilters({
                        clientPublicId: e.target.value,
                        projectPublicId: "",
                        page: 1,
                      })
                    }
                  >
                    <option value="">All Clients</option>
                    {allClients.map((c) => (
                      <option key={c.publicId} value={c.publicId}>
                        {c.displayName} ({c.clientCode})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="md:col-span-2">
                  <Select
                    aria-label="Filter by project"
                    value={filters.projectPublicId}
                    onChange={(e) =>
                      pushFilters({ projectPublicId: e.target.value, page: 1 })
                    }
                  >
                    <option value="">All Projects</option>
                    {visibleProjectFilters.map((p) => (
                      <option key={p.publicId} value={p.publicId}>
                        {p.projectCode} — {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </>
            )}

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by platform"
                value={filters.platform}
                onChange={(e) =>
                  pushFilters({ platform: e.target.value, page: 1 })
                }
              >
                <option value="">All Platforms</option>
                {platforms.map((pl) => (
                  <option key={pl} value={pl}>
                    {pl}
                  </option>
                ))}
              </Select>
            </div>

            <div
              className={`flex gap-2 ${
                embeddedProjectContext ? "md:col-span-4" : "md:col-span-2"
              }`}
            >
              <Select
                aria-label="Filter by category"
                value={filters.category}
                onChange={(e) =>
                  pushFilters({ category: e.target.value, page: 1 })
                }
                className="min-w-0 flex-1"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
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

      {/* Results List (Strictly Masked Metadata) */}
      {data.items.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? "No matching credentials found"
              : "No credentials stored yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your non-secret metadata search or filters."
              : activeClients.length === 0
                ? "Create an active client first before adding credentials to the vault."
                : "Store client hosting, domain, email, CMS, database, and API credentials with AES-256-GCM encryption."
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
              <Button
                type="button"
                onClick={() => setCreateOpen(true)}
                disabled={!vaultConfigured}
              >
                <Plus className="h-4 w-4" />
                Add First Credential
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
                    Credential
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Client / Project
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Identifiers
                  </th>
                  <th className="px-4 py-3 font-semibold uppercase tracking-wider">
                    Vault Protection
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
                {data.items.map((cred) => (
                  <tr
                    key={cred.publicId}
                    className="transition-colors hover:bg-bg-elevated/35"
                  >
                    <td className="px-4 py-3.5">
                      <Link
                        href={`/credentials/${cred.publicId}`}
                        className="group block"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-status-vault">
                            {cred.credentialCode}
                          </span>
                          <span className="font-semibold text-sm text-text-primary group-hover:text-brand-accent transition-colors">
                            {cred.name}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-text-muted">
                          <span>{cred.platform}</span>
                          {cred.category && <span>· {cred.category}</span>}
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="space-y-0.5">
                        <Link
                          href={`/clients/${cred.client.publicId}`}
                          className="block font-medium text-text-primary hover:text-brand-accent"
                        >
                          {cred.client.displayName}
                        </Link>
                        {cred.project ? (
                          <Link
                            href={`/projects/${cred.project.publicId}`}
                            className="block font-mono text-[11px] text-text-muted hover:text-brand-accent"
                          >
                            {cred.project.projectCode} · {cred.project.name}
                          </Link>
                        ) : (
                          <span className="text-[11px] text-text-muted">
                            Client-level
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="space-y-0.5 font-mono text-[11px] text-text-secondary">
                        {cred.username && <p>user: {cred.username}</p>}
                        {cred.email && (
                          <p className="truncate max-w-[200px]">{cred.email}</p>
                        )}
                        {cred.accountId && <p>id: {cred.accountId}</p>}
                        {!cred.username && !cred.email && !cred.accountId && (
                          <span className="font-sans text-text-muted">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="vault">
                          <Lock className="h-3 w-3" />
                          {cred.encryptedFieldCount} encrypted
                        </Badge>
                        {cred.customFieldCount > 0 && (
                          <Badge tone="neutral">
                            {cred.customFieldCount} custom
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge
                        tone={cred.status === "ACTIVE" ? "positive" : "warning"}
                      >
                        {cred.status === "ACTIVE" ? "Active" : "Archived"}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-text-muted tabular-nums">
                      {formatIstDateTime(cred.updatedAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {cred.loginUrl && (
                          <a
                            href={cred.loginUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open Login URL"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-text-muted hover:border-border-strong hover:text-text-primary"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <Link
                          href={`/credentials/${cred.publicId}`}
                          className="inline-flex min-h-8 items-center rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
                        >
                          Open
                        </Link>
                        {cred.status === "ACTIVE" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            title="Archive credential"
                            onClick={() => {
                              setDialogError(null);
                              setArchiveTarget(cred);
                            }}
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            title="Restore credential"
                            onClick={() => {
                              setDialogError(null);
                              setRestoreTarget(cred);
                            }}
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="divide-y divide-border-subtle md:hidden">
            {data.items.map((cred) => (
              <div key={cred.publicId} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/credentials/${cred.publicId}`}
                    className="min-w-0 flex-1"
                  >
                    <p className="font-mono text-[11px] text-status-vault">
                      {cred.credentialCode} · {cred.platform}
                    </p>
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {cred.name}
                    </p>
                    <p className="truncate text-xs text-text-muted">
                      {cred.client.displayName}
                      {cred.project ? ` · ${cred.project.projectCode}` : ""}
                    </p>
                  </Link>
                  <Badge
                    tone={cred.status === "ACTIVE" ? "positive" : "warning"}
                  >
                    {cred.status === "ACTIVE" ? "Active" : "Archived"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="vault">
                    <Lock className="h-3 w-3" />
                    {cred.encryptedFieldCount} encrypted
                  </Badge>
                  {cred.category && (
                    <Badge tone="neutral">{cred.category}</Badge>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Link
                    href={`/credentials/${cred.publicId}`}
                    className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated px-3 text-xs font-medium text-text-primary"
                  >
                    View & Access
                  </Link>
                  {cred.status === "ACTIVE" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setDialogError(null);
                        setArchiveTarget(cred);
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
                        setRestoreTarget(cred);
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

      {/* Create Credential Modal */}
      <CredentialFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        mode="create"
        defaultClientPublicId={embeddedProjectContext?.clientPublicId}
        defaultProjectPublicId={embeddedProjectContext?.projectPublicId}
        lockProjectScope={Boolean(embeddedProjectContext)}
        activeClients={activeClients}
        projectOptions={projectOptions}
        platformSuggestions={platforms}
        categorySuggestions={categories}
        onSuccess={({ credentialCode }) =>
          setBanner({
            type: "ok",
            text: `Credential ${credentialCode} encrypted and stored securely.`,
          })
        }
      />

      {/* Archive Confirmation */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archive Credential"
        confirmLabel="Archive Credential"
        confirmVariant="danger"
        loading={isMutating}
        error={dialogError}
        description={
          archiveTarget ? (
            <>
              Archive{" "}
              <span className="font-semibold text-text-primary">
                {archiveTarget.name} ({archiveTarget.credentialCode})
              </span>
              ? Encrypted data and client/project links remain preserved.
              Archived credentials remain available for audited reveal/copy with
              a warning banner, and require restore before editing.
            </>
          ) : null
        }
      />

      {/* Restore Confirmation */}
      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
        title="Restore Credential"
        confirmLabel="Restore to Active"
        confirmVariant="primary"
        loading={isMutating}
        error={dialogError}
        description={
          restoreTarget ? (
            <>
              Restore{" "}
              <span className="font-semibold text-text-primary">
                {restoreTarget.name} ({restoreTarget.credentialCode})
              </span>{" "}
              to Active status? Editing will be re-enabled.
            </>
          ) : null
        }
      />
    </div>
  );
}
