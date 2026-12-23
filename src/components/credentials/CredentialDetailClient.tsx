"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  Globe,
  History,
  KeyRound,
  Lock,
  Pencil,
  ShieldAlert,
  User,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import {
  archiveCredentialAction,
  restoreCredentialAction,
} from "@/server/actions/credentials";
import type { ClientOptionDto } from "@/server/queries/clients";
import type {
  CredentialDetailDto,
  ProjectOptionForCredentialDto,
} from "@/server/queries/credentials";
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
import { PageHeader } from "@/components/ui/PageHeader";
import { CredentialFormModal } from "@/components/credentials/CredentialFormModal";
import { SecretFieldRow } from "@/components/credentials/SecretFieldRow";

function getAuditTone(action: string) {
  if (action.includes("FAILED") || action.includes("RATE_LIMITED")) {
    return "danger" as const;
  }
  if (action.includes("REVEALED") || action.includes("COPIED")) {
    return "vault" as const;
  }
  if (action.includes("ARCHIVED")) return "warning" as const;
  if (action.includes("CREATED") || action.includes("RESTORED")) {
    return "positive" as const;
  }
  return "info" as const;
}

function summarizeCredentialAudit(
  action: string,
  metadata: Record<string, unknown> | null,
): string | null {
  if (!metadata) return null;
  if (action === "CREDENTIAL_REVEALED" || action === "CREDENTIAL_COPIED") {
    const label = metadata.fieldLabel ? String(metadata.fieldLabel) : "field";
    const archivedTag =
      metadata.credentialStatus === "ARCHIVED" ? " · [Archived Credential]" : "";
    return `${action === "CREDENTIAL_REVEALED" ? "Revealed" : "Copied"} "${label}"${archivedTag}`;
  }
  if (action === "CREDENTIAL_UPDATED") {
    const parts: string[] = [];
    if (
      Array.isArray(metadata.changedMetadataFields) &&
      metadata.changedMetadataFields.length > 0
    ) {
      parts.push(`Meta: ${metadata.changedMetadataFields.join(", ")}`);
    }
    if (
      Array.isArray(metadata.addedFieldLabels) &&
      metadata.addedFieldLabels.length > 0
    ) {
      parts.push(`Added: ${metadata.addedFieldLabels.join(", ")}`);
    }
    if (
      Array.isArray(metadata.updatedFieldLabels) &&
      metadata.updatedFieldLabels.length > 0
    ) {
      parts.push(`Updated: ${metadata.updatedFieldLabels.join(", ")}`);
    }
    if (
      Array.isArray(metadata.removedFieldLabels) &&
      metadata.removedFieldLabels.length > 0
    ) {
      parts.push(`Removed: ${metadata.removedFieldLabels.join(", ")}`);
    }
    return parts.join(" · ") || "Credential updated";
  }
  if (action === "CREDENTIAL_KEY_ROTATED") {
    return `Key rotated: V${String(metadata.previousKeyVersion ?? "?")} → V${String(metadata.newKeyVersion ?? "?")} (${String(metadata.rotationMode ?? "KEK_REWRAP")})`;
  }
  if (action === "CREDENTIAL_CREATED") {
    return `Created under KEK V${String(metadata.kekKeyVersion ?? "1")} (${String(metadata.secretFieldCount ?? 0)} encrypted field(s))`;
  }
  return null;
}

function CopyableIdentifierRow({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission failure
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-canvas/50 px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
          {label}
        </p>
        <p className="mt-0.5 truncate font-mono text-xs text-text-primary">
          {value ?? "—"}
        </p>
      </div>
      {value && (
        <Button type="button" size="sm" variant="ghost" onClick={handleCopy}>
          {copied ? (
            <Check className="h-3.5 w-3.5 text-status-positive" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      )}
    </div>
  );
}

export function CredentialDetailClient({
  credential,
  vaultConfigured,
  activeClients,
  projectOptions,
  platforms,
  categories,
}: {
  credential: CredentialDetailDto;
  vaultConfigured: boolean;
  activeClients: ClientOptionDto[];
  projectOptions: ProjectOptionForCredentialDto[];
  platforms: string[];
  categories: string[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const isArchived = credential.status === "ARCHIVED";

  function handleArchive() {
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveCredentialAction({
        credentialPublicId: credential.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to archive credential.");
        return;
      }
      setArchiveOpen(false);
      setFeedback({ type: "ok", text: res.message ?? "Credential archived." });
      router.refresh();
    });
  }

  function handleRestore() {
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreCredentialAction({
        credentialPublicId: credential.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to restore credential.");
        return;
      }
      setRestoreOpen(false);
      setFeedback({ type: "ok", text: res.message ?? "Credential restored." });
      router.refresh();
    });
  }

  const recoveryAndNotesFields = [
    credential.standardProtected.recoveryEmail,
    credential.standardProtected.recoveryPhone,
    credential.standardProtected.notes,
  ].filter((f): f is NonNullable<typeof f> => f !== null);

  return (
    <div className="space-y-6">
      <PageHeader
        title={credential.name}
        description={`${credential.platform}${
          credential.category ? ` · ${credential.category}` : ""
        } · Client: ${credential.client.displayName}`}
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Credential Vault", href: "/credentials" },
          { label: credential.credentialCode },
        ]}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="vault">
              <KeyRound className="h-3 w-3" />
              <span className="font-mono">{credential.credentialCode}</span>
            </Badge>
            <Badge tone={isArchived ? "warning" : "positive"}>
              {isArchived ? "Archived" : "Active"}
            </Badge>
            <Badge tone="neutral">KEK V{credential.kekKeyVersion}</Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isArchived && (
              <Button
                type="button"
                variant="secondary"
                disabled={!vaultConfigured}
                onClick={() => setEditOpen(true)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Credential
              </Button>
            )}
            {isArchived ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setDialogError(null);
                  setRestoreOpen(true);
                }}
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Restore Credential
              </Button>
            ) : (
              <Button
                type="button"
                variant="danger"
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
        }
      />

      {/* Mandatory Archived Warning Banner */}
      {isArchived && (
        <div className="flex flex-col gap-3 rounded-xl border border-status-warning/45 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Archived Credential — Read-Only for Edits
              </p>
              <p className="mt-0.5 opacity-90">
                Archived{" "}
                {credential.archivedAt
                  ? formatIstDateTime(credential.archivedAt)
                  : ""}
                {credential.archivedBy
                  ? ` by @${credential.archivedBy.username}`
                  : ""}
                . Encrypted secrets remain preserved and may still be revealed
                or copied for recovery — every access is logged with archived
                status. Restore this credential before editing.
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
            Restore
          </Button>
        </div>
      )}

      {!vaultConfigured && (
        <div className="flex items-start gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3.5 text-xs text-status-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Vault encryption keys are not configured in this environment. Secret
            reveal, copy, and editing are temporarily unavailable.
          </p>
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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Main Left 2 Columns */}
        <div className="space-y-6 xl:col-span-2">
          {/* Standard Login Identifiers */}
          <Card>
            <CardHeader>
              <CardTitle>Platform & Login Identifiers</CardTitle>
              <CardDescription>
                Non-secret account identifiers and portal URL for quick login.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {credential.loginUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-canvas/50 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      <Globe className="h-3 w-3" />
                      Login URL
                    </p>
                    <a
                      href={credential.loginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1.5 break-all font-mono text-xs text-brand-accent hover:underline"
                    >
                      <span>{credential.loginUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <CopyableIdentifierRow
                  label="Username"
                  value={credential.username}
                />
                <CopyableIdentifierRow
                  label="Login Email"
                  value={credential.email}
                />
                <CopyableIdentifierRow
                  label="Account ID"
                  value={credential.accountId}
                />
              </div>
            </CardContent>
          </Card>

          {/* Protected Secrets & Dynamic Custom Fields */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-status-vault" />
                    Protected Secrets & Platform Fields
                  </CardTitle>
                  <CardDescription>
                    Encrypted fields stay masked by default. Revealing displays
                    plaintext temporarily in memory for 30 seconds and logs to
                    audit history.
                  </CardDescription>
                </div>
                <Badge tone="vault">Fail-Closed Audit</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {credential.standardProtected.password && (
                <SecretFieldRow
                  credentialPublicId={credential.publicId}
                  field={credential.standardProtected.password}
                  isArchivedCredential={isArchived}
                  onAccessLogged={() => router.refresh()}
                />
              )}

              {credential.customFields.map((field) => (
                <SecretFieldRow
                  key={field.publicId}
                  credentialPublicId={credential.publicId}
                  field={field}
                  isArchivedCredential={isArchived}
                  onAccessLogged={() => router.refresh()}
                />
              ))}

              {!credential.standardProtected.password &&
                credential.customFields.length === 0 && (
                  <p className="text-xs text-text-muted">
                    No password or custom platform fields stored yet. Use Edit
                    Credential to add passwords, API keys, tokens, or connection
                    details.
                  </p>
                )}
            </CardContent>
          </Card>

          {/* Recovery & Internal Notes (Always Encrypted & Excluded from Default Handover) */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Recovery Information & Internal Notes</CardTitle>
                  <CardDescription>
                    Encrypted at rest with AES-256-GCM. Strictly excluded from
                    future Phase 7 client handovers by default.
                  </CardDescription>
                </div>
                <Badge tone="warning">INTERNAL ONLY</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {recoveryAndNotesFields.length === 0 ? (
                <p className="text-xs text-text-muted">
                  No recovery email, recovery phone, or internal notes recorded.
                </p>
              ) : (
                recoveryAndNotesFields.map((field) => (
                  <SecretFieldRow
                    key={field.publicId}
                    credentialPublicId={credential.publicId}
                    field={field}
                    isArchivedCredential={isArchived}
                    onAccessLogged={() => router.refresh()}
                  />
                ))
              )}
            </CardContent>
          </Card>

          {/* Credential Activity & Access History */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="h-4 w-4 text-brand-accent" />
                Access & Change History
              </CardTitle>
              <CardDescription>
                Append-only trail of every creation, update, reveal, copy,
                archive, restore, and key rotation event (IST).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {credential.activity.length === 0 ? (
                <p className="text-xs text-text-muted">
                  No activity recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {credential.activity.map((event) => {
                    const summary = summarizeCredentialAudit(
                      event.action,
                      event.metadata,
                    );
                    return (
                      <div
                        key={event.publicId}
                        className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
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

        {/* Right Sidebar: Client/Project Association & Envelope Metadata */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Client & Project Ownership</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  <User className="h-3 w-3" />
                  Client
                </p>
                <Link
                  href={`/clients/${credential.client.publicId}`}
                  className="mt-1.5 block text-sm font-semibold text-text-primary hover:text-brand-accent"
                >
                  {credential.client.displayName}
                </Link>
                <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                  {credential.client.clientCode}
                  {credential.client.status === "ARCHIVED"
                    ? " · Archived Client"
                    : ""}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  <FolderKanban className="h-3 w-3" />
                  Associated Project
                </p>
                {credential.project ? (
                  <>
                    <Link
                      href={`/projects/${credential.project.publicId}/credentials`}
                      className="mt-1.5 block text-sm font-semibold text-text-primary hover:text-brand-accent"
                    >
                      {credential.project.name}
                    </Link>
                    <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                      {credential.project.projectCode}
                      {credential.project.isArchived
                        ? " · Archived Project"
                        : ""}
                    </p>
                  </>
                ) : (
                  <p className="mt-1.5 text-text-muted">
                    Client-level account (not tied to a single project)
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Vault Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Encryption</span>
                <span className="font-mono text-status-vault">
                  AES-256-GCM Envelope
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">KEK / DEK Version</span>
                <span className="font-mono text-text-primary">
                  KEK V{credential.kekKeyVersion} · DEK v{credential.dekVersion}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Record Revision</span>
                <span className="font-mono text-text-secondary">
                  v{credential.recordVersion}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Phase 7 Handover</span>
                <Badge tone={credential.handoverEligible ? "info" : "neutral"}>
                  {credential.handoverEligible ? "Opt-In Eligible" : "Internal"}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-text-muted">Created</span>
                <span className="font-mono text-text-secondary tabular-nums">
                  {formatIstDateTime(credential.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">Last Updated</span>
                <span className="font-mono text-text-secondary tabular-nums">
                  {formatIstDateTime(credential.updatedAt)}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Edit Credential Modal */}
      <CredentialFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        mode="edit"
        initialCredential={credential}
        activeClients={activeClients}
        projectOptions={projectOptions}
        platformSuggestions={platforms}
        categorySuggestions={categories}
        onSuccess={() =>
          setFeedback({
            type: "ok",
            text: "Credential changes encrypted and saved.",
          })
        }
      />

      {/* Archive Confirmation */}
      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={handleArchive}
        title="Archive Credential"
        confirmLabel="Archive Credential"
        confirmVariant="danger"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Archive{" "}
            <span className="font-semibold text-text-primary">
              {credential.name} ({credential.credentialCode})
            </span>
            ? Encrypted data and client/project history remain preserved.
            Audited reveal/copy remains available with an archived warning;
            edits require restoring first.
          </>
        }
      />

      {/* Restore Confirmation */}
      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onConfirm={handleRestore}
        title="Restore Credential"
        confirmLabel="Restore to Active"
        confirmVariant="primary"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Restore{" "}
            <span className="font-semibold text-text-primary">
              {credential.name} ({credential.credentialCode})
            </span>{" "}
            to Active status?
          </>
        }
      />
    </div>
  );
}
