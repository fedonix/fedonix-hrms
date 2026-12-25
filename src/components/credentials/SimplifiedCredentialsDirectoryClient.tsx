"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderKanban,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  copyAllCredentialDetailsAction,
  createSimplifiedCredentialAction,
  deleteSimplifiedCredentialAction,
  revealCredentialFieldSecretAction,
  updateSimplifiedCredentialAction,
} from "@/server/actions/simplified-credentials";
import type {
  ProjectCredentialsGroupDto,
  SimplifiedCredentialDto,
} from "@/server/queries/simplified-credentials";
import { CredentialPasteModal } from "@/components/projects/CredentialPasteModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";

interface DraftField {
  publicId: string | null;
  fieldName: string;
  fieldValue: string;
  isSensitive: boolean;
  keepExistingSecret: boolean;
}

function defaultDraftFields(): DraftField[] {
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
      isSensitive: true,
      keepExistingSecret: false,
    },
  ];
}

export function SimplifiedCredentialsDirectoryClient({
  initialGroups,
}: {
  initialGroups: ProjectCredentialsGroupDto[];
}) {
  const router = useRouter();
  const [groups, setGroups] =
    useState<ProjectCredentialsGroupDto[]>(initialGroups);
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  // Modal state: null = closed; otherwise tracks which project & view ("list" | "add" | "edit")
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [modalView, setModalView] = useState<"list" | "add" | "edit" | null>(
    null,
  );
  const [openedDirectlyAsAdd, setOpenedDirectlyAsAdd] = useState(false);
  const [pasteProjectId, setPasteProjectId] = useState<string | null>(null);

  // Credential form state
  const [editingCredId, setEditingCredId] = useState<string | null>(null);
  const [credName, setCredName] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [draftFields, setDraftFields] =
    useState<DraftField[]>(defaultDraftFields);

  // Secret reveal & copy state inside list view
  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, string>
  >({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.projectName.toLowerCase().includes(q) ||
        g.credentials.some((c) => c.name.toLowerCase().includes(q)),
    );
  }, [groups, search]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.projectPublicId === activeProjectId) ?? null,
    [groups, activeProjectId],
  );

  function closeModal() {
    setModalView(null);
    setActiveProjectId(null);
    setEditingCredId(null);
    setDeleteId(null);
    setFeedback(null);
    setRevealedSecrets({});
  }

  function openProjectCredentials(projectPublicId: string) {
    setActiveProjectId(projectPublicId);
    setModalView("list");
    setOpenedDirectlyAsAdd(false);
    setDeleteId(null);
    setFeedback(null);
    setRevealedSecrets({});
  }

  function openAddForProject(projectPublicId: string, directFromCard: boolean) {
    setActiveProjectId(projectPublicId);
    setEditingCredId(null);
    setCredName("");
    setLoginUrl("");
    setDraftFields(defaultDraftFields());
    setModalView("add");
    setOpenedDirectlyAsAdd(directFromCard);
    setDeleteId(null);
    setFeedback(null);
  }

  function openEditCredential(cred: SimplifiedCredentialDto) {
    setEditingCredId(cred.publicId);
    setCredName(cred.name);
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
    setModalView("edit");
    setFeedback(null);
  }

  function handleSaveCredential(e: FormEvent) {
    e.preventDefault();
    if (!activeProjectId) return;
    setFeedback(null);

    startTransition(async () => {
      if (modalView === "add") {
        const res = await createSimplifiedCredentialAction({
          projectPublicId: activeProjectId,
          name: credName,
          loginUrl,
          fields: draftFields.map((f) => ({
            fieldName: f.fieldName,
            fieldValue: f.fieldValue,
            isSensitive: f.isSensitive,
          })),
        });
        if (!res.ok || !res.data?.credential) {
          setFeedback({
            type: "error",
            text: res.error ?? "Failed to save credential.",
          });
          return;
        }
        const created = res.data.credential;
        setGroups((prev) =>
          prev.map((g) =>
            g.projectPublicId === activeProjectId
              ? { ...g, credentials: [created, ...g.credentials] }
              : g,
          ),
        );
        setFeedback({
          type: "ok",
          text: `Credential "${created.name}" added.`,
        });
        setModalView("list");
        setOpenedDirectlyAsAdd(false);
        router.refresh();
      } else if (modalView === "edit" && editingCredId) {
        const res = await updateSimplifiedCredentialAction({
          credentialPublicId: editingCredId,
          name: credName,
          loginUrl,
          fields: draftFields.map((f) => ({
            publicId: f.publicId ?? undefined,
            fieldName: f.fieldName,
            fieldValue: f.fieldValue,
            isSensitive: f.isSensitive,
            keepExistingSecret: f.keepExistingSecret,
          })),
        });
        if (!res.ok || !res.data?.credential) {
          setFeedback({
            type: "error",
            text: res.error ?? "Failed to update credential.",
          });
          return;
        }
        const updated = res.data.credential;
        setGroups((prev) =>
          prev.map((g) =>
            g.projectPublicId === activeProjectId
              ? {
                  ...g,
                  credentials: g.credentials.map((c) =>
                    c.publicId === editingCredId ? updated : c,
                  ),
                }
              : g,
          ),
        );
        setFeedback({
          type: "ok",
          text: `Credential "${updated.name}" updated.`,
        });
        setModalView("list");
        router.refresh();
      }
    });
  }

  function handleRevealField(fieldPublicId: string) {
    if (revealedSecrets[fieldPublicId] !== undefined) {
      setRevealedSecrets((prev) => {
        const next = { ...prev };
        delete next[fieldPublicId];
        return next;
      });
      return;
    }

    startTransition(async () => {
      const res = await revealCredentialFieldSecretAction(fieldPublicId);
      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Unable to reveal secret.",
        });
        return;
      }
      setRevealedSecrets((prev) => ({
        ...prev,
        [fieldPublicId]: res.data!.value,
      }));
    });
  }

  function handleCopyAll(credPublicId: string) {
    startTransition(async () => {
      const res = await copyAllCredentialDetailsAction(credPublicId);
      if (!res.ok || !res.data) {
        setFeedback({
          type: "error",
          text: res.error ?? "Unable to copy credential.",
        });
        return;
      }
      await navigator.clipboard.writeText(res.data.formattedText);
      setCopiedId(credPublicId);
      setTimeout(
        () => setCopiedId((curr) => (curr === credPublicId ? null : curr)),
        2000,
      );
    });
  }

  function handleConfirmDelete() {
    if (!deleteId || !activeProjectId) return;
    startTransition(async () => {
      const res = await deleteSimplifiedCredentialAction(deleteId);
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to delete credential.",
        });
        return;
      }
      setGroups((prev) =>
        prev.map((g) =>
          g.projectPublicId === activeProjectId
            ? {
                ...g,
                credentials: g.credentials.filter(
                  (c) => c.publicId !== deleteId,
                ),
              }
            : g,
        ),
      );
      setDeleteId(null);
      setFeedback({ type: "ok", text: "Credential deleted." });
      router.refresh();
    });
  }

  const modalTitle =
    modalView === "add"
      ? `Add Credential${activeGroup ? ` — ${activeGroup.projectName}` : ""}`
      : modalView === "edit"
        ? `Edit Credential${activeGroup ? ` — ${activeGroup.projectName}` : ""}`
        : activeGroup
          ? `${activeGroup.projectName} — Credentials`
          : "Project Credentials";

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects or credentials..."
            className="pl-9"
          />
        </div>
        {groups.length > 0 && (
          <Button
            type="button"
            onClick={() => openAddForProject(groups[0]!.projectPublicId, true)}
          >
            <Plus className="h-4 w-4" />
            Add Credential
          </Button>
        )}
      </div>

      {/* Compact Project Cards Grid */}
      {groups.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <KeyRound className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No projects available yet
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Create a project first, then add its credentials here.
            </p>
            <Link
              href="/projects"
              className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-brand-primary px-4 text-xs font-medium text-white hover:bg-brand-hover"
            >
              Go to Projects
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      ) : filteredGroups.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-text-muted">
            No projects match &ldquo;{search}&rdquo;.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredGroups.map((g) => (
            <Card
              key={g.projectPublicId}
              className="flex flex-col justify-between hover:border-brand-primary/40 transition-colors"
            >
              <CardContent className="p-4 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FolderKanban className="h-4 w-4 text-brand-accent shrink-0" />
                      <h3 className="truncate text-sm font-semibold text-text-primary">
                        {g.projectName}
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      {g.credentials.length}{" "}
                      {g.credentials.length === 1
                        ? "credential"
                        : "credentials"}
                    </p>
                  </div>
                  <Badge tone="neutral">{g.projectStatus}</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openProjectCredentials(g.projectPublicId)}
                    className="flex-1"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    View ({g.credentials.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openAddForProject(g.projectPublicId, true)}
                    className="flex-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    title="Paste & Auto-Fill multiple credentials"
                    onClick={() => setPasteProjectId(g.projectPublicId)}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Paste
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Project Credentials / Add / Edit Modal */}
      <Modal
        open={Boolean(modalView)}
        onClose={closeModal}
        title={modalTitle}
        size={modalView === "list" ? "xl" : "lg"}
      >
        <div className="space-y-4">
          {feedback && <Notice tone={feedback.type}>{feedback.text}</Notice>}

          {/* LIST VIEW */}
          {modalView === "list" && activeGroup && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                <Link
                  href={`/projects/${activeGroup.projectPublicId}`}
                  onClick={closeModal}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-accent hover:underline"
                >
                  Open Project Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const pid = activeGroup.projectPublicId;
                      closeModal();
                      setPasteProjectId(pid);
                    }}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Paste & Auto-Fill
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      openAddForProject(activeGroup.projectPublicId, false)
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Credential
                  </Button>
                </div>
              </div>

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

              {activeGroup.credentials.length === 0 ? (
                <div className="py-8 text-center">
                  <KeyRound className="mx-auto h-8 w-8 text-text-muted" />
                  <p className="mt-2 text-sm text-text-muted">
                    No credentials added for {activeGroup.projectName} yet.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    className="mt-3"
                    onClick={() =>
                      openAddForProject(activeGroup.projectPublicId, false)
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add First Credential
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeGroup.credentials.map((cred) => (
                    <div
                      key={cred.publicId}
                      className="rounded-lg border border-border-subtle bg-bg-canvas/60 p-4 space-y-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <KeyRound className="h-4 w-4 text-brand-accent" />
                            <h4 className="text-sm font-semibold text-text-primary">
                              {cred.name}
                            </h4>
                          </div>
                          {cred.loginUrl && (
                            <a
                              href={cred.loginUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-0.5 inline-flex items-center gap-1 text-xs text-brand-accent hover:underline"
                            >
                              {cred.loginUrl}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => handleCopyAll(cred.publicId)}
                          >
                            {copiedId === cred.publicId ? (
                              <Check className="h-3.5 w-3.5 text-status-positive" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedId === cred.publicId ? "Copied" : "Copy All"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => openEditCredential(cred)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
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
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {cred.fields.map((f) => {
                          const revealed = revealedSecrets[f.publicId];
                          return (
                            <div
                              key={f.publicId}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-text-muted">
                                  {f.isSensitive && (
                                    <Lock className="h-2.5 w-2.5" />
                                  )}
                                  {f.fieldName}
                                </span>
                                <p className="mt-0.5 truncate font-mono text-text-primary">
                                  {f.isSensitive
                                    ? (revealed ?? f.maskedDisplay)
                                    : (f.plainValue ?? "—")}
                                </p>
                              </div>
                              {f.isSensitive && (
                                <button
                                  type="button"
                                  onClick={() => handleRevealField(f.publicId)}
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border-subtle text-text-muted hover:text-text-primary cursor-pointer"
                                  title={
                                    revealed !== undefined ? "Hide" : "Reveal"
                                  }
                                >
                                  {revealed !== undefined ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ADD / EDIT FORM VIEW */}
          {(modalView === "add" || modalView === "edit") && (
            <form onSubmit={handleSaveCredential} className="space-y-4">
              {modalView === "add" && openedDirectlyAsAdd && (
                <FormField label="Project" htmlFor="dir-cred-project" required>
                  <Select
                    id="dir-cred-project"
                    value={activeProjectId ?? ""}
                    onChange={(e) => setActiveProjectId(e.target.value)}
                    disabled={isPending}
                  >
                    {groups.map((g) => (
                      <option key={g.projectPublicId} value={g.projectPublicId}>
                        {g.projectName}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  label="Credential Name"
                  htmlFor="dir-cred-name"
                  info="Platform or service name (e.g. Hostinger, GitHub, Gmail)."
                  required
                >
                  <Input
                    id="dir-cred-name"
                    value={credName}
                    onChange={(e) => setCredName(e.target.value)}
                    placeholder="e.g. Hostinger, Vercel, Admin Panel"
                    required
                  />
                </FormField>
                <FormField
                  label="Login URL (optional)"
                  htmlFor="dir-cred-url"
                  info="Sign-in URL starting with http:// or https://."
                >
                  <Input
                    id="dir-cred-url"
                    type="url"
                    value={loginUrl}
                    onChange={(e) => setLoginUrl(e.target.value)}
                    placeholder="https://..."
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
                      placeholder="Field name"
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
                      placeholder={
                        field.keepExistingSecret
                          ? "Leave blank to keep existing secret"
                          : "Value"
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

              <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-4">
                {!openedDirectlyAsAdd ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setModalView("list")}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </Button>
                ) : (
                  <div />
                )}
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={closeModal}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={isPending}>
                    {modalView === "add"
                      ? "Save Credential"
                      : "Update Credential"}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Paste & Auto-Fill Multiple Credentials Modal */}
      {pasteProjectId && (
        <CredentialPasteModal
          open={Boolean(pasteProjectId)}
          onClose={() => setPasteProjectId(null)}
          projectPublicId={pasteProjectId}
          onCredentialsSaved={(created) => {
            const targetId = pasteProjectId;
            setGroups((prev) =>
              prev.map((g) =>
                g.projectPublicId === targetId
                  ? { ...g, credentials: [...created, ...g.credentials] }
                  : g,
              ),
            );
            setPasteProjectId(null);
            setActiveProjectId(targetId);
            setModalView("list");
            setFeedback({
              type: "ok",
              text: `${created.length} credential${created.length === 1 ? "" : "s"} saved from paste.`,
            });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
