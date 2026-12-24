"use client";

import { useState, useTransition, type FormEvent } from "react";
import { KeyRound, ShieldCheck, UserPlus, Users } from "lucide-react";
import type { SimplifiedUserRole } from "@/db/schema/simplified";
import {
  createUserAccountAction,
  resetUserPasswordAction,
  toggleUserActiveAction,
} from "@/server/actions/admin";
import type { ManagedUserDto } from "@/server/queries/users";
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
import { PasswordInput } from "@/components/ui/PasswordInput";

export function UsersManagementClient({
  currentUserPublicId,
  initialUsers,
}: {
  currentUserPublicId: string;
  initialUsers: ManagedUserDto[];
}) {
  const [usersList, setUsersList] = useState<ManagedUserDto[]>(initialUsers);
  const [isPending, startTransition] = useTransition();

  // Add user form
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<SimplifiedUserRole>("MEMBER");

  // Password reset state
  const [resetTarget, setResetTarget] = useState<ManagedUserDto | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createUserAccountAction({
        username,
        displayName,
        password,
        role,
      });
      if (!res.ok || !res.data?.user) {
        setFeedback({
          type: "error",
          text: res.error ?? "Failed to create account.",
        });
        return;
      }
      setUsersList((prev) => [...prev, res.data!.user]);
      setUsername("");
      setDisplayName("");
      setPassword("");
      setRole("MEMBER");
      setFeedback({ type: "ok", text: res.message ?? "Account created." });
    });
  }

  function handleToggleStatus(target: ManagedUserDto) {
    setFeedback(null);
    startTransition(async () => {
      const nextActive = !target.isActive;
      const res = await toggleUserActiveAction({
        userPublicId: target.publicId,
        isActive: nextActive,
      });
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Could not update status.",
        });
        return;
      }
      setUsersList((prev) =>
        prev.map((u) =>
          u.publicId === target.publicId ? { ...u, isActive: nextActive } : u,
        ),
      );
      setFeedback({
        type: "ok",
        text: res.message ?? "Status updated.",
      });
    });
  }

  function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setFeedback(null);
    const target = resetTarget;
    startTransition(async () => {
      const res = await resetUserPasswordAction({
        userPublicId: target.publicId,
        password: resetPassword,
      });
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: res.error ?? "Password reset failed.",
        });
        return;
      }
      setResetTarget(null);
      setResetPassword("");
      setFeedback({
        type: "ok",
        text: res.message ?? "Password reset successfully.",
      });
    });
  }

  return (
    <div className="space-y-6">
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

      {resetTarget && (
        <Card className="border-brand-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-brand-accent" />
              Reset Password for {resetTarget.displayName} (@{resetTarget.username})
            </CardTitle>
            <CardDescription>
              Setting a new password immediately revokes all active sessions for
              this account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleResetPassword}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <FormField
                  label="New Password (min 12 chars, upper/lower/number)"
                  htmlFor="reset-password-input"
                  info="Use at least 12 characters with uppercase, lowercase, and a number (e.g. FedonixTeam#2026)."
                  required
                >
                  <PasswordInput
                    id="reset-password-input"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </FormField>
              </div>
              <div className="flex gap-2">
                <Button type="submit" loading={isPending}>
                  Save Password
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setResetTarget(null);
                    setResetPassword("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Users Directory */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-brand-accent" />
              Team Accounts ({usersList.length})
            </CardTitle>
            <CardDescription>
              All active users have equal operational access. Only SUPER_ADMIN
              can manage accounts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {usersList.map((u) => {
              const isSelf = u.publicId === currentUserPublicId;
              return (
                <div
                  key={u.publicId}
                  className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg-canvas/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-text-primary">
                        {u.displayName}
                      </p>
                      <span className="font-mono text-xs text-text-muted">
                        @{u.username}
                      </span>
                      {isSelf && <Badge tone="neutral">You</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={u.role === "SUPER_ADMIN" ? "brand" : "info"}>
                        <ShieldCheck className="h-3 w-3" />
                        {u.role}
                      </Badge>
                      <Badge tone={u.isActive ? "positive" : "danger"}>
                        {u.isActive ? "Active" : "Disabled"}
                      </Badge>
                      <span className="text-xs text-text-muted">
                        {u.lastLoginAt
                          ? `Last login: ${u.lastLoginAt.slice(0, 10)}`
                          : "Never logged in"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isPending}
                      onClick={() => {
                        setResetTarget(u);
                        setResetPassword("");
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset Password
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={u.isActive ? "danger" : "secondary"}
                      disabled={isPending || (isSelf && u.isActive)}
                      onClick={() => handleToggleStatus(u)}
                    >
                      {u.isActive ? "Disable" : "Enable"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Add User Form */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-brand-accent" />
              Add User
            </CardTitle>
            <CardDescription>
              Create an internal account and set its initial password securely.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateUser} className="space-y-4">
              <FormField
                label="Username"
                htmlFor="new-username"
                info="Unique lowercase login handle without spaces (e.g. rahul.k)."
                required
              >
                <Input
                  id="new-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </FormField>

              <FormField
                label="Display Name"
                htmlFor="new-display-name"
                info="Full name shown across the workspace (e.g. Rahul Kumar)."
                required
              >
                <Input
                  id="new-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </FormField>

              <FormField
                label="Initial Password (12+ chars, upper/lower/number)"
                htmlFor="new-password"
                info="Set a strong initial password with 12+ characters, uppercase, lowercase, and a number."
                required
              >
                <PasswordInput
                  id="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </FormField>

              <FormField
                label="Role"
                htmlFor="new-role"
                info="MEMBER has workspace access; SUPER_ADMIN can also manage users."
              >
                <select
                  id="new-role"
                  value={role}
                  onChange={(e) =>
                    setRole(e.target.value as SimplifiedUserRole)
                  }
                  className="h-10 w-full rounded-lg border border-border-subtle bg-bg-canvas px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                >
                  <option value="MEMBER">MEMBER</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                </select>
              </FormField>

              <Button type="submit" className="w-full" loading={isPending}>
                <UserPlus className="h-4 w-4" />
                Create User
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
