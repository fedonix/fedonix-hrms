"use client";

import { useState, useTransition, type FormEvent } from "react";
import {
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { CredentialPasteModal } from "@/components/projects/CredentialPasteModal";
import {
  copyAllCredentialDetailsAction,
  createSimplifiedCredentialAction,
  deleteSimplifiedCredentialAction,
  revealCredentialFieldSecretAction,
  updateSimplifiedCredentialAction,
} from "@/server/actions/simplified-credentials";
import type { SimplifiedCredentialDto } from "@/server/queries/simplified-credentials";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";

interface DraftField {
  publicId: string | null;
  fieldName: string;
  fieldValue: string;
  isSensitive: boolean;
  keepExistingSecret: boolean;
}

function emptyDraftFields(): DraftField[] {
  return [
    {
      publicId: null,
      fieldName: "Username",
      fieldValue: "",
      isSensitive: false,
      keepExistingSecret: false,
    },
    {
      publicId: null,
      fieldName: "Password",
      fieldValue: "",
      isSensitive: false,
      keepExistingSecret: false,
    },
  ];
}

export function ProjectCredentialsSection({
  projectPublicId,
  credentials,
  onCredentialsChange,
}: {
  projectPublicId: string;
  credentials: SimplifiedCredentialDto[];
  onCredentialsChange: (next: SimplifiedCredentialDto[]) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Paste & Auto-Fill modal state
  const [pasteModalOpen, setPasteModalOpen] = useState(false);

  // Add / Edit form state
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [draftFields, setDraftFields] =
    useState<DraftField[]>(emptyDraftFields());

  // Delete confirmation
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Revealed secrets in local component state only
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function openAddForm() {
    setFormMode("add");
    setEditingId(null);
    setName("");
    setLoginUrl("");
    setDraftFields(emptyDraftFields());
    setFeedback(null);
  }

  function openEditForm(cred: SimplifiedCredentialDto) {
    setFormMode("edit");
    setEditingId(cred.publicId);
    setName(cred.name);
    setLoginUrl(cred.loginUrl ?? "");
    setDraftFields(
      cred.fields.map((f) => ({
        publicId: f.publicId,
        fieldName: f.fieldName,
        fieldValue: f.isSensitive ? "" : (f.plainValue ?? ""),
        isSensitive: f.isSensitive,
        keepExistingSecret: f.isSensitive,
      })),
    );
    setFeedback(null);
  }

  function handleSaveCredential(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      if (formMode === "add") {
        const res = await createSimplifiedCredentialAction({
          projectPublicId,
          name,
          loginUrl,
          fields: draftFields,
        });
        if (!res.ok || !res.data?.credential) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not save credential.",
          });
          return;
        }
        onCredentialsChange([res.data.credential, ...credentials]);
        setFormMode(null);
        setFeedback({ type: "ok", text: res.message ?? "Credential saved." });
      } else if (formMode === "edit" && editingId) {
        const res = await updateSimplifiedCredentialAction({
          credentialPublicId: editingId,
          name,
          loginUrl,
          fields: draftFields,
        });
        if (!res.ok || !res.data?.credential) {
          setFeedback({
            type: "error",
            text: res.error ?? "Could not update credential.",
          });
          return;
        }
        onCredentialsChange(
          credentials.map((c) =>
            c.publicId === editingId ? res.data!.credential : c,
          ),
        );
        setFormMode(null);
        setFeedback({ type: "ok", text: res.message ?? "Credential updated." });
      }
    });
  }

  function handleConfirmDelete() {
    if (!deleteId) return;
    const targetId = deleteId;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteSimplifiedCredentialAction(targetId);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not delete credential.",
        });
        return;
      }
      onCredentialsChange(credentials.filter((c) => c.publicId !== targetId));
      setDeleteId(null);
      setFeedback({ type: "ok", text: "Credential deleted." });
    });
  }

  function handleToggleReveal(fieldPublicId: string) {
    if (revealedMap[fieldPublicId] !== undefined) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[fieldPublicId];
        return next;
      });
      return;
    }

    setFeedback(null);
    startTransition(async () => {
      const res = await revealCredentialFieldSecretAction(fieldPublicId);
      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to decrypt value.",
        });
        return;
      }
      setRevealedMap((prev) => ({ ...prev, [fieldPublicId]: res.data!.value }));
    });
  }

  async function handleCopyField(
    fieldPublicId: string,
    isSensitive: boolean,
    plainValue: string | null,
  ) {
    setFeedback(null);
    let valueToCopy = plainValue ?? "";
    if (isSensitive) {
      if (revealedMap[fieldPublicId] !== undefined) {
        valueToCopy = revealedMap[fieldPublicId]!;
      } else {
        const res = await revealCredentialFieldSecretAction(fieldPublicId);
        if (!res.ok || !res.data) {
          setFeedback({
            type: "error",
            text: res.error ?? "Failed to decrypt secret for copy.",
          });
          return;
        }
        valueToCopy = res.data.value;
      }
    }
    await navigator.clipboard.writeText(valueToCopy);
    setCopiedId(fieldPublicId);
    setTimeout(() => setCopiedId((cur) => (cur === fieldPublicId ? null : cur)), 1500);
  }

  async function handleCopyAll(credentialPublicId: string) {
    setFeedback(null);
    const res = await copyAllCredentialDetailsAction(credentialPublicId);
    if (!res.ok || !res.data) {
      setFeedback({
        type: "error",
        text: res.error ?? "Failed to copy credential details.",
      });
      return;
    }
    await navigator.clipboard.writeText(res.data.formattedText);
    setCopiedId(`all-${credentialPublicId}`);
    setTimeout(
      () =>
        setCopiedId((cur) =>
          cur === `all-${credentialPublicId}` ? null : cur,
        ),
      1500,
    );
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "border-status-positive/30 bg-status-positive/10 text-status-positive"
              : "border-status-danger/30 bg-status-danger/10 text-status-danger"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Project Credentials ({credentials.length})
          </h2>
          <p className="text-xs text-text-muted">
            Sensitive values are AES-256-GCM encrypted on the server and masked
            by default.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setFeedback(null);
              setPasteModalOpen(true);
            }}
          >
            <ClipboardPaste className="h-4 w-4" />
            Paste & Auto-Fill
          </Button>
          <Button type="button" size="sm" onClick={openAddForm}>
            <Plus className="h-4 w-4" />
            Add Credential
          </Button>
        </div>
      </div>

      {formMode && (
        <Card className="border-brand-primary/40">
          <CardHeader>
            <CardTitle className="text-base">
              {formMode === "add" ? "Add Credential" : "Edit Credential"}
            </CardTitle>
            <CardDescription>
              Add any fields needed (e.g., Username, Email, Password, PIN, API
              Key, Recovery Email).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveCredential} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="Credential Name"
                  htmlFor="cred-name"
                  info="Platform or service name (e.g. Hostinger, GitHub, Gmail)."
                  required
                >
                  <Input
                    id="cred-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </FormField>
                <FormField
                  label="Login URL (optional)"
                  htmlFor="cred-url"
                  info="Sign-in URL starting with http:// or https:// (e.g. https://hpanel.hostinger.com)."
                >
                  <Input
                    id="cred-url"
                    type="url"
                    value={loginUrl}
                    onChange={(e) => setLoginUrl(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Fields
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setDraftFields((prev) => [
                        ...prev,
                        {
                          publicId: null,
                          fieldName: "",
                          fieldValue: "",
                          isSensitive: false,
                          keepExistingSecret: false,
                        },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Field
                  </Button>
                </div>

                {draftFields.map((field, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-canvas p-3 sm:flex-row sm:items-center"
                  >
                    <Input
                      value={field.fieldName}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((f, i) =>
                            i === idx ? { ...f, fieldName: e.target.value } : f,
                          ),
                        )
                      }
                      aria-label="Field name"
                      className="sm:w-1/3"
                      required
                    />
                    <Input
                      type={field.isSensitive ? "password" : "text"}
                      value={field.fieldValue}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((f, i) =>
                            i === idx
                              ? {
                                  ...f,
                                  fieldValue: e.target.value,
                                  keepExistingSecret: false,
                                }
                              : f,
                          ),
                        )
                      }
                      aria-label={field.fieldName || "Field value"}
                      className="flex-1"
                      required={!field.keepExistingSecret}
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.isSensitive}
                        onChange={(e) =>
                          setDraftFields((prev) =>
                            prev.map((f, i) =>
                              i === idx
                                ? {
                                    ...f,
                                    isSensitive: e.target.checked,
                                    keepExistingSecret: false,
                                  }
                                : f,
                            ),
                          )
                        }
                      />
                      Sensitive
                    </label>
                    {draftFields.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setDraftFields((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <Button type="submit" loading={isPending}>
                  {formMode === "add" ? "Save Credential" : "Update Credential"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setFormMode(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {deleteId && (
        <div className="flex flex-col gap-2 rounded-lg border border-status-danger/40 bg-bg-canvas p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span>Delete this credential permanently?</span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="danger"
              loading={isPending}
              onClick={handleConfirmDelete}
            >
              Confirm Delete
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setDeleteId(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {credentials.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <KeyRound className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No credentials added yet
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Add hosting, domain, GitHub, email, or API credentials for this
              project.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {credentials.map((cred) => (
            <Card key={cred.publicId}>
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <KeyRound className="h-4 w-4 text-brand-accent shrink-0" />
                    <span className="truncate">{cred.name}</span>
                  </CardTitle>
                  {cred.loginUrl && (
                    <a
                      href={cred.loginUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs text-brand-accent hover:underline"
                    >
                      {cred.loginUrl}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleCopyAll(cred.publicId)}
                  >
                    {copiedId === `all-${cred.publicId}` ? (
                      <Check className="h-3.5 w-3.5 text-status-positive" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy All
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openEditForm(cred)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteId(cred.publicId)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {cred.fields.map((f) => {
                  const revealedVal = revealedMap[f.publicId];
                  const isRevealed = revealedVal !== undefined;
                  const displayVal = f.isSensitive
                    ? isRevealed
                      ? revealedVal
                      : (f.maskedDisplay ?? "••••••••••••")
                    : (f.plainValue ?? "");

                  return (
                    <div
                      key={f.publicId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-canvas/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-text-muted">
                            {f.fieldName}
                          </span>
                          {f.isSensitive && (
                            <Badge tone="neutral">
                              <Lock className="h-2.5 w-2.5" />
                              Encrypted
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-text-primary">
                          {displayVal}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {f.isSensitive && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={
                              isRevealed ? "Hide value" : "Reveal value"
                            }
                            onClick={() => handleToggleReveal(f.publicId)}
                          >
                            {isRevealed ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Copy ${f.fieldName}`}
                          onClick={() =>
                            handleCopyField(
                              f.publicId,
                              f.isSensitive,
                              f.plainValue,
                            )
                          }
                        >
                          {copiedId === f.publicId ? (
                            <Check className="h-3.5 w-3.5 text-status-positive" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <CredentialPasteModal
        open={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        projectPublicId={projectPublicId}
        onCredentialsSaved={(created) => {
          onCredentialsChange([...created, ...credentials]);
          setFeedback({
            type: "ok",
            text: `Saved ${created.length} credential${created.length === 1 ? "" : "s"} to project vault.`,
          });
        }}
      />
    </div>
  );
}
