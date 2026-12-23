"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  formatPaiseToInr,
  paiseToInputString,
  tryParseInrToPaise,
} from "@/lib/money";
import { updateProjectContractAmountAction } from "@/server/actions/finance";
import { Button } from "@/components/ui/Button";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

export function ContractAmountModal({
  open,
  onClose,
  projectPublicId,
  projectCode,
  currentContractAmountPaise,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  projectCode: string;
  currentContractAmountPaise: number;
  onSuccess: (message: string) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Update Contract Amount · ${projectCode}`}
      description="Set the agreed project contract value in INR. Changes are audit-logged and immediately recalculate Outstanding Amount and Project Profit."
      size="sm"
    >
      {open && (
        <ContractAmountFormBody
          key={`${projectPublicId}-${currentContractAmountPaise}`}
          onClose={onClose}
          projectPublicId={projectPublicId}
          currentContractAmountPaise={currentContractAmountPaise}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function ContractAmountFormBody({
  onClose,
  projectPublicId,
  currentContractAmountPaise,
  onSuccess,
}: {
  onClose: () => void;
  projectPublicId: string;
  currentContractAmountPaise: number;
  onSuccess: (message: string) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [amountInr, setAmountInr] = useState(
    currentContractAmountPaise > 0
      ? paiseToInputString(currentContractAmountPaise)
      : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  const preview =
    amountInr.trim().length > 0
      ? tryParseInrToPaise(amountInr, { allowZero: true })
      : null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(undefined);

    startTransition(async () => {
      const res = await updateProjectContractAmountAction({
        projectPublicId,
        contractAmountInr: amountInr.trim() === "" ? "0" : amountInr.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? "Unable to update contract amount.");
        setFieldError(res.fieldErrors?.contractAmountInr);
        return;
      }
      onClose();
      onSuccess(res.message ?? "Contract amount updated.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      <div className="rounded-lg border border-border-subtle bg-bg-canvas/60 px-3.5 py-2.5 text-xs">
        <span className="text-text-muted">Current Contract Value: </span>
        <span className="font-mono font-semibold text-text-primary tabular-nums">
          {formatPaiseToInr(currentContractAmountPaise)}
        </span>
      </div>

      <FormField
        label="Agreed Contract Amount (INR)"
        htmlFor="contract-amount-inr"
        required
        hint="Enter a non-negative INR figure with up to 2 decimal places (e.g., 15000 or 15000.50)."
        error={fieldError}
      >
        <Input
          id="contract-amount-inr"
          inputMode="decimal"
          value={amountInr}
          onChange={(e) => setAmountInr(e.target.value)}
          placeholder="e.g. 15000"
          autoFocus
        />
      </FormField>

      {preview && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated/60 px-3.5 py-2 text-xs">
          {preview.ok ? (
            <span className="text-text-secondary">
              Formatted preview:{" "}
              <strong className="font-mono text-brand-accent tabular-nums">
                {formatPaiseToInr(preview.paise)}
              </strong>
            </span>
          ) : (
            <span className="text-status-warning">{preview.error}</span>
          )}
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" loading={isPending}>
          Save Contract Amount
        </Button>
      </div>
    </form>
  );
}
