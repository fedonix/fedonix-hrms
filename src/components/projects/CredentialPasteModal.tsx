"use client";

import { useCallback, useRef, useState } from "react";
import {
  ClipboardPaste,
  Eraser,
  Eye,
  EyeOff,
  GitMerge,
  KeyRound,
  Lock,
  Plus,
  Save,
  Scissors,
  Trash2,
} from "lucide-react";
import { saveParsedCredentialGroups } from "@/lib/credentials/credential-paste-batch";
import {
  parseCredentialPasteText,
  type ParsedCredentialField,
  type ParsedCredentialGroup,
} from "@/lib/credentials/credential-paste-parser";
import { createSimplifiedCredentialAction } from "@/server/actions/simplified-credentials";
import type { SimplifiedCredentialDto } from "@/server/queries/simplified-credentials";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { Textarea } from "@/components/ui/Textarea";

let manualIdSeq = 0;
function nextManualId(prefix: string): string {
  manualIdSeq += 1;
  return `${prefix}-manual-${manualIdSeq}`;
}

function createBlankField(): ParsedCredentialField {
  return {
    id: nextManualId("field"),
    fieldName: "",
    fieldValue: "",
    isSensitive: false,
  };
}

function createBlankGroup(index: number): ParsedCredentialGroup {
  return {
    id: nextManualId("group"),
    name: `Platform ${index + 1}`,
    loginUrl: "",
    fields: [
      {
        id: nextManualId("field"),
        fieldName: "Email",
        fieldValue: "",
        isSensitive: false,
      },
      {
        id: nextManualId("field"),
        fieldName: "Password",
        fieldValue: "",
        isSensitive: false,
      },
    ],
    warnings: [],
  };
}

export function CredentialPasteModal({
  open,
  onClose,
  projectPublicId,
  onCredentialsSaved,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  onCredentialsSaved: (created: SimplifiedCredentialDto[]) => void;
}) {
  const [rawText, setRawText] = useState("");
  const [groups, setGroups] = useState<ParsedCredentialGroup[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  const [globalWarnings, setGlobalWarnings] = useState<string[]>([]);
  const [groupErrors, setGroupErrors] = useState<Record<string, string>>({});
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>(
    {},
  );
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: "ok" | "error" | "warning" | "info";
    text: string;
  } | null>(null);

  // Ref-based guard to prevent duplicate submissions on rapid double-clicks
  const saveInFlightRef = useRef(false);

  const resetAndClose = useCallback(() => {
    if (saveInFlightRef.current) return;
    setRawText("");
    setGroups([]);
    setHasParsed(false);
    setGlobalWarnings([]);
    setGroupErrors({});
    setVisibleSecrets({});
    setStatusMessage(null);
    onClose();
  }, [onClose]);

  function handleParse() {
    const result = parseCredentialPasteText(rawText);
    setGroups(result.groups);
    setGlobalWarnings(result.warnings);
    setGroupErrors({});
    setVisibleSecrets({});
    setHasParsed(true);
    setStatusMessage(null);
  }

  function handleClear() {
    setRawText("");
    setGroups([]);
    setHasParsed(false);
    setGlobalWarnings([]);
    setGroupErrors({});
    setVisibleSecrets({});
    setStatusMessage(null);
  }

  function updateGroup(
    groupId: string,
    updater: (g: ParsedCredentialGroup) => ParsedCredentialGroup,
  ) {
    setGroups((prev) => prev.map((g) => (g.id === groupId ? updater(g) : g)));
    setGroupErrors((prev) => {
      if (!(groupId in prev)) return prev;
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  }

  function updateField(
    groupId: string,
    fieldId: string,
    updater: (f: ParsedCredentialField) => ParsedCredentialField,
  ) {
    updateGroup(groupId, (g) => ({
      ...g,
      fields: g.fields.map((f) => (f.id === fieldId ? updater(f) : f)),
    }));
  }

  function handleDeleteGroup(groupId: string) {
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setGroupErrors((prev) => {
      if (!(groupId in prev)) return prev;
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  }

  function handleMergeWithAbove(index: number) {
    if (index <= 0) return;
    setGroups((prev) => {
      const target = prev[index - 1];
      const source = prev[index];
      if (!target || !source) return prev;
      const merged: ParsedCredentialGroup = {
        ...target,
        loginUrl: target.loginUrl || source.loginUrl,
        fields: [...target.fields, ...source.fields],
        warnings: [...target.warnings, ...source.warnings],
      };
      return prev
        .map((g, i) => (i === index - 1 ? merged : g))
        .filter((_, i) => i !== index);
    });
  }

  function handleSplitFieldToNewGroup(groupId: string, fieldId: string) {
    setGroups((prev) => {
      const idx = prev.findIndex((g) => g.id === groupId);
      if (idx === -1) return prev;
      const source = prev[idx]!;
      if (source.fields.length <= 1) return prev;
      const fieldToMove = source.fields.find((f) => f.id === fieldId);
      if (!fieldToMove) return prev;

      const updatedSource: ParsedCredentialGroup = {
        ...source,
        fields: source.fields.filter((f) => f.id !== fieldId),
      };
      const newGroup: ParsedCredentialGroup = {
        id: nextManualId("group"),
        name: `Split Platform ${prev.length + 1}`,
        loginUrl: "",
        fields: [fieldToMove],
        warnings: [],
      };
      const next = [...prev];
      next.splice(idx, 1, updatedSource, newGroup);
      return next;
    });
  }

  async function handleSaveAll() {
    if (saveInFlightRef.current || groups.length === 0) return;
    saveInFlightRef.current = true;
    setIsSaving(true);
    setStatusMessage(null);

    try {
      const result = await saveParsedCredentialGroups({
        projectPublicId,
        groups,
        saveCredential: createSimplifiedCredentialAction,
      });

      if (result.savedCredentials.length > 0) {
        onCredentialsSaved(result.savedCredentials);
      }

      if (result.remainingGroups.length === 0) {
        // All credentials saved successfully; clear state and close
        setRawText("");
        setGroups([]);
        setHasParsed(false);
        setGlobalWarnings([]);
        setGroupErrors({});
        setVisibleSecrets({});
        onClose();
        return;
      }

      // Partial or full failure: keep only unsaved groups with their errors
      setGroups(result.remainingGroups);
      setGroupErrors(result.groupErrors);
      if (result.savedCredentials.length > 0) {
        setStatusMessage({
          tone: "warning",
          text: `Saved ${result.savedCredentials.length} credential(s). ${result.remainingGroups.length} credential(s) could not be saved — please review the errors below.`,
        });
      } else {
        setStatusMessage({
          tone: "error",
          text: "No credentials were saved. Please fix the highlighted issues and try again.",
        });
      }
    } finally {
      saveInFlightRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title="Paste & Auto-Fill Credentials"
      description="Paste one or more platform credential blocks. Parsing runs locally in your browser — nothing is sent externally or saved until you confirm."
      size="xl"
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 px-3.5 py-2.5 text-xs text-text-secondary leading-relaxed">
          <p className="font-semibold text-text-primary">Paste Instructions</p>
          <p className="mt-1">
            Include a platform heading (e.g. <code className="text-text-primary">GitHub</code>,{" "}
            <code className="text-text-primary">Cloudinary</code>,{" "}
            <code className="text-text-primary">TiDB</code>) followed by{" "}
            <code className="text-text-primary">Label: value</code> lines or
            label/value pairs on separate lines. Separate multiple platforms
            with blank lines.
          </p>
        </div>

        <FormField
          label="Pasted Credential Text"
          htmlFor="paste-credentials-textarea"
        >
          <Textarea
            id="paste-credentials-textarea"
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`GitHub\nEmail: dev@example.com\nUsername: example-user\nPassword: example-password\nLogin URL: https://github.com/login\n\nCloudinary\nEmail: dev@example.com\nAPI Key: dummy-api-key`}
            className="font-mono text-xs"
            disabled={isSaving}
          />
        </FormField>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={handleParse}
              disabled={!rawText.trim() || isSaving}
            >
              <ClipboardPaste className="h-4 w-4" />
              Parse Credentials
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={handleClear}
              disabled={(!rawText && !hasParsed) || isSaving}
            >
              <Eraser className="h-4 w-4" />
              Clear
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={resetAndClose}
            disabled={isSaving}
          >
            Cancel
          </Button>
        </div>

        {statusMessage && (
          <Notice tone={statusMessage.tone}>{statusMessage.text}</Notice>
        )}

        {globalWarnings.length > 0 && (
          <Notice tone="warning">
            <ul className="list-disc pl-4 space-y-0.5">
              {globalWarnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </Notice>
        )}

        {hasParsed && (
          <div className="space-y-4 border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  Review Detected Platforms ({groups.length})
                </h3>
                <Badge tone="neutral">
                  <Lock className="h-2.5 w-2.5" />
                  Encrypted on Save
                </Badge>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={isSaving}
                onClick={() =>
                  setGroups((prev) => [...prev, createBlankGroup(prev.length)])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Credential
              </Button>
            </div>

            {groups.length === 0 ? (
              <div className="rounded-lg border border-border-subtle bg-bg-canvas/50 p-6 text-center text-xs text-text-muted">
                No credential groups to review. Paste text and click Parse
                Credentials, or click Add Credential to create one manually.
              </div>
            ) : (
              <div className="space-y-4">
                {groups.map((group, groupIdx) => {
                  const cardError = groupErrors[group.id];
                  return (
                    <Card
                      key={group.id}
                      className={
                        cardError
                          ? "border-status-danger/60"
                          : "border-border-subtle"
                      }
                    >
                      <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <KeyRound className="h-4 w-4 text-brand-accent shrink-0" />
                          <span className="text-xs font-semibold text-text-muted">
                            Platform {groupIdx + 1}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {groupIdx > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isSaving}
                              title="Merge into platform above"
                              onClick={() => handleMergeWithAbove(groupIdx)}
                            >
                              <GitMerge className="h-3.5 w-3.5" />
                              Merge Up
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            disabled={isSaving}
                            aria-label={`Delete ${group.name || `Platform ${groupIdx + 1}`}`}
                            onClick={() => handleDeleteGroup(group.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        </div>
                      </CardHeader>

                      <CardContent className="space-y-3">
                        {cardError && <Notice tone="error">{cardError}</Notice>}
                        {group.warnings.length > 0 && (
                          <Notice tone="warning">
                            {group.warnings.join(" ")}
                          </Notice>
                        )}

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <FormField
                            label="Credential Name"
                            htmlFor={`paste-name-${group.id}`}
                            required
                          >
                            <Input
                              id={`paste-name-${group.id}`}
                              value={group.name}
                              disabled={isSaving}
                              onChange={(e) =>
                                updateGroup(group.id, (g) => ({
                                  ...g,
                                  name: e.target.value,
                                }))
                              }
                              placeholder="e.g. GitHub, Stripe, TiDB"
                            />
                          </FormField>

                          <FormField
                            label="Login URL (optional)"
                            htmlFor={`paste-url-${group.id}`}
                          >
                            <Input
                              id={`paste-url-${group.id}`}
                              type="url"
                              value={group.loginUrl}
                              disabled={isSaving}
                              onChange={(e) =>
                                updateGroup(group.id, (g) => ({
                                  ...g,
                                  loginUrl: e.target.value,
                                }))
                              }
                              placeholder="https://example.com/login"
                            />
                          </FormField>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                              Fields ({group.fields.length})
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={isSaving}
                              onClick={() =>
                                updateGroup(group.id, (g) => ({
                                  ...g,
                                  fields: [...g.fields, createBlankField()],
                                }))
                              }
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add Field
                            </Button>
                          </div>

                          {group.fields.map((field) => {
                            const isVisible = Boolean(visibleSecrets[field.id]);
                            const inputType =
                              field.isSensitive && !isVisible
                                ? "password"
                                : "text";
                            return (
                              <div
                                key={field.id}
                                className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas p-2.5 sm:flex-row sm:items-center"
                              >
                                <Input
                                  value={field.fieldName}
                                  disabled={isSaving}
                                  onChange={(e) =>
                                    updateField(group.id, field.id, (f) => ({
                                      ...f,
                                      fieldName: e.target.value,
                                    }))
                                  }
                                  placeholder="Field name"
                                  aria-label="Field name"
                                  className="sm:w-1/3"
                                />
                                <div className="flex flex-1 items-center gap-1.5">
                                  <Input
                                    type={inputType}
                                    value={field.fieldValue}
                                    disabled={isSaving}
                                    onChange={(e) =>
                                      updateField(group.id, field.id, (f) => ({
                                        ...f,
                                        fieldValue: e.target.value,
                                      }))
                                    }
                                    placeholder="Field value"
                                    aria-label={`${field.fieldName || "Field"} value`}
                                    className="flex-1 font-mono text-xs"
                                  />
                                  {field.isSensitive && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      disabled={isSaving}
                                      aria-label={
                                        isVisible
                                          ? "Hide password"
                                          : "Show password"
                                      }
                                      onClick={() =>
                                        setVisibleSecrets((prev) => ({
                                          ...prev,
                                          [field.id]: !prev[field.id],
                                        }))
                                      }
                                    >
                                      {isVisible ? (
                                        <EyeOff className="h-3.5 w-3.5" />
                                      ) : (
                                        <Eye className="h-3.5 w-3.5" />
                                      )}
                                    </Button>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={field.isSensitive}
                                      disabled={isSaving}
                                      onChange={(e) =>
                                        updateField(
                                          group.id,
                                          field.id,
                                          (f) => ({
                                            ...f,
                                            isSensitive: e.target.checked,
                                          }),
                                        )
                                      }
                                    />
                                    Sensitive
                                  </label>

                                  {group.fields.length > 1 && (
                                    <>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        disabled={isSaving}
                                        title="Split this field into a new credential"
                                        aria-label="Split field to new credential"
                                        onClick={() =>
                                          handleSplitFieldToNewGroup(
                                            group.id,
                                            field.id,
                                          )
                                        }
                                      >
                                        <Scissors className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        disabled={isSaving}
                                        aria-label={`Delete ${field.fieldName || "field"}`}
                                        onClick={() =>
                                          updateGroup(group.id, (g) => ({
                                            ...g,
                                            fields: g.fields.filter(
                                              (f) => f.id !== field.id,
                                            ),
                                          }))
                                        }
                                      >
                                        <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={resetAndClose}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                type="button"
                loading={isSaving}
                disabled={groups.length === 0 || isSaving}
                onClick={handleSaveAll}
              >
                <Save className="h-4 w-4" />
                Save All Credentials ({groups.length})
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
