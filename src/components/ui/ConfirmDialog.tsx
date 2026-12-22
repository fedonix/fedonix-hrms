"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  warning,
  confirmLabel = "Confirm",
  confirmVariant = "danger",
  loading = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  warning?: ReactNode;
  confirmLabel?: string;
  confirmVariant?: "primary" | "danger" | "secondary";
  loading?: boolean;
  error?: string | null;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="space-y-4">
        <div className="text-sm text-text-secondary leading-relaxed">
          {description}
        </div>

        {warning && (
          <div className="flex items-start gap-2.5 rounded-lg border border-status-warning/35 bg-status-warning-bg p-3 text-xs text-status-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="leading-relaxed">{warning}</div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3 py-2.5 text-xs text-status-danger"
          >
            {error}
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
