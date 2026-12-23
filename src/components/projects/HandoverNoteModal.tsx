"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  MessageSquareShare,
  X,
} from "lucide-react";
import {
  buildHandoverNoteText,
  buildWhatsappShareUrl,
} from "@/lib/handover-note";
import { decryptHandoverSecretsAction } from "@/server/actions/simplified-credentials";
import type { SimplifiedCredentialDto } from "@/server/queries/simplified-credentials";
import type { SimplifiedCustomFieldDto } from "@/server/queries/simplified-projects";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";

export function HandoverNoteModal({
  projectPublicId,
  projectName,
  description,
  websiteUrl,
  customFields,
  credentials,
  onClose,
}: {
  projectPublicId: string;
  projectName: string;
  description: string | null;
  websiteUrl: string | null;
  customFields: SimplifiedCustomFieldDto[];
  credentials: SimplifiedCredentialDto[];
  onClose: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  // Credentials & fields selected (all credentials unchecked or non-sensitive checked?
  // Sensitive fields are ALWAYS excluded/unchecked by default!)
  const [selectedCredIds, setSelectedCredIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedFieldIds, setSelectedFieldIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const c of credentials) {
      for (const f of c.fields) {
        if (!f.isSensitive) {
          initial.add(f.publicId);
        }
      }
    }
    return initial;
  });

  const [confirmSensitive, setConfirmSensitive] = useState(false);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [customNoteText, setCustomNoteText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedSensitiveIds = useMemo(() => {
    const ids: string[] = [];
    for (const c of credentials) {
      if (!selectedCredIds.has(c.publicId)) continue;
      for (const f of c.fields) {
        if (f.isSensitive && selectedFieldIds.has(f.publicId)) {
          ids.push(f.publicId);
        }
      }
    }
    return ids;
  }, [credentials, selectedCredIds, selectedFieldIds]);

  const hasSelectedSensitive = selectedSensitiveIds.length > 0;

  const generatedNote = useMemo(() => {
    const chosenCreds = credentials
      .filter((c) => selectedCredIds.has(c.publicId))
      .map((c) => ({
        name: c.name,
        loginUrl: c.loginUrl,
        fields: c.fields
          .filter((f) => selectedFieldIds.has(f.publicId))
          .map((f) => ({
            fieldName: f.fieldName,
            isSensitive: f.isSensitive,
            value: f.isSensitive
              ? (decryptedMap[f.publicId] ?? "[Pending confirmation]")
              : (f.plainValue ?? ""),
          })),
      }));

    return buildHandoverNoteText({
      projectName,
      description,
      websiteUrl,
      customFields,
      credentials: chosenCreds,
      includeSensitiveConfirmed:
        hasSelectedSensitive &&
        confirmSensitive &&
        selectedSensitiveIds.every((id) => decryptedMap[id] !== undefined),
    });
  }, [
    credentials,
    selectedCredIds,
    selectedFieldIds,
    decryptedMap,
    projectName,
    description,
    websiteUrl,
    customFields,
    hasSelectedSensitive,
    confirmSensitive,
    selectedSensitiveIds,
  ]);

  const previewText = customNoteText ?? generatedNote;
  const whatsappUrl = buildWhatsappShareUrl(previewText);

  function toggleCredential(credId: string) {
    setCustomNoteText(null);
    setSelectedCredIds((prev) => {
      const next = new Set(prev);
      if (next.has(credId)) next.delete(credId);
      else next.add(credId);
      return next;
    });
  }

  function toggleField(fieldId: string) {
    setCustomNoteText(null);
    setSelectedFieldIds((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });
  }

  function handleConfirmAndDecryptSecrets(checked: boolean) {
    setConfirmSensitive(checked);
    setCustomNoteText(null);
    setErrorMsg(null);
    if (!checked || selectedSensitiveIds.length === 0) return;

    startTransition(async () => {
      const res = await decryptHandoverSecretsAction({
        projectPublicId,
        fieldPublicIds: selectedSensitiveIds,
      });
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? "Failed to decrypt selected secrets.");
        setConfirmSensitive(false);
        return;
      }
      setDecryptedMap((prev) => ({
        ...prev,
        ...res.data!.valuesByFieldId,
      }));
    });
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(previewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Generate Handover Note"
    >
      <Card className="w-full max-w-3xl max-h-[90vh] overflow-y-auto">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquareShare className="h-4 w-4 text-brand-accent" />
              Generate Handover Note — {projectName}
            </CardTitle>
            <CardDescription>
              Select credentials and fields to include. Sensitive secrets are
              excluded by default.
            </CardDescription>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>

        <CardContent className="space-y-5">
          {errorMsg && (
            <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-2.5 text-xs text-status-danger">
              {errorMsg}
            </div>
          )}

          {/* Credential & Field Selector */}
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Select Credentials & Fields
            </p>
            {credentials.length === 0 ? (
              <p className="text-xs text-text-muted">
                No credentials on this project. Project overview and custom
                fields will be included.
              </p>
            ) : (
              <div className="space-y-2">
                {credentials.map((cred) => {
                  const credSelected = selectedCredIds.has(cred.publicId);
                  return (
                    <div
                      key={cred.publicId}
                      className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-3 space-y-2"
                    >
                      <label className="flex items-center gap-2 text-sm font-medium text-text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={credSelected}
                          onChange={() => toggleCredential(cred.publicId)}
                        />
                        {cred.name}
                      </label>
                      {credSelected && (
                        <div className="ml-6 flex flex-wrap gap-3">
                          {cred.fields.map((f) => (
                            <label
                              key={f.publicId}
                              className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={selectedFieldIds.has(f.publicId)}
                                onChange={() => toggleField(f.publicId)}
                              />
                              <span>{f.fieldName}</span>
                              {f.isSensitive && (
                                <span className="text-[10px] text-status-warning">
                                  (Sensitive)
                                </span>
                              )}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sensitive Information Warning & Explicit Confirmation */}
          {hasSelectedSensitive && (
            <div className="rounded-lg border border-status-warning/40 bg-status-warning/10 p-4 space-y-2">
              <div className="flex items-start gap-2 text-xs text-status-warning">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p>
                  <strong>Security Warning:</strong> Sharing passwords, API
                  keys, or tokens via WhatsApp may expose sensitive credentials
                  to the recipient, linked devices, or anyone with access to the
                  chat history.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmSensitive}
                  disabled={isPending}
                  onChange={(e) =>
                    handleConfirmAndDecryptSecrets(e.target.checked)
                  }
                />
                I understand the risk and explicitly confirm including selected
                sensitive values.
              </label>
            </div>
          )}

          {/* Editable Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="handover-preview"
                className="text-xs font-semibold uppercase tracking-wider text-text-muted"
              >
                Message Preview (Editable)
              </label>
              {customNoteText !== null && (
                <button
                  type="button"
                  onClick={() => setCustomNoteText(null)}
                  className="text-xs text-brand-accent hover:underline"
                >
                  Reset to generated
                </button>
              )}
            </div>
            <textarea
              id="handover-preview"
              rows={10}
              value={previewText}
              onChange={(e) => setCustomNoteText(e.target.value)}
              className="w-full rounded-lg border border-border-subtle bg-bg-canvas p-3 font-mono text-xs text-text-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={handleCopy}>
                {copied ? (
                  <Check className="h-4 w-4 text-status-positive" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? "Copied" : "Copy Note"}
              </Button>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-xs font-medium text-white hover:bg-brand-hover"
              >
                Open WhatsApp
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
