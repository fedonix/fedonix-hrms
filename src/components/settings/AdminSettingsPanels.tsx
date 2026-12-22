"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Landmark, UserPlus, Users } from "lucide-react";
import type { UserRole } from "@/db/schema";
import {
  createUserAccountAction,
  toggleUserActiveAction,
  updateOpeningBalanceAction,
  updateUserRoleAction,
} from "@/server/actions/admin";
import type {
  ManagedUserDto,
  OpeningBalanceSetting,
} from "@/server/queries/foundation";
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

export function AdminSettingsPanels({
  currentUserPublicId,
  initialUsers,
  initialOpeningBalance,
}: {
  currentUserPublicId: string;
  initialUsers: ManagedUserDto[];
  initialOpeningBalance: OpeningBalanceSetting;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Create user state
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("MEMBER");
  const [userFeedback, setUserFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Opening balance state
  const [amountInr, setAmountInr] = useState(
    (initialOpeningBalance.amountPaise / 100).toFixed(2),
  );
  const [effectiveDate, setEffectiveDate] = useState(
    initialOpeningBalance.effectiveDate,
  );
  const [description, setDescription] = useState(
    initialOpeningBalance.description,
  );
  const [balanceFeedback, setBalanceFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setUserFeedback(null);
    startTransition(async () => {
      const res = await createUserAccountAction({
        username,
        displayName,
        password,
        role,
      });
      if (!res.ok) {
        setUserFeedback({ type: "error", text: res.error ?? "Failed to create account." });
        return;
      }
      setUsername("");
      setDisplayName("");
      setPassword("");
      setRole("MEMBER");
      setUserFeedback({ type: "ok", text: res.message ?? "Account created." });
      router.refresh();
    });
  }

  function handleToggleStatus(target: ManagedUserDto) {
    setUserFeedback(null);
    startTransition(async () => {
      const res = await toggleUserActiveAction({
        userPublicId: target.publicId,
        isActive: !target.isActive,
      });
      setUserFeedback({
        type: res.ok ? "ok" : "error",
        text: res.ok
          ? (res.message ?? "Status updated.")
          : (res.error ?? "Could not update status."),
      });
      if (res.ok) router.refresh();
    });
  }

  function handleRoleChange(target: ManagedUserDto, nextRole: UserRole) {
    setUserFeedback(null);
    startTransition(async () => {
      const res = await updateUserRoleAction({
        userPublicId: target.publicId,
        role: nextRole,
      });
      setUserFeedback({
        type: res.ok ? "ok" : "error",
        text: res.ok
          ? (res.message ?? "Role updated.")
          : (res.error ?? "Could not update role."),
      });
      if (res.ok) router.refresh();
    });
  }

  function handleUpdateOpeningBalance(e: FormEvent) {
    e.preventDefault();
    setBalanceFeedback(null);
    startTransition(async () => {
      const res = await updateOpeningBalanceAction({
        amountInr,
        effectiveDate,
        description,
      });
      setBalanceFeedback({
        type: res.ok ? "ok" : "error",
        text: res.ok
          ? (res.message ?? "Opening balance saved.")
          : (res.error ?? "Failed to save opening balance."),
      });
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {/* User Management */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-accent" />
            <CardTitle>Team Accounts (Super Admin Only)</CardTitle>
          </div>
          <CardDescription>
            Create or deactivate individual team accounts. Deactivating a user
            immediately revokes all active database sessions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {userFeedback && (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                userFeedback.type === "ok"
                  ? "border-status-positive/35 bg-status-positive-bg text-status-positive"
                  : "border-status-danger/35 bg-status-danger-bg text-status-danger"
              }`}
            >
              {userFeedback.text}
            </div>
          )}

          {/* Account Roster */}
          <div className="space-y-2.5">
            {initialUsers.map((u) => {
              const isSelf = u.publicId === currentUserPublicId;
              return (
                <div
                  key={u.publicId}
                  className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg-canvas/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-text-primary">
                        {u.displayName}
                      </span>
                      <span className="font-mono text-xs text-text-muted">
                        @{u.username}
                      </span>
                      <Badge tone={u.role === "SUPER_ADMIN" ? "brand" : "info"}>
                        {u.role}
                      </Badge>
                      <Badge tone={u.isActive ? "positive" : "danger"}>
                        {u.isActive ? "Active" : "Deactivated"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-text-muted">
                      Last login:{" "}
                      {u.lastLoginAt
                        ? new Date(u.lastLoginAt).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                          })
                        : "Never"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Role for ${u.username}`}
                      value={u.role}
                      disabled={isPending || isSelf}
                      onChange={(e) =>
                        handleRoleChange(u, e.target.value as UserRole)
                      }
                      className="min-h-9 rounded-lg border border-border-subtle bg-bg-input px-2.5 text-xs text-text-primary disabled:opacity-50"
                    >
                      <option value="MEMBER">MEMBER</option>
                      <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant={u.isActive ? "danger" : "secondary"}
                      disabled={isPending || isSelf}
                      onClick={() => handleToggleStatus(u)}
                    >
                      {u.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add New Member Form */}
          <form
            onSubmit={handleCreateUser}
            className="rounded-xl border border-border-subtle bg-bg-canvas/50 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <UserPlus className="h-4 w-4 text-brand-accent" />
              Create New Account
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Username" htmlFor="new-username" required>
                <Input
                  id="new-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. rahul.dev"
                  required
                />
              </FormField>
              <FormField label="Display Name" htmlFor="new-display-name" required>
                <Input
                  id="new-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  required
                />
              </FormField>
              <FormField
                label="Initial Password"
                htmlFor="new-password"
                hint="Min 12 characters with uppercase, lowercase, and number."
                required
              >
                <Input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong unique password"
                  required
                />
              </FormField>
              <FormField label="Role" htmlFor="new-role" required>
                <select
                  id="new-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full min-h-10 rounded-lg border border-border-subtle bg-bg-input px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                >
                  <option value="MEMBER">MEMBER</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                </select>
              </FormField>
            </div>

            <Button type="submit" loading={isPending}>
              Create Account
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Opening Company Cash Balance Preparation */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-brand-accent" />
            <CardTitle>Company Opening Cash Balance</CardTitle>
          </div>
          <CardDescription>
            Baseline cash-on-hand before tracking operational transactions.
            Strictly excluded from revenue and project income calculations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpdateOpeningBalance} className="space-y-4">
            {balanceFeedback && (
              <div
                role="status"
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  balanceFeedback.type === "ok"
                    ? "border-status-positive/35 bg-status-positive-bg text-status-positive"
                    : "border-status-danger/35 bg-status-danger-bg text-status-danger"
                }`}
              >
                {balanceFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Opening Balance (INR)"
                htmlFor="opening-amount"
                hint="Stored internally as exact integer paise."
                required
              >
                <Input
                  id="opening-amount"
                  value={amountInr}
                  onChange={(e) => setAmountInr(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </FormField>
              <FormField
                label="Effective Date"
                htmlFor="opening-date"
                required
              >
                <Input
                  id="opening-date"
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  required
                />
              </FormField>
            </div>

            <FormField label="Description" htmlFor="opening-description" required>
              <Input
                id="opening-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </FormField>

            <Button type="submit" loading={isPending}>
              Save Opening Balance Baseline
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
