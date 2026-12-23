"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  ImageIcon,
  Lock,
  Paperclip,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type { AttachmentTransactionType } from "@/lib/constants/enums";
import { formatIstDateTime } from "@/lib/dates";
import {
  uploadReceiptToTransaction,
  validateReceiptFileClient,
} from "@/lib/client/receipt-upload";
import {
  ATTACHMENT_TRANSACTION_LABELS,
  formatFileSize,
} from "@/lib/validators/attachments";
import type {
  AttachmentListItem,
  TransactionAttachmentsResponse,
} from "@/server/queries/attachments";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

export interface ReceiptModalTarget {
  transactionType: AttachmentTransactionType;
  transactionPublicId: string;
  referenceCode: string;
  subtitle?: string | null;
}

export function ReceiptTriggerButton({
  count,
  onClick,
  compact = false,
}: {
  count: number;
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={count > 0 ? "secondary" : "ghost"}
      onClick={onClick}
      title={count > 0 ? `View ${count} receipt(s)` : "Attach or view receipts"}
    >
      <Paperclip className="h-3.5 w-3.5" />
      {compact ? (
        count > 0 ? (
          <span className="font-mono">{count}</span>
        ) : (
          <span>Receipt</span>
        )
      ) : (
        <span>{count > 0 ? `Receipts (${count})` : "Receipts"}</span>
      )}
    </Button>
  );
}

export function ReceiptAttachmentsModal({
  target,
  onClose,
  onChanged,
}: {
  target: ReceiptModalTarget | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={
        target
          ? `Receipts · ${target.referenceCode}`
          : "Receipt Attachments"
      }
      description={
        target
          ? `${ATTACHMENT_TRANSACTION_LABELS[target.transactionType]}${target.subtitle ? ` — ${target.subtitle}` : ""}`
          : undefined
      }
      size="xl"
    >
      {target && (
        <ReceiptAttachmentsBody
          key={`${target.transactionType}-${target.transactionPublicId}`}
          target={target}
          onChanged={onChanged}
        />
      )}
    </Modal>
  );
}

function ReceiptAttachmentsBody({
  target,
  onChanged,
}: {
  target: ReceiptModalTarget;
  onChanged?: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [data, setData] = useState<TransactionAttachmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    filename: string;
    percent: number;
    current: number;
    total: number;
  } | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<
    Array<{ file: File; error: string }>
  >([]);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewLoadErrorId, setPreviewLoadErrorId] = useState<string | null>(
    null,
  );

  const [deleteTarget, setDeleteTarget] = useState<AttachmentListItem | null>(
    null,
  );
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchAttachmentsPayload = useCallback(async () => {
    const qs = new URLSearchParams({
      transactionType: target.transactionType,
      transactionPublicId: target.transactionPublicId,
    });
    const res = await fetch(`/api/attachments?${qs.toString()}`, {
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      data?: TransactionAttachmentsResponse;
    } | null;

    if (!res.ok || !json?.ok || !json.data) {
      throw new Error(json?.error ?? "Unable to load receipt attachments.");
    }
    return json.data;
  }, [target.transactionPublicId, target.transactionType]);

  const loadAttachments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await fetchAttachmentsPayload();
      setData(payload);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Network error while loading receipt attachments.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchAttachmentsPayload]);

  useEffect(() => {
    let active = true;
    fetchAttachmentsPayload()
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Network error while loading receipt attachments.",
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAttachmentsPayload]);

  async function processFiles(incomingList: FileList | File[]) {
    const incoming = Array.from(incomingList);
    if (incoming.length === 0 || uploading) return;

    setValidationErrors([]);
    setUploadSuccess(null);

    const validFiles: File[] = [];
    const errors: string[] = [];
    for (const file of incoming) {
      const check = validateReceiptFileClient(file);
      if (check.ok) {
        validFiles.push(file);
      } else {
        errors.push(check.error);
      }
    }

    if (errors.length > 0) {
      setValidationErrors(errors);
    }
    if (validFiles.length === 0) return;

    setUploading(true);
    let uploadedCount = 0;
    const newlyFailed: Array<{ file: File; error: string }> = [];

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i]!;
      setUploadProgress({
        filename: file.name,
        percent: 2,
        current: i + 1,
        total: validFiles.length,
      });

      try {
        await uploadReceiptToTransaction({
          file,
          transactionType: target.transactionType,
          transactionPublicId: target.transactionPublicId,
          onProgress: (percent) => {
            setUploadProgress({
              filename: file.name,
              percent,
              current: i + 1,
              total: validFiles.length,
            });
          },
        });
        uploadedCount += 1;
      } catch (err) {
        newlyFailed.push({
          file,
          error:
            err instanceof Error
              ? err.message
              : "Upload failed. Please retry.",
        });
      }
    }

    setUploading(false);
    setUploadProgress(null);
    setFailedFiles(newlyFailed);

    if (uploadedCount > 0) {
      setUploadSuccess(
        newlyFailed.length > 0
          ? `${uploadedCount} receipt(s) uploaded; ${newlyFailed.length} failed and can be retried below.`
          : `${uploadedCount} receipt(s) uploaded and archived securely.`,
      );
      await loadAttachments();
      onChanged?.();
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (data?.isReadOnly || uploading) return;
    if (e.dataTransfer.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const reason =
      deleteTarget.status === "DELETE_FAILED"
        ? deleteReason.trim() || "Retry Cloudinary storage cleanup"
        : deleteReason.trim();

    if (reason.length < 3) {
      setDeleteError("Please enter a brief reason (at least 3 characters).");
      return;
    }

    setDeleteSubmitting(true);
    setDeleteError(null);

    try {
      const res = await fetch(`/api/attachments/${deleteTarget.publicId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactionType: target.transactionType,
          transactionPublicId: target.transactionPublicId,
          deleteReason: reason,
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        setDeleteError(
          json?.error ?? "Unable to remove receipt attachment.",
        );
        await loadAttachments();
        return;
      }

      if (previewId === deleteTarget.publicId) {
        setPreviewId(null);
      }
      setDeleteTarget(null);
      setDeleteReason("");
      setUploadSuccess("Receipt attachment removed and audited.");
      await loadAttachments();
      onChanged?.();
    } catch {
      setDeleteError("Network error while removing receipt attachment.");
    } finally {
      setDeleteSubmitting(false);
    }
  }

  const isReadOnly = data?.isReadOnly ?? false;
  const isVoided = data?.isVoided ?? false;

  return (
    <div className="space-y-4">
      {/* Read-only / Voided contextual banners */}
      {isReadOnly && (
        <div className="flex items-start gap-2.5 rounded-lg border border-status-warning/40 bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>Archived Project (Read-Only):</strong> Historical receipts
            remain preserved and viewable, but uploading or removing attachments
            is disabled while the project is archived.
          </p>
        </div>
      )}

      {isVoided && !isReadOnly && (
        <div className="flex items-start gap-2.5 rounded-lg border border-status-info/35 bg-status-info-bg px-3.5 py-2.5 text-xs text-status-info">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This transaction has been voided. Historical receipts are preserved
            automatically for audit traceability.
          </p>
        </div>
      )}

      {/* Upload Dropzone */}
      {!isReadOnly && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border border-dashed p-4 text-center transition-colors ${
            isDragging
              ? "border-brand-primary bg-brand-muted/30"
              : "border-border-subtle bg-bg-canvas/60 hover:border-border-strong"
          } ${uploading ? "opacity-75" : ""}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            disabled={uploading}
            onChange={(e) => {
              if (e.target.files) {
                void processFiles(e.target.files);
                e.target.value = "";
              }
            }}
            className="hidden"
          />

          <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:justify-between sm:text-left">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bg-elevated text-brand-accent">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-text-primary">
                  Upload Receipt or Invoice
                </p>
                <p className="text-[11px] text-text-muted">
                  PDF, JPG, JPEG, PNG, or WEBP · Up to 10 MB per file ·
                  Drag &amp; drop on desktop
                </p>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              loading={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Receipt
            </Button>
          </div>

          {uploadProgress && (
            <div className="mt-3 space-y-1.5 text-left">
              <div className="flex items-center justify-between text-[11px] text-text-secondary">
                <span className="truncate">
                  Uploading ({uploadProgress.current}/{uploadProgress.total}):{" "}
                  <strong className="text-text-primary">
                    {uploadProgress.filename}
                  </strong>
                </span>
                <span className="font-mono tabular-nums">
                  {uploadProgress.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated">
                <div
                  className="h-full rounded-full bg-brand-primary transition-all duration-150"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Feedback & Error States */}
      {uploadSuccess && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-status-positive/35 bg-status-positive-bg px-3.5 py-2.5 text-xs text-status-positive"
        >
          <span>{uploadSuccess}</span>
          <button
            type="button"
            onClick={() => setUploadSuccess(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
        >
          {validationErrors.map((msg, idx) => (
            <p key={idx}>{msg}</p>
          ))}
        </div>
      )}

      {failedFiles.length > 0 && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-3 text-xs text-status-danger"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {failedFiles.length} upload(s) failed
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={uploading}
              onClick={() => {
                const retryList = failedFiles.map((f) => f.file);
                setFailedFiles([]);
                void processFiles(retryList);
              }}
            >
              <RefreshCw className="h-3 w-3" />
              Retry Failed
            </Button>
          </div>
          <ul className="space-y-1 text-[11px] opacity-90">
            {failedFiles.map((item, idx) => (
              <li key={idx}>
                <strong>{item.file.name}:</strong> {item.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Delete Confirmation Box */}
      {deleteTarget && (
        <div className="space-y-3 rounded-xl border border-status-danger/45 bg-status-danger-bg/80 p-4 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-danger" />
            <div className="min-w-0">
              <p className="font-semibold text-status-danger">
                {deleteTarget.status === "DELETE_FAILED"
                  ? "Retry Receipt Storage Cleanup"
                  : "Confirm Receipt Removal"}
              </p>
              <p className="mt-0.5 text-text-secondary">
                {deleteTarget.status === "DELETE_FAILED"
                  ? `Retry deleting "${deleteTarget.originalFilename}" from Cloudinary storage and finalize its audit record.`
                  : `Permanently delete "${deleteTarget.originalFilename}" from Cloudinary storage? The removal event will be recorded in the audit trail.`}
              </p>
            </div>
          </div>

          {deleteError && (
            <p className="rounded border border-status-danger/40 bg-bg-canvas/70 px-3 py-2 text-status-danger">
              {deleteError}
            </p>
          )}

          <FormField
            label="Reason for removal"
            htmlFor="delete-receipt-reason"
            required
          >
            <Input
              id="delete-receipt-reason"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="e.g. Uploaded wrong invoice file"
              maxLength={500}
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={deleteSubmitting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteReason("");
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              loading={deleteSubmitting}
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleteTarget.status === "DELETE_FAILED"
                ? "Retry Cleanup"
                : "Remove Receipt"}
            </Button>
          </div>
        </div>
      )}

      {/* Attachments List */}
      {loading ? (
        <div className="space-y-2 py-6 text-center text-xs text-text-muted">
          Loading receipt attachments...
        </div>
      ) : loadError ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-status-danger/35 bg-status-danger-bg px-4 py-6 text-center text-xs text-status-danger">
          <p>{loadError}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void loadAttachments()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      ) : !data ||
        (data.attachments.length === 0 && !data.legacyReceipt) ? (
        <EmptyState
          icon={<Paperclip className="h-5 w-5" />}
          title="No receipts attached yet"
          description={
            isReadOnly
              ? "No receipts were uploaded before this project was archived."
              : "Upload PDF invoices, UPI screenshots, or payment receipts to keep complete audit evidence on this transaction."
          }
        />
      ) : (
        <div className="space-y-3">
          {data.attachments.map((item) => {
            const isPreviewing = previewId === item.publicId;
            const isPdf = item.resourceType === "raw" || item.fileFormat === "pdf";
            const isDeleteFailed = item.status === "DELETE_FAILED";

            return (
              <div
                key={item.publicId}
                className={`overflow-hidden rounded-xl border transition-colors ${
                  isDeleteFailed
                    ? "border-status-warning/45 bg-status-warning-bg/30"
                    : "border-border-subtle bg-bg-canvas/60"
                }`}
              >
                <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-elevated text-brand-accent">
                      {isPdf ? (
                        <FileText className="h-4 w-4 text-status-warning" />
                      ) : (
                        <ImageIcon className="h-4 w-4 text-brand-accent" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-text-primary">
                          {item.originalFilename}
                        </p>
                        <Badge tone={isPdf ? "warning" : "brand"}>
                          {item.fileFormat.toUpperCase()}
                        </Badge>
                        {isDeleteFailed && (
                          <Badge tone="danger">Cleanup Pending</Badge>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-text-muted">
                        {formatFileSize(item.fileSizeBytes)} · by @
                        {item.uploadedByUsername} ·{" "}
                        {formatIstDateTime(item.uploadedAt)}
                      </p>
                      {isDeleteFailed && item.deleteError && (
                        <p className="text-[11px] text-status-warning">
                          Storage cleanup error (attempt {item.deleteAttempts}):{" "}
                          {item.deleteError}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isDeleteFailed ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setPreviewLoadErrorId(null);
                            setPreviewId(isPreviewing ? null : item.publicId);
                          }}
                        >
                          {isPreviewing ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              Preview
                            </>
                          )}
                        </Button>
                        <a
                          href={item.previewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary transition-colors"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open
                        </a>
                        <a
                          href={item.downloadUrl}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 text-xs font-medium text-text-secondary hover:border-border-strong hover:text-text-primary transition-colors"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </a>
                        {!isReadOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              setDeleteTarget(item);
                              setDeleteReason("");
                              setDeleteError(null);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </Button>
                        )}
                      </>
                    ) : (
                      !isReadOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setDeleteTarget(item);
                            setDeleteReason("Retry Cloudinary storage cleanup");
                            setDeleteError(null);
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Retry Cleanup
                        </Button>
                      )
                    )}
                  </div>
                </div>

                {/* Inline Preview Area */}
                {isPreviewing && !isDeleteFailed && (
                  <div className="border-t border-border-subtle bg-bg-canvas p-3">
                    {isPdf ? (
                      <div className="space-y-2">
                        <iframe
                          src={item.previewUrl}
                          title={`PDF Preview: ${item.originalFilename}`}
                          className="h-[420px] w-full rounded-lg border border-border-subtle bg-white"
                        />
                        <p className="text-[11px] text-text-muted">
                          If your mobile browser does not display embedded PDFs,
                          use{" "}
                          <a
                            href={item.previewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand-accent underline"
                          >
                            Open in new tab
                          </a>{" "}
                          or{" "}
                          <a
                            href={item.downloadUrl}
                            className="text-brand-accent underline"
                          >
                            Download PDF
                          </a>
                          .
                        </p>
                      </div>
                    ) : previewLoadErrorId === item.publicId ? (
                      <div className="flex flex-col items-center gap-2 rounded-lg border border-status-warning/35 bg-status-warning-bg px-4 py-6 text-center text-xs text-status-warning">
                        <p>
                          Unable to render inline image preview. You can still
                          try opening or downloading the file directly.
                        </p>
                        <a
                          href={item.downloadUrl}
                          className="underline font-medium"
                        >
                          Download {item.originalFilename}
                        </a>
                      </div>
                    ) : (
                      <div className="flex justify-center rounded-lg border border-border-subtle bg-black/40 p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.previewUrl}
                          alt={item.originalFilename}
                          onError={() => setPreviewLoadErrorId(item.publicId)}
                          className="max-h-[460px] w-auto max-w-full rounded object-contain"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {data.legacyReceipt && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-canvas/50 px-3.5 py-2.5 text-xs">
              <div>
                <p className="font-medium text-text-secondary">
                  {data.legacyReceipt.label}
                </p>
                <p className="text-[11px] text-text-muted">
                  Preserved historical Phase 4/5 receipt metadata
                </p>
              </div>
              <a
                href={data.legacyReceipt.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-xs text-brand-accent hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                Open
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
