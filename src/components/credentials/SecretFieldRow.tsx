"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { CREDENTIAL_FIELD_TYPE_LABELS } from "@/lib/validators/credentials";
import type { MaskedCredentialFieldDto } from "@/server/queries/credentials";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

export function SecretFieldRow({
  credentialPublicId,
  field,
  isArchivedCredential = false,
  onAccessLogged,
}: {
  credentialPublicId: string;
  field: MaskedCredentialFieldDto;
  isArchivedCredential?: boolean;
  onAccessLogged?: () => void;
}) {
  // Ephemeral in-memory React state ONLY (never persisted to storage/cookies/URL)
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [loadingMode, setLoadingMode] = useState<"REVEAL" | "COPY" | null>(
    null,
  );
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRevealed = useCallback(() => {
    setRevealedValue(null);
    setSecondsLeft(0);
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  // Automatically clear revealed secret on unmount or when browser tab becomes hidden
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) {
        clearRevealed();
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      clearRevealed();
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, [clearRevealed]);

  async function handleReveal() {
    if (revealedValue !== null) {
      clearRevealed();
      return;
    }

    setError(null);
    setLoadingMode("REVEAL");
    try {
      const response = await fetch(
        `/api/credentials/${credentialPublicId}/fields/${field.publicId}/reveal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
          cache: "no-store",
          credentials: "same-origin",
        },
      );
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        data?: { value: string; autoHideSeconds?: number };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setError(payload.error ?? "Unable to reveal secret.");
        return;
      }

      const ttlSeconds = payload.data.autoHideSeconds ?? 30;
      clearRevealed();
      setRevealedValue(payload.data.value);
      setSecondsLeft(ttlSeconds);

      hideTimeoutRef.current = setTimeout(() => {
        clearRevealed();
      }, ttlSeconds * 1000);

      countdownIntervalRef.current = setInterval(() => {
        setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
      }, 1000);

      onAccessLogged?.();
    } catch {
      setError("Network error while requesting secret reveal.");
    } finally {
      setLoadingMode(null);
    }
  }

  async function handleEncryptedCopy() {
    setError(null);
    setLoadingMode("COPY");
    try {
      const response = await fetch(
        `/api/credentials/${credentialPublicId}/fields/${field.publicId}/copy`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
          cache: "no-store",
          credentials: "same-origin",
        },
      );
      const payload = (await response.json()) as {
        ok: boolean;
        error?: string;
        data?: { value: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setError(payload.error ?? "Unable to copy secret.");
        return;
      }

      await navigator.clipboard.writeText(payload.data.value);
      setCopiedNotice(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedNotice(false), 5000);
      onAccessLogged?.();
    } catch {
      setError(
        "Unable to copy to clipboard. Check browser clipboard permissions.",
      );
    } finally {
      setLoadingMode(null);
    }
  }

  async function handlePlainCopy() {
    if (!field.plainValue) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(field.plainValue);
      setCopiedNotice(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedNotice(false), 3000);
    } catch {
      setError("Unable to copy value to clipboard.");
    }
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-bg-canvas/55 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-text-primary">
              {field.label}
            </span>
            {field.isEncrypted ? (
              <Badge tone="vault">
                <Lock className="h-3 w-3" />
                AES-256-GCM
              </Badge>
            ) : (
              <Badge tone="neutral">
                {CREDENTIAL_FIELD_TYPE_LABELS[field.fieldType]}
              </Badge>
            )}
            {field.includeInHandover && (
              <Badge tone="info">Handover Opt-In</Badge>
            )}
            {revealedValue !== null && secondsLeft > 0 && (
              <Badge tone="warning">Auto-hides in {secondsLeft}s</Badge>
            )}
          </div>

          {field.isEncrypted ? (
            revealedValue !== null ? (
              <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-brand-primary/40 bg-bg-surface px-3 py-2 font-mono text-xs text-text-primary select-all">
                {revealedValue}
              </pre>
            ) : (
              <p className="font-mono text-sm tracking-widest text-text-muted select-none">
                {field.maskedDisplay ?? "••••••••••••"}
              </p>
            )
          ) : field.fieldType === "URL" && field.plainValue ? (
            <a
              href={field.plainValue}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 break-all font-mono text-xs text-brand-accent hover:underline"
            >
              <span>{field.plainValue}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          ) : field.fieldType === "EMAIL" && field.plainValue ? (
            <a
              href={`mailto:${field.plainValue}`}
              className="break-all font-mono text-xs text-brand-accent hover:underline"
            >
              {field.plainValue}
            </a>
          ) : (
            <p className="break-all font-mono text-xs text-text-secondary">
              {field.plainValue ?? "—"}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {field.isEncrypted ? (
            <>
              <Button
                type="button"
                size="sm"
                variant={revealedValue !== null ? "primary" : "secondary"}
                loading={loadingMode === "REVEAL"}
                disabled={loadingMode !== null}
                onClick={handleReveal}
              >
                {revealedValue !== null ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Reveal
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={loadingMode === "COPY"}
                disabled={loadingMode !== null}
                onClick={handleEncryptedCopy}
              >
                {copiedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-status-positive" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </Button>
            </>
          ) : (
            field.plainValue && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handlePlainCopy}
              >
                {copiedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-status-positive" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </Button>
            )
          )}
        </div>
      </div>

      {copiedNotice && field.isEncrypted && (
        <p className="mt-2.5 text-[11px] text-text-muted">
          Copied to clipboard and logged to audit history. Note: web browsers
          cannot guarantee automatic deletion from OS clipboard history or
          external clipboard managers.
        </p>
      )}

      {revealedValue !== null && isArchivedCredential && (
        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-status-warning">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>
            Archived credential secret accessed — recorded in audit trail.
          </span>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}
