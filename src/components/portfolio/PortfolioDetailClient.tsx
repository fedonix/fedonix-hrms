"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderKanban,
  Globe,
  Lock,
  MessageCircle,
  ShieldCheck,
  Star,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import {
  archivePortfolioProjectAction,
  publishPortfolioProjectAction,
  restorePortfolioProjectAction,
  toggleFeaturedPortfolioAction,
  unpublishPortfolioProjectAction,
} from "@/server/actions/portfolio";
import type { PortfolioDetailDto } from "@/server/queries/portfolio";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PortfolioForm } from "@/components/portfolio/PortfolioForm";
import { PortfolioImageManager } from "@/components/portfolio/PortfolioImageManager";
import { PortfolioPublicPreview } from "@/components/portfolio/PortfolioPublicPreview";
import {
  PortfolioFeaturedBadge,
  PortfolioStatusBadge,
} from "@/components/portfolio/PortfolioStatusBadge";

export function PortfolioDetailClient({
  entry,
  industries,
  showBreadcrumbs = true,
}: {
  entry: PortfolioDetailDto;
  industries: string[];
  showBreadcrumbs?: boolean;
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  const [tab, setTab] = useState<"details" | "preview" | "edit">("details");
  const [publishOpen, setPublishOpen] = useState(false);
  const [approvalChecked, setApprovalChecked] = useState(false);
  const [previewReviewed, setPreviewReviewed] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const coverImg = entry.images.find((i) => i.isCover) ?? null;
  const galleryImages = entry.images
    .filter((i) => !i.isCover)
    .map((i) => ({
      publicId: i.publicId,
      secureUrl: i.secureUrl,
      altText: i.altText,
      caption: i.caption,
    }));

  const isLinkedArchived = Boolean(entry.linkedProject?.isArchived);
  const canEdit = entry.status === "DRAFT" && !isLinkedArchived;

  function handleToggleFeatured() {
    setBanner(null);
    startTransition(async () => {
      const res = await toggleFeaturedPortfolioAction({
        portfolioPublicId: entry.publicId,
        isFeatured: !entry.isFeatured,
      });
      if (!res.ok) {
        setBanner({ type: "error", text: res.error ?? "Update failed." });
        return;
      }
      setBanner({ type: "ok", text: res.message ?? "Updated." });
      router.refresh();
    });
  }

  function handlePublish() {
    setDialogError(null);
    startTransition(async () => {
      const res = await publishPortfolioProjectAction({
        portfolioPublicId: entry.publicId,
        approvalConfirmed: approvalChecked,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not publish entry.");
        return;
      }
      setPublishOpen(false);
      setApprovalChecked(false);
      setPreviewReviewed(false);
      setBanner({ type: "ok", text: res.message ?? "Published." });
      router.refresh();
    });
  }

  function handleUnpublish() {
    setDialogError(null);
    startTransition(async () => {
      const res = await unpublishPortfolioProjectAction({
        portfolioPublicId: entry.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not unpublish.");
        return;
      }
      setUnpublishOpen(false);
      setBanner({ type: "ok", text: res.message ?? "Unpublished." });
      router.refresh();
    });
  }

  function handleArchive() {
    setDialogError(null);
    startTransition(async () => {
      const res = await archivePortfolioProjectAction({
        portfolioPublicId: entry.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not archive.");
        return;
      }
      setArchiveOpen(false);
      setTab("details");
      setBanner({ type: "ok", text: res.message ?? "Archived." });
      router.refresh();
    });
  }

  function handleRestore() {
    setDialogError(null);
    startTransition(async () => {
      const res = await restorePortfolioProjectAction({
        portfolioPublicId: entry.publicId,
      });
      if (!res.ok) {
        setDialogError(res.error ?? "Could not restore.");
        return;
      }
      setRestoreOpen(false);
      setBanner({ type: "ok", text: res.message ?? "Restored to Draft." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={entry.title}
        description={`Public slug: /work/${entry.slug}`}
        breadcrumbs={
          showBreadcrumbs
            ? [
                { label: "Dashboard", href: "/" },
                { label: "Portfolio", href: "/portfolio" },
                { label: entry.slug },
              ]
            : undefined
        }
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <PortfolioStatusBadge status={entry.status} />
            {entry.isFeatured && <PortfolioFeaturedBadge />}
            {entry.linkedProject && (
              <Link href={`/projects/${entry.linkedProject.publicId}`}>
                <Badge tone="neutral">
                  <FolderKanban className="h-3 w-3" />
                  {entry.linkedProject.projectCode}
                </Badge>
              </Link>
            )}
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {entry.status !== "ARCHIVED" && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleToggleFeatured}
                disabled={isMutating}
              >
                <Star
                  className={`h-4 w-4 ${entry.isFeatured ? "fill-current text-brand-accent" : ""}`}
                />
                {entry.isFeatured ? "Featured" : "Feature"}
              </Button>
            )}

            {entry.status === "DRAFT" && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setDialogError(null);
                  setApprovalChecked(false);
                  setPublishOpen(true);
                }}
              >
                <Globe className="h-4 w-4" />
                Publish
              </Button>
            )}

            {entry.status === "PUBLISHED" && (
              <>
                <Link href={`/portfolio/share?selected=${entry.publicId}`}>
                  <Button type="button" variant="secondary" size="sm">
                    <MessageCircle className="h-4 w-4" />
                    Share on WhatsApp
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setDialogError(null);
                    setUnpublishOpen(true);
                  }}
                >
                  <EyeOff className="h-4 w-4" />
                  Unpublish to Edit
                </Button>
              </>
            )}

            {entry.status !== "ARCHIVED" ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  setDialogError(null);
                  setArchiveOpen(true);
                }}
              >
                <Archive className="h-4 w-4" />
                Archive
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDialogError(null);
                  setRestoreOpen(true);
                }}
              >
                <ArchiveRestore className="h-4 w-4" />
                Restore to Draft
              </Button>
            )}
          </div>
        }
      />

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            banner.type === "ok"
              ? "border-status-positive/40 bg-status-positive-bg text-status-positive"
              : "border-status-danger/40 bg-status-danger-bg text-status-danger"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {entry.status === "PUBLISHED" && (
        <div className="flex items-start gap-3 rounded-xl border border-status-positive/40 bg-status-positive-bg px-4 py-3 text-xs text-status-positive">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              Published entries are locked against direct edits
            </p>
            <p className="mt-0.5 opacity-90">
              To make changes, click <strong>Unpublish to Edit</strong>, review
              the public preview, and confirm client approval again before
              republishing.
            </p>
          </div>
        </div>
      )}

      {isLinkedArchived && (
        <div className="flex items-start gap-3 rounded-xl border border-status-warning/40 bg-status-warning-bg px-4 py-3 text-xs text-status-warning">
          <Archive className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            The linked project ({entry.linkedProject?.projectCode}) is
            archived, so content edits are disabled.
          </span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border-subtle pb-3">
        <button
          type="button"
          onClick={() => setTab("details")}
          className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
            tab === "details"
              ? "bg-brand-muted text-brand-accent"
              : "text-text-secondary hover:bg-bg-elevated"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Snapshot &amp; Readiness
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("preview");
            setPreviewReviewed(true);
          }}
          className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
            tab === "preview"
              ? "bg-brand-muted text-brand-accent"
              : "text-text-secondary hover:bg-bg-elevated"
          }`}
        >
          <Eye className="h-4 w-4" />
          Public Preview
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => setTab("edit")}
            className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              tab === "edit"
                ? "bg-brand-muted text-brand-accent"
                : "text-text-secondary hover:bg-bg-elevated"
            }`}
          >
            <Edit3 className="h-4 w-4" />
            Edit Draft
          </button>
        )}
      </div>

      {tab === "preview" && (
        <div className="space-y-4">
          <p className="text-xs text-text-muted">
            Authenticated preview of the exact allow-listed public snapshot.
            Public routes (`/work` and `/work/{entry.slug}`) will be enabled in
            Stage 4.
          </p>
          <PortfolioPublicPreview
            entry={{
              title: entry.title,
              tagline: entry.tagline,
              summary: entry.summary,
              industry: entry.industry,
              publicClientLabel: entry.publicClientLabel,
              services: entry.services,
              technologies: entry.technologies,
              projectUrl: entry.projectUrl,
              completedOn: entry.completedOn,
              isFeatured: entry.isFeatured,
              coverImageUrl: coverImg?.secureUrl ?? null,
              coverImageAlt: coverImg?.altText ?? null,
              galleryImages,
            }}
          />
        </div>
      )}

      {tab === "edit" && canEdit && (
        <PortfolioForm
          mode="edit"
          initialEntry={entry}
          industrySuggestions={industries}
          onCancel={() => setTab("details")}
        />
      )}

      {tab === "details" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <PortfolioImageManager
              portfolioPublicId={entry.publicId}
              images={entry.images}
              canMutate={canEdit}
            />
            <PortfolioPublicPreview
              entry={{
                title: entry.title,
                tagline: entry.tagline,
                summary: entry.summary,
                industry: entry.industry,
                publicClientLabel: entry.publicClientLabel,
                services: entry.services,
                technologies: entry.technologies,
                projectUrl: entry.projectUrl,
                completedOn: entry.completedOn,
                isFeatured: entry.isFeatured,
                coverImageUrl: coverImg?.secureUrl ?? null,
                coverImageAlt: coverImg?.altText ?? null,
                galleryImages,
              }}
            />
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Publish Readiness</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {entry.status === "PUBLISHED" ? (
                  <div className="flex items-start gap-2 text-status-positive">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Approved &amp; Published</p>
                      {entry.approvalConfirmedAt && (
                        <p className="mt-0.5 text-text-muted">
                          Confirmed{" "}
                          {formatIstDateTime(entry.approvalConfirmedAt)}
                          {entry.approvalConfirmedBy
                            ? ` by @${entry.approvalConfirmedBy.username}`
                            : ""}
                        </p>
                      )}
                    </div>
                  </div>
                ) : entry.publishBlockers.length === 0 ? (
                  <div className="flex items-start gap-2 text-status-positive">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      Ready to publish once you review the preview and confirm
                      client approval.
                    </span>
                  </div>
                ) : (
                  <ul className="space-y-2 text-text-secondary">
                    {entry.publishBlockers.map((b) => (
                      <li key={b} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-status-warning" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Metadata</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-text-muted">
                <p>
                  Created: {formatIstDateTime(entry.createdAt)}
                  {entry.createdBy ? ` by @${entry.createdBy.username}` : ""}
                </p>
                <p>
                  Updated: {formatIstDateTime(entry.updatedAt)}
                  {entry.updatedBy ? ` by @${entry.updatedBy.username}` : ""}
                </p>
                {entry.publishedAt && (
                  <p>First published: {formatIstDateTime(entry.publishedAt)}</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Publish modal */}
      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="Publish Portfolio Entry"
        description="Confirm public preview and client approval before publishing."
        size="md"
      >
        <div className="space-y-4 text-sm">
          {entry.publishBlockers.length > 0 && (
            <div className="rounded-xl border border-status-warning/40 bg-status-warning-bg p-3.5 text-xs text-status-warning">
              <p className="font-semibold">Cannot publish yet:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {entry.publishBlockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}

          {dialogError && (
            <div
              role="alert"
              className="rounded-xl border border-status-danger/40 bg-status-danger-bg p-3 text-xs text-status-danger"
            >
              {dialogError}
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border-subtle bg-bg-canvas/50 p-3 text-xs">
            <input
              type="checkbox"
              checked={previewReviewed}
              onChange={(e) => setPreviewReviewed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-primary"
            />
            <span className="text-text-secondary">
              I have reviewed the <strong>Public Preview</strong> and verified
              it contains no private contacts, pricing, internal notes, or
              credentials.
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border-subtle bg-bg-canvas/50 p-3 text-xs">
            <input
              type="checkbox"
              checked={approvalChecked}
              onChange={(e) => setApprovalChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-primary"
            />
            <span className="text-text-secondary">
              <strong>Client Approval Confirmation:</strong> The client has
              approved this project&apos;s public showcase details.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPublishOpen(false)}
              disabled={isMutating}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handlePublish}
              loading={isMutating}
              disabled={
                !previewReviewed ||
                !approvalChecked ||
                entry.publishBlockers.length > 0
              }
            >
              Confirm &amp; Publish
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={unpublishOpen}
        onClose={() => setUnpublishOpen(false)}
        onConfirm={handleUnpublish}
        title="Unpublish to Edit"
        confirmLabel="Unpublish to Draft"
        confirmVariant="primary"
        loading={isMutating}
        error={dialogError}
        description="Unpublishing moves this entry back to Draft and clears its approval confirmation. You will need to preview and re-confirm client approval before republishing."
      />

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={handleArchive}
        title="Archive Portfolio Entry"
        confirmLabel="Archive"
        confirmVariant="danger"
        loading={isMutating}
        error={dialogError}
        description={`Archive "${entry.title}"? It will be hidden from public pages and share links until restored.`}
      />

      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onConfirm={handleRestore}
        title="Restore to Draft"
        confirmLabel="Restore to Draft"
        confirmVariant="primary"
        loading={isMutating}
        error={dialogError}
        description={`Restore "${entry.title}" to Draft? You can then edit, preview, and republish it.`}
      />
    </div>
  );
}
