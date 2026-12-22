"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  FolderPlus,
  Pencil,
} from "lucide-react";
import {
  archiveClientAction,
  restoreClientAction,
} from "@/server/actions/clients";
import type { ClientDetailDto } from "@/server/queries/clients";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ClientFormModal } from "@/components/clients/ClientFormModal";

export function ClientProfileActions({
  client,
  businessTypeSuggestions,
}: {
  client: ClientDetailDto;
  businessTypeSuggestions: string[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const activeProjectsCount = client.projects.filter(
    (p) => !p.isArchived && p.status !== "COMPLETED" && p.status !== "CANCELLED",
  ).length;

  function handleArchive() {
    setDialogError(null);
    startTransition(async () => {
      const res = await archiveClientAction({
        clientPublicId: client.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to archive client.");
        return;
      }
      setArchiveOpen(false);
      router.refresh();
    });
  }

  function handleRestore() {
    setDialogError(null);
    startTransition(async () => {
      const res = await restoreClientAction({
        clientPublicId: client.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Unable to restore client.");
        return;
      }
      setRestoreOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {client.status === "ACTIVE" && (
          <Link
            href={`/projects?newForClient=${client.publicId}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-white shadow-[var(--shadow-brand-glow)] transition-colors hover:bg-brand-hover"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Project
          </Link>
        )}

        <Button
          type="button"
          size="md"
          variant="secondary"
          onClick={() => setEditOpen(true)}
        >
          <Pencil className="h-3.5 w-3.5" />
          Edit Client
        </Button>

        {client.status === "ACTIVE" ? (
          <Button
            type="button"
            size="md"
            variant="danger"
            onClick={() => {
              setDialogError(null);
              setArchiveOpen(true);
            }}
          >
            <Archive className="h-3.5 w-3.5" />
            Archive
          </Button>
        ) : (
          <Button
            type="button"
            size="md"
            variant="primary"
            onClick={() => {
              setDialogError(null);
              setRestoreOpen(true);
            }}
          >
            <ArchiveRestore className="h-3.5 w-3.5" />
            Restore Client
          </Button>
        )}
      </div>

      <ClientFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        mode="edit"
        initialClient={client}
        businessTypeSuggestions={businessTypeSuggestions}
      />

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={handleArchive}
        title="Archive Client"
        confirmLabel="Archive Client"
        confirmVariant="danger"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Archive{" "}
            <span className="font-semibold text-text-primary">
              {client.displayName} ({client.clientCode})
            </span>
            ? Archived clients are excluded from new project creation until
            restored.
          </>
        }
        warning={
          <>
            This client currently has{" "}
            <strong>{client.projects.length} associated project(s)</strong>
            {activeProjectsCount > 0
              ? ` (${activeProjectsCount} currently active)`
              : ""}
            . Every associated project will remain completely preserved and
            accessible.
          </>
        }
      />

      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onConfirm={handleRestore}
        title="Restore Client"
        confirmLabel="Restore to Active"
        confirmVariant="primary"
        loading={isPending}
        error={dialogError}
        description={
          <>
            Restore{" "}
            <span className="font-semibold text-text-primary">
              {client.displayName} ({client.clientCode})
            </span>{" "}
            to Active status?
          </>
        }
      />
    </>
  );
}
