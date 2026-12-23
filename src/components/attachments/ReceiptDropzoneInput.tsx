"use client";

import { useRef, useState, type DragEvent } from "react";
import { FileText, ImageIcon, Paperclip, Upload, X } from "lucide-react";
import { validateReceiptFileClient } from "@/lib/client/receipt-upload";
import { formatFileSize } from "@/lib/validators/attachments";

export function ReceiptDropzoneInput({
  files,
  onChange,
  disabled = false,
  label = "Attach Receipts (Optional)",
}: {
  files: File[];
  onChange: (next: File[]) => void;
  disabled?: boolean;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  function addCandidateFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    if (incoming.length === 0) return;

    const accepted: File[] = [...files];
    const errors: string[] = [];

    for (const file of incoming) {
      const check = validateReceiptFileClient(file);
      if (!check.ok) {
        errors.push(check.error);
        continue;
      }
      const duplicate = accepted.some(
        (f) =>
          f.name === file.name &&
          f.size === file.size &&
          f.lastModified === file.lastModified,
      );
      if (!duplicate) {
        accepted.push(file);
      }
    }

    setValidationErrors(errors);
    onChange(accepted);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files?.length) {
      addCandidateFiles(e.dataTransfer.files);
    }
  }

  function removeFile(index: number) {
    const next = files.filter((_, i) => i !== index);
    onChange(next);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-secondary">{label}</span>
        <span className="text-[11px] text-text-muted">
          PDF, JPG, PNG, WEBP · Max 10 MB each
        </span>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-3.5 text-center transition-colors ${
          isDragging
            ? "border-brand-primary bg-brand-muted/30"
            : "border-border-subtle bg-bg-canvas/50 hover:border-border-strong"
        } ${disabled ? "opacity-60 pointer-events-none" : ""}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          disabled={disabled}
          onChange={(e) => {
            if (e.target.files) {
              addCandidateFiles(e.target.files);
              e.target.value = "";
            }
          }}
          className="hidden"
        />

        <div className="flex flex-col items-center justify-center gap-1.5 sm:flex-row sm:gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-elevated text-brand-accent">
            <Upload className="h-4 w-4" />
          </div>
          <div className="text-xs text-text-secondary">
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="font-semibold text-brand-accent hover:underline cursor-pointer"
            >
              Choose receipt file(s)
            </button>{" "}
            <span className="hidden sm:inline text-text-muted">
              or drag &amp; drop here
            </span>
          </div>
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2 text-[11px] text-status-danger"
        >
          {validationErrors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((file, idx) => {
            const isPdf =
              file.type === "application/pdf" ||
              file.name.toLowerCase().endsWith(".pdf");
            return (
              <li
                key={`${file.name}-${file.size}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-elevated/60 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {isPdf ? (
                    <FileText className="h-3.5 w-3.5 shrink-0 text-status-warning" />
                  ) : (
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-brand-accent" />
                  )}
                  <span className="truncate font-medium text-text-primary">
                    {file.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-text-muted">
                    {formatFileSize(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeFile(idx)}
                  aria-label={`Remove ${file.name}`}
                  className="rounded p-1 text-text-muted hover:bg-bg-surface hover:text-status-danger cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {files.length > 0 && (
        <p className="flex items-center gap-1.5 text-[11px] text-text-muted">
          <Paperclip className="h-3 w-3" />
          {files.length} file(s) will be uploaded securely right after saving
          the transaction.
        </p>
      )}
    </div>
  );
}
