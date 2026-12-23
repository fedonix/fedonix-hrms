"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from "lucide-react";
import {
  CREDENTIAL_FIELD_TYPES,
  type CredentialFieldType,
} from "@/lib/constants/enums";
import {
  CREDENTIAL_FIELD_TYPE_LABELS,
  SUGGESTED_CREDENTIAL_CATEGORIES,
  SUGGESTED_CREDENTIAL_PLATFORMS,
  type SecretEditMode,
} from "@/lib/validators/credentials";
import {
  createCredentialAction,
  updateCredentialAction,
} from "@/server/actions/credentials";
import type { ClientOptionDto } from "@/server/queries/clients";
import type {
  CredentialDetailDto,
  ProjectOptionForCredentialDto,
} from "@/server/queries/credentials";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

interface CustomFieldDraft {
  localKey: string;
  publicId: string | null;
  label: string;
  fieldType: CredentialFieldType;
  isEncrypted: boolean;
  includeInHandover: boolean;
  valueMode: "KEEP_EXISTING" | "REPLACE";
  value: string;
}

export function CredentialFormModal({
  open,
  onClose,
  mode,
  initialCredential,
  defaultClientPublicId,
  defaultProjectPublicId,
  lockProjectScope = false,
  activeClients,
  projectOptions,
  platformSuggestions,
  categorySuggestions,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  initialCredential?: CredentialDetailDto | null;
  defaultClientPublicId?: string;
  defaultProjectPublicId?: string;
  lockProjectScope?: boolean;
  activeClients: ClientOptionDto[];
  projectOptions: ProjectOptionForCredentialDto[];
  platformSuggestions: string[];
  categorySuggestions: string[];
  onSuccess?: (result: { publicId: string; credentialCode: string }) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === "edit" && initialCredential
          ? `Edit Credential · ${initialCredential.credentialCode}`
          : "Add Credential to Vault"
      }
      description="Passwords, recovery details, internal notes, and SECRET custom fields are encrypted server-side with AES-256-GCM envelope encryption."
      size="xl"
    >
      {open && (
        <CredentialFormBody
          key={`${mode}-${initialCredential?.publicId ?? "new"}-${initialCredential?.recordVersion ?? 0}-${defaultClientPublicId ?? ""}-${defaultProjectPublicId ?? ""}`}
          onClose={onClose}
          mode={mode}
          initialCredential={initialCredential}
          defaultClientPublicId={defaultClientPublicId}
          defaultProjectPublicId={defaultProjectPublicId}
          lockProjectScope={lockProjectScope}
          activeClients={activeClients}
          projectOptions={projectOptions}
          platformSuggestions={platformSuggestions}
          categorySuggestions={categorySuggestions}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function StandardProtectedEditor({
  label,
  hint,
  exists,
  mode,
  onModeChange,
  value,
  onValueChange,
  inputType = "text",
  multiline = false,
  placeholder,
  error,
}: {
  label: string;
  hint?: string;
  exists: boolean;
  mode: SecretEditMode;
  onModeChange: (m: SecretEditMode) => void;
  value: string;
  onValueChange: (v: string) => void;
  inputType?: string;
  multiline?: boolean;
  placeholder?: string;
  error?: string;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-canvas/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-text-secondary">
            {label}
          </span>
          <Badge tone="vault">
            <Lock className="h-2.5 w-2.5" />
            Encrypted
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          {exists && (
            <button
              type="button"
              onClick={() => onModeChange("KEEP_EXISTING")}
              className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                mode === "KEEP_EXISTING"
                  ? "bg-brand-primary text-white"
                  : "bg-bg-elevated text-text-muted hover:text-text-primary"
              }`}
            >
              Keep Stored
            </button>
          )}
          <button
            type="button"
            onClick={() => onModeChange("REPLACE")}
            className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
              mode === "REPLACE"
                ? "bg-brand-primary text-white"
                : "bg-bg-elevated text-text-muted hover:text-text-primary"
            }`}
          >
            {exists ? "Replace" : "Set Value"}
          </button>
          {exists && (
            <button
              type="button"
              onClick={() => {
                onModeChange("CLEAR");
                onValueChange("");
              }}
              className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                mode === "CLEAR"
                  ? "bg-status-danger text-white"
                  : "bg-bg-elevated text-text-muted hover:text-status-danger"
              }`}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {hint && <p className="text-[11px] text-text-muted">{hint}</p>}

      {mode === "KEEP_EXISTING" && (
        <p className="font-mono text-xs text-text-muted">
          {exists
            ? "•••••••••••• (Existing encrypted value will remain untouched)"
            : "Not set"}
        </p>
      )}
      {mode === "CLEAR" && (
        <p className="text-xs text-status-danger">
          Existing encrypted value will be removed on save.
        </p>
      )}
      {mode === "REPLACE" &&
        (multiline ? (
          <Textarea
            rows={3}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            placeholder={placeholder}
          />
        ) : (
          <Input
            type={inputType}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            placeholder={placeholder}
            autoComplete="new-password"
          />
        ))}

      {error && (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function CredentialFormBody({
  onClose,
  mode,
  initialCredential,
  defaultClientPublicId,
  defaultProjectPublicId,
  lockProjectScope,
  activeClients,
  projectOptions,
  platformSuggestions,
  categorySuggestions,
  onSuccess,
}: {
  onClose: () => void;
  mode: "create" | "edit";
  initialCredential?: CredentialDetailDto | null;
  defaultClientPublicId?: string;
  defaultProjectPublicId?: string;
  lockProjectScope: boolean;
  activeClients: ClientOptionDto[];
  projectOptions: ProjectOptionForCredentialDto[];
  platformSuggestions: string[];
  categorySuggestions: string[];
  onSuccess?: (result: { publicId: string; credentialCode: string }) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const isEdit = mode === "edit" && Boolean(initialCredential);

  const [clientPublicId, setClientPublicId] = useState(
    isEdit && initialCredential
      ? initialCredential.client.publicId
      : (defaultClientPublicId ?? activeClients[0]?.publicId ?? ""),
  );
  const [projectPublicId, setProjectPublicId] = useState(
    isEdit && initialCredential
      ? (initialCredential.project?.publicId ?? "")
      : (defaultProjectPublicId ?? ""),
  );
  const [name, setName] = useState(
    isEdit && initialCredential ? initialCredential.name : "",
  );
  const [platform, setPlatform] = useState(
    isEdit && initialCredential ? initialCredential.platform : "",
  );
  const [category, setCategory] = useState(
    isEdit && initialCredential ? (initialCredential.category ?? "") : "",
  );
  const [loginUrl, setLoginUrl] = useState(
    isEdit && initialCredential ? (initialCredential.loginUrl ?? "") : "",
  );
  const [username, setUsername] = useState(
    isEdit && initialCredential ? (initialCredential.username ?? "") : "",
  );
  const [email, setEmail] = useState(
    isEdit && initialCredential ? (initialCredential.email ?? "") : "",
  );
  const [accountId, setAccountId] = useState(
    isEdit && initialCredential ? (initialCredential.accountId ?? "") : "",
  );
  const [handoverEligible, setHandoverEligible] = useState(
    isEdit && initialCredential ? initialCredential.handoverEligible : false,
  );
  const [passwordIncludeInHandover, setPasswordIncludeInHandover] = useState(
    isEdit && initialCredential?.standardProtected.password
      ? initialCredential.standardProtected.password.includeInHandover
      : false,
  );

  // Standard protected fields
  const [password, setPassword] = useState("");
  const [passwordMode, setPasswordMode] = useState<SecretEditMode>("KEEP_EXISTING");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryEmailMode, setRecoveryEmailMode] =
    useState<SecretEditMode>("KEEP_EXISTING");
  const [recoveryPhone, setRecoveryPhone] = useState("");
  const [recoveryPhoneMode, setRecoveryPhoneMode] =
    useState<SecretEditMode>("KEEP_EXISTING");
  const [notes, setNotes] = useState("");
  const [notesMode, setNotesMode] = useState<SecretEditMode>("KEEP_EXISTING");

  // Dynamic custom fields
  const [customFields, setCustomFields] = useState<CustomFieldDraft[]>(() => {
    if (isEdit && initialCredential) {
      return initialCredential.customFields.map((cf, idx) => ({
        localKey: `${cf.publicId}-${idx}`,
        publicId: cf.publicId,
        label: cf.label,
        fieldType: cf.fieldType,
        isEncrypted: cf.isEncrypted,
        includeInHandover: cf.includeInHandover,
        valueMode: cf.isEncrypted ? "KEEP_EXISTING" : "REPLACE",
        value: cf.isEncrypted ? "" : (cf.plainValue ?? ""),
      }));
    }
    return [];
  });

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Include current client in dropdown if editing a credential whose client was later archived
  const clientSelectOptions: ClientOptionDto[] =
    isEdit &&
    initialCredential &&
    !activeClients.some(
      (c) => c.publicId === initialCredential.client.publicId,
    )
      ? [
          {
            publicId: initialCredential.client.publicId,
            clientCode: initialCredential.client.clientCode,
            displayName: initialCredential.client.displayName,
            businessName: initialCredential.client.businessName,
            status: initialCredential.client.status,
          },
          ...activeClients,
        ]
      : activeClients;

  // Strictly scope selectable projects to the currently selected client
  const filteredProjects = projectOptions.filter(
    (p) => p.clientPublicId === clientPublicId,
  );

  const combinedPlatforms = [
    ...platformSuggestions,
    ...SUGGESTED_CREDENTIAL_PLATFORMS,
  ];
  const combinedCategories = [
    ...categorySuggestions,
    ...SUGGESTED_CREDENTIAL_CATEGORIES,
  ];

  function handleClientChange(nextClientId: string) {
    setClientPublicId(nextClientId);
    // Clear selected project if it no longer belongs to the chosen client
    const stillValid = projectOptions.some(
      (p) =>
        p.publicId === projectPublicId && p.clientPublicId === nextClientId,
    );
    if (!stillValid) {
      setProjectPublicId("");
    }
  }

  function addCustomField(preset?: {
    label: string;
    fieldType: CredentialFieldType;
  }) {
    setCustomFields((prev) => [
      ...prev,
      {
        localKey: `new-${Date.now()}-${prev.length}`,
        publicId: null,
        label: preset?.label ?? "",
        fieldType: preset?.fieldType ?? "TEXT",
        isEncrypted: preset?.fieldType === "SECRET",
        includeInHandover: false,
        valueMode: "REPLACE",
        value: "",
      },
    ]);
  }

  function updateCustomField(
    localKey: string,
    patch: Partial<CustomFieldDraft>,
  ) {
    setCustomFields((prev) =>
      prev.map((item) => {
        if (item.localKey !== localKey) return item;
        const merged = { ...item, ...patch };
        if (merged.fieldType === "SECRET") {
          merged.isEncrypted = true;
        }
        return merged;
      }),
    );
  }

  function removeCustomField(localKey: string) {
    setCustomFields((prev) => prev.filter((item) => item.localKey !== localKey));
  }

  function moveCustomField(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= customFields.length) return;
    setCustomFields((prev) => {
      const copy = [...prev];
      const temp = copy[index]!;
      copy[index] = copy[targetIndex]!;
      copy[targetIndex] = temp;
      return copy;
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const commonMeta = {
        clientPublicId,
        projectPublicId: projectPublicId || null,
        name,
        platform,
        category,
        loginUrl,
        username,
        email,
        accountId,
        handoverEligible,
        passwordIncludeInHandover,
      };

      const res =
        isEdit && initialCredential
          ? await updateCredentialAction({
              ...commonMeta,
              credentialPublicId: initialCredential.publicId,
              expectedRecordVersion: initialCredential.recordVersion,
              password: {
                mode: passwordMode,
                value: passwordMode === "REPLACE" ? password : null,
              },
              recoveryEmail: {
                mode: recoveryEmailMode,
                value: recoveryEmailMode === "REPLACE" ? recoveryEmail : null,
              },
              recoveryPhone: {
                mode: recoveryPhoneMode,
                value: recoveryPhoneMode === "REPLACE" ? recoveryPhone : null,
              },
              notes: {
                mode: notesMode,
                value: notesMode === "REPLACE" ? notes : null,
              },
              customFields: customFields.map((cf) => ({
                publicId: cf.publicId,
                label: cf.label,
                fieldType: cf.fieldType,
                isEncrypted: cf.fieldType === "SECRET" ? true : cf.isEncrypted,
                includeInHandover: cf.includeInHandover,
                valueMode: cf.publicId ? cf.valueMode : "REPLACE",
                value:
                  !cf.publicId || cf.valueMode === "REPLACE" ? cf.value : null,
              })),
            })
          : await createCredentialAction({
              ...commonMeta,
              password,
              recoveryEmail,
              recoveryPhone,
              notes,
              customFields: customFields.map((cf) => ({
                label: cf.label,
                fieldType: cf.fieldType,
                isEncrypted: cf.fieldType === "SECRET" ? true : cf.isEncrypted,
                includeInHandover: cf.includeInHandover,
                value: cf.value,
              })),
            });

      if (!res.ok) {
        setError(res.error ?? "Unable to save credential.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      onClose();
      router.refresh();
      if (res.data && onSuccess) {
        onSuccess({
          publicId: res.data.publicId,
          credentialCode: res.data.credentialCode,
        });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
        >
          {error}
        </div>
      )}

      {/* Client & Optional Project Ownership */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Client"
          htmlFor="cred-client"
          required
          error={fieldErrors.clientPublicId}
        >
          <Select
            id="cred-client"
            value={clientPublicId}
            onChange={(e) => handleClientChange(e.target.value)}
            required
            disabled={lockProjectScope || clientSelectOptions.length === 0}
          >
            <option value="" disabled>
              Select client...
            </option>
            {clientSelectOptions.map((c) => (
              <option key={c.publicId} value={c.publicId}>
                {c.clientCode} — {c.displayName}
                {c.status === "ARCHIVED" ? " (Archived)" : ""}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label="Project (Optional)"
          htmlFor="cred-project"
          hint="Leave unassigned for client-wide accounts (domain, email, hosting)."
          error={fieldErrors.projectPublicId}
        >
          <Select
            id="cred-project"
            value={projectPublicId}
            onChange={(e) => setProjectPublicId(e.target.value)}
            disabled={lockProjectScope || !clientPublicId}
          >
            <option value="">Client-Level (No Specific Project)</option>
            {filteredProjects.map((p) => (
              <option key={p.publicId} value={p.publicId}>
                {p.projectCode} — {p.name}
                {p.isArchived ? " (Archived)" : ""}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      {/* Platform & Non-Secret Identifiers */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Credential Name"
          htmlFor="cred-name"
          required
          error={fieldErrors.name}
        >
          <Input
            id="cred-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Production Hostinger Panel, Razorpay Live API"
            required
            maxLength={160}
          />
        </FormField>

        <FormField
          label="Platform / Provider"
          htmlFor="cred-platform"
          required
          error={fieldErrors.platform}
        >
          <ComboboxInput
            id="cred-platform"
            value={platform}
            onChange={setPlatform}
            suggestions={combinedPlatforms}
            placeholder="e.g. Hostinger, GoDaddy, WordPress, Stripe"
            maxLength={120}
          />
        </FormField>

        <FormField
          label="Category"
          htmlFor="cred-category"
          error={fieldErrors.category}
        >
          <ComboboxInput
            id="cred-category"
            value={category}
            onChange={setCategory}
            suggestions={combinedCategories}
            placeholder="e.g. Hosting, Domain Registrar, API Keys"
            maxLength={80}
          />
        </FormField>

        <FormField
          label="Login URL"
          htmlFor="cred-login-url"
          hint="Optional http:// or https:// login portal."
          error={fieldErrors.loginUrl}
        >
          <Input
            id="cred-login-url"
            type="url"
            value={loginUrl}
            onChange={(e) => setLoginUrl(e.target.value)}
            placeholder="https://hpanel.hostinger.com"
            maxLength={512}
          />
        </FormField>

        <FormField
          label="Username"
          htmlFor="cred-username"
          error={fieldErrors.username}
        >
          <Input
            id="cred-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Optional login username"
            maxLength={191}
          />
        </FormField>

        <FormField
          label="Login Email"
          htmlFor="cred-email"
          error={fieldErrors.email}
        >
          <Input
            id="cred-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Optional account email"
            maxLength={191}
          />
        </FormField>

        <FormField
          label="Account / Customer ID"
          htmlFor="cred-account-id"
          error={fieldErrors.accountId}
        >
          <Input
            id="cred-account-id"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            placeholder="Optional registrar/cloud account ID"
            maxLength={160}
          />
        </FormField>
      </div>

      {/* Standard Encrypted Fields */}
      <div className="space-y-3 rounded-xl border border-brand-primary/30 bg-brand-muted/15 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-status-vault" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-primary">
              Encrypted Protected Fields (Optional)
            </h3>
          </div>
          <span className="text-[11px] text-text-muted">
            Always encrypted with AES-256-GCM before saving
          </span>
        </div>

        {isEdit && initialCredential ? (
          <div className="space-y-3">
            <StandardProtectedEditor
              label="Password"
              exists={Boolean(initialCredential.standardProtected.password)}
              mode={passwordMode}
              onModeChange={setPasswordMode}
              value={password}
              onValueChange={setPassword}
              inputType="password"
              placeholder="Enter new password"
              error={fieldErrors.password}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StandardProtectedEditor
                label="Recovery Email"
                hint="Excluded from future default client handovers."
                exists={Boolean(
                  initialCredential.standardProtected.recoveryEmail,
                )}
                mode={recoveryEmailMode}
                onModeChange={setRecoveryEmailMode}
                value={recoveryEmail}
                onValueChange={setRecoveryEmail}
                inputType="email"
                placeholder="recovery@example.com"
                error={fieldErrors.recoveryEmail}
              />
              <StandardProtectedEditor
                label="Recovery Phone"
                hint="Excluded from future default client handovers."
                exists={Boolean(
                  initialCredential.standardProtected.recoveryPhone,
                )}
                mode={recoveryPhoneMode}
                onModeChange={setRecoveryPhoneMode}
                value={recoveryPhone}
                onValueChange={setRecoveryPhone}
                inputType="tel"
                placeholder="+91 98765 43210"
                error={fieldErrors.recoveryPhone}
              />
            </div>
            <StandardProtectedEditor
              label="Internal Notes"
              hint="INTERNAL ONLY — Encrypted at rest and excluded from future handovers."
              exists={Boolean(initialCredential.standardProtected.notes)}
              mode={notesMode}
              onModeChange={setNotesMode}
              value={notes}
              onValueChange={setNotes}
              multiline
              placeholder="Sensitive operational remarks, security hints, or backup context..."
              error={fieldErrors.notes}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <FormField
              label="Password"
              htmlFor="cred-password"
              hint="Optional — leave blank for API-key-only or token-based platforms."
              error={fieldErrors.password}
            >
              <Input
                id="cred-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password (encrypted server-side)"
                autoComplete="new-password"
              />
            </FormField>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Recovery Email"
                htmlFor="cred-rec-email"
                hint="Encrypted · Excluded from default handovers."
                error={fieldErrors.recoveryEmail}
              >
                <Input
                  id="cred-rec-email"
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="recovery@example.com"
                />
              </FormField>
              <FormField
                label="Recovery Phone"
                htmlFor="cred-rec-phone"
                hint="Encrypted · Excluded from default handovers."
                error={fieldErrors.recoveryPhone}
              >
                <Input
                  id="cred-rec-phone"
                  type="tel"
                  value={recoveryPhone}
                  onChange={(e) => setRecoveryPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </FormField>
            </div>

            <FormField
              label="Internal Notes"
              htmlFor="cred-notes"
              hint="Encrypted · INTERNAL ONLY · Excluded from future client handovers."
              error={fieldErrors.notes}
            >
              <Textarea
                id="cred-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional internal notes or account context..."
              />
            </FormField>
          </div>
        )}
      </div>

      {/* Dynamic Custom Fields Builder */}
      <div className="space-y-3 rounded-xl border border-border-subtle bg-bg-canvas/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-primary">
              Custom Platform Fields ({customFields.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-text-muted">
              Add API keys, secrets, DB host/port, FTP/SSH logins, tokens, or
              license keys. Secret-type fields are always encrypted.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => addCustomField()}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Custom Field
          </Button>
        </div>

        {/* Quick Preset Chips */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: "API Key", fieldType: "SECRET" as const },
            { label: "API Secret", fieldType: "SECRET" as const },
            { label: "Access Token", fieldType: "SECRET" as const },
            { label: "Database Host", fieldType: "TEXT" as const },
            { label: "Database Name", fieldType: "TEXT" as const },
            { label: "Port", fieldType: "NUMBER" as const },
            { label: "FTP Username", fieldType: "TEXT" as const },
            { label: "SSH Host", fieldType: "TEXT" as const },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => addCustomField(preset)}
              className="rounded-full border border-border-subtle bg-bg-elevated/70 px-2.5 py-0.5 text-[11px] text-text-muted transition-colors hover:border-brand-primary/50 hover:text-text-primary cursor-pointer"
            >
              + {preset.label}
            </button>
          ))}
        </div>

        {customFields.length > 0 && (
          <div className="space-y-3 pt-1">
            {customFields.map((cf, index) => {
              const isExistingEncrypted =
                Boolean(cf.publicId) &&
                cf.isEncrypted &&
                cf.valueMode === "KEEP_EXISTING";
              return (
                <div
                  key={cf.localKey}
                  className="space-y-3 rounded-lg border border-border-subtle bg-bg-surface/80 p-3.5"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <Input
                        aria-label="Custom field label"
                        value={cf.label}
                        onChange={(e) =>
                          updateCustomField(cf.localKey, {
                            label: e.target.value,
                          })
                        }
                        placeholder="Field label (e.g. API Secret)"
                        required
                        maxLength={120}
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <Select
                        aria-label="Custom field type"
                        value={cf.fieldType}
                        onChange={(e) => {
                          const nextType = e.target
                            .value as CredentialFieldType;
                          updateCustomField(cf.localKey, {
                            fieldType: nextType,
                            isEncrypted:
                              nextType === "SECRET" ? true : cf.isEncrypted,
                          });
                        }}
                      >
                        {CREDENTIAL_FIELD_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {CREDENTIAL_FIELD_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex items-center justify-end gap-1 sm:col-span-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={index === 0}
                        onClick={() => moveCustomField(index, -1)}
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={index === customFields.length - 1}
                        onClick={() => moveCustomField(index, 1)}
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => removeCustomField(cf.localKey)}
                        title="Remove field"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {isExistingEncrypted ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-canvas/50 px-3 py-2">
                      <span className="font-mono text-xs text-text-muted">
                        •••••••••••• (Stored & encrypted — untouched)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateCustomField(cf.localKey, {
                            valueMode: "REPLACE",
                            value: "",
                          })
                        }
                        className="text-xs font-medium text-brand-accent hover:underline cursor-pointer"
                      >
                        Replace value
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Input
                        aria-label={`Value for ${cf.label || "custom field"}`}
                        type={
                          cf.fieldType === "SECRET" || cf.isEncrypted
                            ? "password"
                            : "text"
                        }
                        value={cf.value}
                        onChange={(e) =>
                          updateCustomField(cf.localKey, {
                            value: e.target.value,
                            valueMode: "REPLACE",
                          })
                        }
                        placeholder={
                          cf.fieldType === "SECRET"
                            ? "Enter secret value (encrypted server-side)"
                            : "Enter value"
                        }
                        required
                        autoComplete="new-password"
                      />
                      {Boolean(cf.publicId) && cf.isEncrypted && (
                        <button
                          type="button"
                          onClick={() =>
                            updateCustomField(cf.localKey, {
                              valueMode: "KEEP_EXISTING",
                              value: "",
                            })
                          }
                          className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
                        >
                          Cancel replace (keep stored value)
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted">
                    {cf.fieldType === "SECRET" ? (
                      <Badge tone="vault">
                        <Lock className="h-2.5 w-2.5" />
                        Always Encrypted
                      </Badge>
                    ) : (
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cf.isEncrypted}
                          onChange={(e) =>
                            updateCustomField(cf.localKey, {
                              isEncrypted: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-brand-primary"
                        />
                        <span>Encrypt this field</span>
                      </label>
                    )}

                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cf.includeInHandover}
                        onChange={(e) =>
                          updateCustomField(cf.localKey, {
                            includeInHandover: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 accent-brand-primary"
                      />
                      <span>Allow in future handover</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Phase 7 Handover Readiness Opt-In */}
      <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-canvas/40 p-3.5 text-xs">
        <label className="flex items-center gap-2.5 cursor-pointer text-text-secondary">
          <input
            type="checkbox"
            checked={handoverEligible}
            onChange={(e) => setHandoverEligible(e.target.checked)}
            className="h-4 w-4 accent-brand-primary"
          />
          <span>
            Mark eligible for future Phase 7 Client Handover selection (recovery
            info & internal notes remain excluded by default)
          </span>
        </label>
        <label className="flex items-center gap-2.5 cursor-pointer text-text-muted">
          <input
            type="checkbox"
            checked={passwordIncludeInHandover}
            onChange={(e) => setPasswordIncludeInHandover(e.target.checked)}
            className="h-4 w-4 accent-brand-primary"
          />
          <span>
            Include standard password when this credential is explicitly
            selected for handover
          </span>
        </label>
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isPending}
          disabled={clientSelectOptions.length === 0}
        >
          {isEdit ? "Save Encrypted Changes" : "Save to Credential Vault"}
        </Button>
      </div>
    </form>
  );
}
