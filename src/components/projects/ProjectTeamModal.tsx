"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Trash2 } from "lucide-react";
import { SUGGESTED_ASSIGNMENT_ROLES } from "@/lib/validators/projects";
import { updateProjectTeamAction } from "@/server/actions/projects";
import type {
  AssignableUserDto,
  AssignedTeamMemberDto,
} from "@/server/queries/projects";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ComboboxInput } from "@/components/ui/ComboboxInput";
import { Modal } from "@/components/ui/Modal";

export function ProjectTeamModal({
  open,
  onClose,
  projectPublicId,
  projectCode,
  currentAssignees,
  allUsers,
}: {
  open: boolean;
  onClose: () => void;
  projectPublicId: string;
  projectCode: string;
  currentAssignees: AssignedTeamMemberDto[];
  allUsers: AssignableUserDto[];
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Manage Assigned Team · ${projectCode}`}
      description="Assign active internal team members and optional operational role labels. Assignments track ownership and workload without restricting visibility."
      size="lg"
    >
      {open && (
        <ProjectTeamFormBody
          key={projectPublicId}
          onClose={onClose}
          projectPublicId={projectPublicId}
          currentAssignees={currentAssignees}
          allUsers={allUsers}
        />
      )}
    </Modal>
  );
}

function ProjectTeamFormBody({
  onClose,
  projectPublicId,
  currentAssignees,
  allUsers,
}: {
  onClose: () => void;
  projectPublicId: string;
  currentAssignees: AssignedTeamMemberDto[];
  allUsers: AssignableUserDto[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const member of currentAssignees) {
      initial[member.userPublicId] = member.assignmentRole ?? "";
    }
    return initial;
  });
  const [error, setError] = useState<string | null>(null);

  const activeUsers = allUsers.filter((u) => u.isActive);
  const historicalDeactivated = currentAssignees.filter(
    (m) => !m.isActive && m.userPublicId in selected,
  );

  function toggleActiveMember(userPublicId: string) {
    setSelected((prev) => {
      const next = { ...prev };
      if (userPublicId in next) {
        delete next[userPublicId];
      } else {
        next[userPublicId] = "";
      }
      return next;
    });
  }

  function removeHistoricalMember(userPublicId: string) {
    setSelected((prev) => {
      const next = { ...prev };
      delete next[userPublicId];
      return next;
    });
  }

  function updateRole(userPublicId: string, roleLabel: string) {
    setSelected((prev) => ({ ...prev, [userPublicId]: roleLabel }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    startTransition(async () => {
      const res = await updateProjectTeamAction({
        projectPublicId,
        assignments: Object.entries(selected).map(
          ([userPublicId, assignmentRole]) => ({
            userPublicId,
            assignmentRole,
          }),
        ),
      });

      if (!res.ok) {
        setError(res.error ?? "Unable to update team assignments.");
        return;
      }

      onClose();
      router.refresh();
    });
  }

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

        {/* Active Team Members */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Active FEDONIX Team ({activeUsers.length})
          </p>
          <div className="space-y-2">
            {activeUsers.map((user) => {
              const isAssigned = user.publicId in selected;
              return (
                <div
                  key={user.publicId}
                  className={`rounded-xl border p-3 transition-colors ${
                    isAssigned
                      ? "border-brand-primary/50 bg-brand-muted/35"
                      : "border-border-subtle bg-bg-canvas/50"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isAssigned}
                        onChange={() => toggleActiveMember(user.publicId)}
                        className="h-4 w-4 rounded border-border-strong bg-bg-input accent-brand-primary"
                      />
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg-elevated text-xs font-bold text-brand-accent">
                        {user.displayName.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-text-primary">
                            {user.displayName}
                          </span>
                          <Badge
                            tone={user.role === "SUPER_ADMIN" ? "brand" : "info"}
                          >
                            {user.role}
                          </Badge>
                        </div>
                        <p className="font-mono text-[11px] text-text-muted">
                          @{user.username}
                        </p>
                      </div>
                    </label>

                    {isAssigned && (
                      <div className="sm:w-56">
                        <ComboboxInput
                          value={selected[user.publicId] ?? ""}
                          onChange={(val) => updateRole(user.publicId, val)}
                          suggestions={SUGGESTED_ASSIGNMENT_ROLES}
                          placeholder="Role (e.g. Lead, Developer)"
                          maxLength={80}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Historical Deactivated Assignees */}
        {historicalDeactivated.length > 0 && (
          <div className="space-y-2.5 border-t border-border-subtle pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-status-warning">
              <AlertTriangle className="h-3.5 w-3.5" />
              Historical Assignments (Deactivated Accounts)
            </div>
            <p className="text-xs text-text-muted">
              Deactivated members cannot be newly assigned, but historical
              assignments are preserved until explicitly removed.
            </p>
            <div className="space-y-2">
              {historicalDeactivated.map((member) => (
                <div
                  key={member.userPublicId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-status-warning/30 bg-status-warning-bg/50 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-text-primary">
                        {member.displayName}
                      </span>
                      <span className="font-mono text-[11px] text-text-muted">
                        @{member.username}
                      </span>
                      <Badge tone="warning">Deactivated</Badge>
                      {member.assignmentRole && (
                        <Badge tone="neutral">{member.assignmentRole}</Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    onClick={() => removeHistoricalMember(member.userPublicId)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </Button>
                </div>
              ))}
            </div>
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
            Save Team Assignments
          </Button>
        </div>
      </form>
  );
}
