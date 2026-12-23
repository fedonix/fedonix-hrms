"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/constants/enums";
import { paiseToInputString } from "@/lib/money";
import {
  PROJECT_STATUS_LABELS,
  SUGGESTED_ASSIGNMENT_ROLES,
  SUGGESTED_PROJECT_TYPES,
} from "@/lib/validators/projects";
import {
  createProjectAction,
  updateProjectAction,
} from "@/server/actions/projects";
import type { ClientOptionDto } from "@/server/queries/clients";
import type { AssignableUserDto } from "@/server/queries/projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { FormField, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";

export interface EditableProjectData {
  publicId: string;
  projectCode: string;
  name: string;
  clientPublicId: string;
  clientCode: string;
  clientDisplayName: string;
  clientIsArchived?: boolean;
  projectType: string | null;
  description: string | null;
  websiteUrl: string | null;
  status: ProjectStatus;
  contractAmountPaise?: number;
  startDate: string | null;
  expectedDeliveryDate: string | null;
  actualCompletionDate: string | null;
  internalNotes: string | null;
}

export function ProjectFormModal({
  open,
  onClose,
  mode,
  initialProject,
  defaultClientPublicId,
  activeClients,
  assignableUsers,
  projectTypeSuggestions,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  mode: "create" | "edit";
  initialProject?: EditableProjectData | null;
  defaultClientPublicId?: string;
  activeClients: ClientOptionDto[];
  assignableUsers?: AssignableUserDto[];
  projectTypeSuggestions: string[];
  onSuccess?: (result: { publicId: string; projectCode: string }) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === "edit" && initialProject
          ? `Edit Project · ${initialProject.projectCode}`
          : "Create New Project"
      }
      description="Link the project to an active client, define timeline & flexible project type, and assign internal team members."
      size="xl"
    >
      {open && (
        <ProjectFormBody
          key={`${mode}-${initialProject?.publicId ?? defaultClientPublicId ?? "new"}`}
          onClose={onClose}
          mode={mode}
          initialProject={initialProject}
          defaultClientPublicId={defaultClientPublicId}
          activeClients={activeClients}
          assignableUsers={assignableUsers}
          projectTypeSuggestions={projectTypeSuggestions}
          onSuccess={onSuccess}
        />
      )}
    </Modal>
  );
}

function ProjectFormBody({
  onClose,
  mode,
  initialProject,
  defaultClientPublicId,
  activeClients,
  assignableUsers,
  projectTypeSuggestions,
  onSuccess,
}: {
  onClose: () => void;
  mode: "create" | "edit";
  initialProject?: EditableProjectData | null;
  defaultClientPublicId?: string;
  activeClients: ClientOptionDto[];
  assignableUsers?: AssignableUserDto[];
  projectTypeSuggestions: string[];
  onSuccess?: (result: { publicId: string; projectCode: string }) => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState(
    mode === "edit" && initialProject ? initialProject.name : "",
  );
  const [clientPublicId, setClientPublicId] = useState(
    mode === "edit" && initialProject
      ? initialProject.clientPublicId
      : (defaultClientPublicId ?? activeClients[0]?.publicId ?? ""),
  );
  const [projectType, setProjectType] = useState(
    mode === "edit" && initialProject ? (initialProject.projectType ?? "") : "",
  );
  const [status, setStatus] = useState<ProjectStatus>(
    mode === "edit" && initialProject ? initialProject.status : "INQUIRY",
  );
  const [startDate, setStartDate] = useState(
    mode === "edit" && initialProject ? (initialProject.startDate ?? "") : "",
  );
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(
    mode === "edit" && initialProject
      ? (initialProject.expectedDeliveryDate ?? "")
      : "",
  );
  const [actualCompletionDate, setActualCompletionDate] = useState(
    mode === "edit" && initialProject
      ? (initialProject.actualCompletionDate ?? "")
      : "",
  );
  const [websiteUrl, setWebsiteUrl] = useState(
    mode === "edit" && initialProject ? (initialProject.websiteUrl ?? "") : "",
  );
  const [contractAmountInr, setContractAmountInr] = useState(
    mode === "edit" &&
      initialProject &&
      typeof initialProject.contractAmountPaise === "number" &&
      initialProject.contractAmountPaise > 0
      ? paiseToInputString(initialProject.contractAmountPaise)
      : "",
  );
  const [description, setDescription] = useState(
    mode === "edit" && initialProject ? (initialProject.description ?? "") : "",
  );
  const [internalNotes, setInternalNotes] = useState(
    mode === "edit" && initialProject
      ? (initialProject.internalNotes ?? "")
      : "",
  );
  const [selectedTeam, setSelectedTeam] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const combinedProjectTypes = [
    ...projectTypeSuggestions,
    ...SUGGESTED_PROJECT_TYPES,
  ];

  // If editing a project whose linked client was later archived, include that client in options
  const clientSelectOptions: ClientOptionDto[] =
    mode === "edit" &&
    initialProject &&
    !activeClients.some((c) => c.publicId === initialProject.clientPublicId)
      ? [
          {
            publicId: initialProject.clientPublicId,
            clientCode: initialProject.clientCode,
            displayName: initialProject.clientDisplayName,
            businessName: null,
            status: "ARCHIVED",
          },
          ...activeClients,
        ]
      : activeClients;

  function toggleMember(userPublicId: string) {
    setSelectedTeam((prev) => {
      const next = { ...prev };
      if (userPublicId in next) {
        delete next[userPublicId];
      } else {
        next[userPublicId] = "";
      }
      return next;
    });
  }

  function setMemberRole(userPublicId: string, roleLabel: string) {
    setSelectedTeam((prev) => ({ ...prev, [userPublicId]: roleLabel }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    startTransition(async () => {
      const basePayload = {
        name,
        clientPublicId,
        projectType,
        status,
        contractAmountInr:
          contractAmountInr.trim() === "" ? "0" : contractAmountInr.trim(),
        startDate,
        expectedDeliveryDate,
        actualCompletionDate,
        websiteUrl,
        description,
        internalNotes,
      };

      const res =
        mode === "edit" && initialProject
          ? await updateProjectAction({
              ...basePayload,
              projectPublicId: initialProject.publicId,
            })
          : await createProjectAction({
              ...basePayload,
              assignments: Object.entries(selectedTeam).map(
                ([userPublicId, assignmentRole]) => ({
                  userPublicId,
                  assignmentRole,
                }),
              ),
            });

      if (!res.ok) {
        setError(res.error ?? "Unable to save project.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      onClose();
      router.refresh();
      if (res.data && onSuccess) {
        onSuccess({
          publicId: res.data.publicId,
          projectCode: res.data.projectCode,
        });
      }
    });
  }

  const activeUsers = (assignableUsers ?? []).filter((u) => u.isActive);

  return (
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-status-danger/35 bg-status-danger-bg px-3.5 py-2.5 text-xs text-status-danger"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="Project Name"
            htmlFor="project-name"
            required
            error={fieldErrors.name}
          >
            <Input
              id="project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kaveri Silks E-commerce Store"
              required
              maxLength={160}
            />
          </FormField>

          <FormField
            label="Client"
            htmlFor="project-client"
            required
            hint={
              clientSelectOptions.length === 0
                ? "Create an active client first before creating a project."
                : "Only active clients can be selected for new projects."
            }
            error={fieldErrors.clientPublicId}
          >
            <Select
              id="project-client"
              value={clientPublicId}
              onChange={(e) => setClientPublicId(e.target.value)}
              required
              disabled={clientSelectOptions.length === 0}
            >
              <option value="" disabled>
                Select an active client...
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
            label="Status"
            htmlFor="project-status"
            required
            error={fieldErrors.status}
          >
            <Select
              id="project-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label="Website / Staging URL"
            htmlFor="project-website"
            hint="Optional http:// or https:// URL."
            error={fieldErrors.websiteUrl}
          >
            <Input
              id="project-website"
              type="url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://example.com"
              maxLength={512}
            />
          </FormField>

          <FormField
            label="Contract Amount (INR)"
            htmlFor="project-contract-amount"
            hint="Optional agreed project value (defaults to ₹0.00; editable in Finance tab)."
            error={fieldErrors.contractAmountInr}
          >
            <Input
              id="project-contract-amount"
              inputMode="decimal"
              value={contractAmountInr}
              onChange={(e) => setContractAmountInr(e.target.value)}
              placeholder="e.g. 15000"
            />
          </FormField>
        </div>

        <FormField
          label="Project Type"
          htmlFor="project-type"
          hint="Flexible field: pick a suggestion or type any custom project type."
          error={fieldErrors.projectType}
        >
          <ComboboxInput
            id="project-type"
            value={projectType}
            onChange={setProjectType}
            suggestions={combinedProjectTypes}
            placeholder="e.g. E-commerce, Business Website, Custom SaaS Portal..."
            showQuickChips
          />
        </FormField>

        {/* Calendar Dates */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField
            label="Start Date"
            htmlFor="project-start-date"
            error={fieldErrors.startDate}
          >
            <Input
              id="project-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </FormField>

          <FormField
            label="Expected Delivery Date"
            htmlFor="project-expected-date"
            error={fieldErrors.expectedDeliveryDate}
          >
            <Input
              id="project-expected-date"
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
            />
          </FormField>

          <FormField
            label="Actual Completion Date"
            htmlFor="project-completion-date"
            hint="Auto-fills today (IST) if left blank when marking Completed."
            error={fieldErrors.actualCompletionDate}
          >
            <Input
              id="project-completion-date"
              type="date"
              value={actualCompletionDate}
              onChange={(e) => setActualCompletionDate(e.target.value)}
            />
          </FormField>
        </div>

        {/* Team Assignment Picker on Creation */}
        {mode === "create" && activeUsers.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-border-subtle bg-bg-canvas/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-brand-accent" />
                <span className="text-xs font-semibold text-text-primary">
                  Assign Internal Team Members
                </span>
              </div>
              <span className="text-[11px] text-text-muted">
                Operational ownership only (does not restrict access)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeUsers.map((member) => {
                const isChecked = member.publicId in selectedTeam;
                return (
                  <div
                    key={member.publicId}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      isChecked
                        ? "border-brand-primary/50 bg-brand-muted/40"
                        : "border-border-subtle bg-bg-surface/60"
                    }`}
                  >
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleMember(member.publicId)}
                        className="h-4 w-4 rounded border-border-strong bg-bg-input accent-brand-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-text-primary">
                          {member.displayName}
                        </p>
                        <p className="font-mono text-[10px] text-text-muted">
                          @{member.username}
                        </p>
                      </div>
                    </label>
                    {isChecked && (
                      <div className="mt-2 pl-6">
                        <ComboboxInput
                          value={selectedTeam[member.publicId] ?? ""}
                          onChange={(val) => setMemberRole(member.publicId, val)}
                          suggestions={SUGGESTED_ASSIGNMENT_ROLES}
                          placeholder="Optional role (e.g. Lead, Developer)"
                          maxLength={80}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <FormField
          label="Project Description"
          htmlFor="project-description"
          hint="Scope, deliverables, and key project summary."
          error={fieldErrors.description}
        >
          <Textarea
            id="project-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe project deliverables, tech scope, or milestones..."
            maxLength={10000}
          />
        </FormField>

        <FormField
          label="Internal Notes"
          htmlFor="project-internal-notes"
          hint="Strictly internal team notes — never exposed in future client handover or portfolio exports."
          error={fieldErrors.internalNotes}
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Badge tone="warning">INTERNAL ONLY</Badge>
            </div>
            <Textarea
              id="project-internal-notes"
              rows={3}
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              placeholder="Internal coordination notes, blockers, or technical remarks..."
              maxLength={10000}
            />
          </div>
        </FormField>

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
            {mode === "edit" ? "Save Project Changes" : "Create Project"}
          </Button>
        </div>
      </form>
  );
}
