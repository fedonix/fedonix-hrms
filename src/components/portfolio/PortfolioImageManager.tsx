"use client";

import { useRef, useState, useTransition, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { PORTFOLIO_MAX_IMAGES_PER_ENTRY } from "@/lib/constants/enums";
import {
  uploadPortfolioImageDirect,
  validatePortfolioImageClient,
} from "@/lib/client/portfolio-image-upload";
import { formatFileSize } from "@/lib/validators/attachments";
import {
  reorderPortfolioImagesAction,
  setCoverPortfolioImageAction,
  updatePortfolioImageAction,
} from "@/server/actions/portfolio";
import type { PortfolioImageDto } from "@/server/queries/portfolio";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

export function PortfolioImageManager({
  portfolioPublicId,
  images,
  canMutate,
}: {
  portfolioPublicId: string;
  images: PortfolioImageDto[];
  canMutate: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [isMutating, startTransition] = useTransition();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [caption, setCaption] = useState("");
  const [setAsCover, setSetAsCover] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [previewImg, setPreviewImg] = useState<PortfolioImageDto | null>(null);
  const [editTarget, setEditTarget] = useState<PortfolioImageDto | null>(null);
  const [editAlt, setEditAlt] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PortfolioImageDto | null>(
    null,
  );
  const [dialogError, setDialogError] = useState<string | null>(null);

  const activeImages = images.filter((i) => i.status === "ACTIVE");
  const failedImages = images.filter((i) => i.status === "DELETE_FAILED");
  const atLimit = images.length >= PORTFOLIO_MAX_IMAGES_PER_ENTRY;

  function pickFile(file: File | undefined) {
    setError(null);
    setNotice(null);
    if (!file) return;
    const res = validatePortfolioImageClient(file);
    if (!res.ok) {
      setError(res.error);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (!altText.trim()) {
      const base = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      setAltText(base.slice(0, 120));
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    if (!canMutate || uploading || atLimit) return;
    pickFile(e.dataTransfer.files?.[0]);
  }

  async function handleUpload() {
    if (!selectedFile) return;
    if (altText.trim().length < 2) {
      setError("Alt text is required (at least 2 characters).");
      return;
    }
    setError(null);
    setNotice(null);
    setUploading(true);
    setProgress(5);

    try {
      await uploadPortfolioImageDirect({
        portfolioPublicId,
        file: selectedFile,
        altText,
        caption,
        setAsCover,
        onProgress: setProgress,
      });
      setSelectedFile(null);
      setAltText("");
      setCaption("");
      setSetAsCover(false);
      if (fileRef.current) fileRef.current.value = "";
      setNotice("Image uploaded and saved.");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload image.",
      );
    } finally {
      setUploading(false);
      setProgress(0);
    }
  }

  function handleSetCover(img: PortfolioImageDto) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await setCoverPortfolioImageAction(
        { portfolioPublicId, imagePublicId: img.publicId },
        portfolioPublicId,
      );
      if (!res.ok) {
        setError(res.error ?? "Could not set cover image.");
        return;
      }
      setNotice("Cover image updated.");
      router.refresh();
    });
  }

  function handleMove(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= activeImages.length) return;
    const reordered = [...activeImages];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(target, 0, moved!);

    setError(null);
    startTransition(async () => {
      const res = await reorderPortfolioImagesAction(
        {
          portfolioPublicId,
          orderedImagePublicIds: reordered.map((x) => x.publicId),
        },
        portfolioPublicId,
      );
      if (!res.ok) {
        setError(res.error ?? "Could not reorder images.");
        return;
      }
      router.refresh();
    });
  }

  function handleSaveEdit() {
    if (!editTarget) return;
    setDialogError(null);
    startTransition(async () => {
      const res = await updatePortfolioImageAction(
        {
          portfolioPublicId,
          imagePublicId: editTarget.publicId,
          altText: editAlt,
          caption: editCaption,
        },
        portfolioPublicId,
      );
      if (!res.ok) {
        setDialogError(res.error ?? "Could not update image details.");
        return;
      }
      setEditTarget(null);
      setNotice("Image details updated.");
      router.refresh();
    });
  }

  async function executeDelete(img: PortfolioImageDto) {
    setDialogError(null);
    setError(null);
    const res = await fetch(`/api/portfolio/images/${img.publicId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ portfolioPublicId }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
    } | null;
    if (!res.ok || !json?.ok) {
      const msg = json?.error ?? "Could not delete image.";
      setDialogError(msg);
      setError(msg);
      router.refresh();
      return;
    }
    setDeleteTarget(null);
    setNotice("Image deleted from Cloudinary and gallery.");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-brand-accent" />
            Cover &amp; Gallery Images ({activeImages.length}/
            {PORTFOLIO_MAX_IMAGES_PER_ENTRY})
          </CardTitle>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-status-danger/40 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-xl border border-status-positive/40 bg-status-positive-bg px-3.5 py-2.5 text-xs text-status-positive"
          >
            {notice}
          </div>
        )}

        {canMutate ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`space-y-3 rounded-xl border border-dashed p-4 transition-colors ${
              dragOver
                ? "border-brand-primary bg-brand-muted/30"
                : "border-border-strong bg-bg-canvas/40"
            }`}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-text-secondary">
                <p className="font-medium text-text-primary">
                  Upload portfolio image
                </p>
                <p className="text-text-muted">
                  JPG, JPEG, PNG, or WebP up to 5 MB.
                </p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => pickFile(e.target.files?.[0])}
                disabled={uploading || atLimit}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading || atLimit}
              >
                <Upload className="h-3.5 w-3.5" />
                Choose Image
              </Button>
            </div>

            {selectedFile && (
              <div className="space-y-3 border-t border-border-subtle pt-3">
                <p className="text-xs text-text-secondary">
                  Selected:{" "}
                  <span className="font-medium text-text-primary">
                    {selectedFile.name}
                  </span>{" "}
                  ({formatFileSize(selectedFile.size)})
                </p>
                <FormField
                  label="Alt Text"
                  htmlFor="pimg-alt"
                  required
                  hint="Required for accessibility and publishing."
                >
                  <Input
                    id="pimg-alt"
                    value={altText}
                    onChange={(e) => setAltText(e.target.value)}
                    maxLength={200}
                    placeholder="Describe the screenshot for screen readers"
                  />
                </FormField>
                <FormField label="Caption (optional)" htmlFor="pimg-caption">
                  <Input
                    id="pimg-caption"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    maxLength={200}
                    placeholder="Optional caption below gallery image"
                  />
                </FormField>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={setAsCover}
                    onChange={(e) => setSetAsCover(e.target.checked)}
                    className="h-4 w-4 accent-brand-primary"
                  />
                  Set as cover image
                </label>

                {uploading && (
                  <div className="space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-bg-elevated">
                      <div
                        className="h-full bg-brand-primary transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-text-muted">
                      Uploading... {progress}%
                    </p>
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleUpload}
                    loading={uploading}
                  >
                    Upload &amp; Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedFile(null)}
                    disabled={uploading}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-text-muted">
            Image changes are locked while this entry is Published or Archived.
            Unpublish to Draft to upload, reorder, or delete images.
          </p>
        )}

        {failedImages.length > 0 && (
          <div className="space-y-2 rounded-xl border border-status-warning/40 bg-status-warning-bg p-3 text-xs text-status-warning">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              {failedImages.length} image(s) failed Cloudinary cleanup
            </p>
            {failedImages.map((img) => (
              <div
                key={img.publicId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg-canvas/50 px-3 py-2"
              >
                <span className="truncate text-[11px]">
                  {img.altText ?? img.publicId} —{" "}
                  {img.deleteError ?? "Retry required"}
                </span>
                {canMutate && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => executeDelete(img)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Cleanup
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {activeImages.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {activeImages.map((img, idx) => (
              <div
                key={img.publicId}
                className="overflow-hidden rounded-xl border border-border-subtle bg-bg-canvas/50"
              >
                <div className="relative aspect-[16/10] bg-bg-elevated">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.secureUrl}
                    alt={img.altText ?? "Portfolio image"}
                    className="h-full w-full object-cover"
                  />
                  {img.isCover && (
                    <div className="absolute left-2 top-2">
                      <Badge tone="brand">
                        <Star className="h-3 w-3 fill-current" />
                        Cover
                      </Badge>
                    </div>
                  )}
                </div>

                <div className="space-y-2 p-3 text-xs">
                  <p className="line-clamp-1 font-medium text-text-primary">
                    {img.altText || "Missing alt text"}
                  </p>
                  <p className="text-[11px] text-text-muted">
                    {img.fileFormat.toUpperCase()} ·{" "}
                    {formatFileSize(img.fileSizeBytes)}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-1 pt-1">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setPreviewImg(img)}
                        title="Preview"
                        aria-label={`Preview ${img.altText ?? "image"}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      {canMutate && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setDialogError(null);
                              setEditTarget(img);
                              setEditAlt(img.altText ?? "");
                              setEditCaption(img.caption ?? "");
                            }}
                            title="Edit alt text & caption"
                            aria-label={`Edit details for ${img.altText ?? "image"}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleMove(idx, -1)}
                            disabled={isMutating || idx === 0}
                            title="Move earlier"
                            aria-label="Move image earlier"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleMove(idx, 1)}
                            disabled={
                              isMutating || idx === activeImages.length - 1
                            }
                            title="Move later"
                            aria-label="Move image later"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setDialogError(null);
                              setDeleteTarget(img);
                            }}
                            title="Delete image"
                            aria-label={`Delete ${img.altText ?? "image"}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        </>
                      )}
                    </div>

                    {canMutate && !img.isCover && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => handleSetCover(img)}
                        disabled={isMutating}
                      >
                        Set Cover
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Modal
        open={Boolean(previewImg)}
        onClose={() => setPreviewImg(null)}
        title="Image Preview"
        size="lg"
      >
        {previewImg && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewImg.secureUrl}
              alt={previewImg.altText ?? "Preview"}
              className="max-h-[70vh] w-full rounded-lg object-contain bg-bg-canvas"
            />
            <p className="text-xs text-text-secondary">
              <strong>Alt:</strong> {previewImg.altText}
            </p>
            {previewImg.caption && (
              <p className="text-xs text-text-muted">{previewImg.caption}</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Image Details"
        size="sm"
      >
        <div className="space-y-4">
          {dialogError && (
            <p className="text-xs text-status-danger" role="alert">
              {dialogError}
            </p>
          )}
          <FormField label="Alt Text" htmlFor="edit-img-alt" required>
            <Input
              id="edit-img-alt"
              value={editAlt}
              onChange={(e) => setEditAlt(e.target.value)}
              maxLength={200}
            />
          </FormField>
          <FormField label="Caption" htmlFor="edit-img-cap">
            <Input
              id="edit-img-cap"
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              maxLength={200}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveEdit}
              loading={isMutating}
            >
              Save
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void executeDelete(deleteTarget);
        }}
        title="Delete Portfolio Image"
        confirmLabel="Delete Image"
        confirmVariant="danger"
        error={dialogError}
        description="Delete this image from Cloudinary and this portfolio entry? If it is the cover image, you will need to select another cover before publishing."
      />
    </Card>
  );
}
