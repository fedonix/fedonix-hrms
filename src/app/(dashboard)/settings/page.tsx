import { Lock, ShieldCheck } from "lucide-react";
import { formatPaiseToInr } from "@/lib/money";
import { requirePageUser } from "@/server/auth/guards";
import { getCompanyCashPosition } from "@/server/queries/company-finance";
import {
  getFoundationSystemStatus,
  listManagedUsers,
} from "@/server/queries/foundation";
import { AdminSettingsPanels } from "@/components/settings/AdminSettingsPanels";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser();
  const isSuperAdmin = user.role === "SUPER_ADMIN";

  const [cashSummary, systemStatus, managedUsers] = await Promise.all([
    getCompanyCashPosition(),
    getFoundationSystemStatus(),
    isSuperAdmin ? listManagedUsers() : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Governance"
        description={
          isSuperAdmin
            ? "Manage internal team accounts, opening cash balance configuration, and security policies."
            : "View your account details and active company security policies. Account and system configuration require Super Admin privileges."
        }
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Settings" },
        ]}
        badge={
          <Badge tone={isSuperAdmin ? "brand" : "info"}>
            <ShieldCheck className="h-3 w-3" />
            {user.role}
          </Badge>
        }
      />

      {/* Profile & Security Policy Summary (Visible to all 6 accounts) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your Account</CardTitle>
            <CardDescription>
              Individual FEDONIX login identity used for all audit logs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <span className="shrink-0 text-text-muted">Display Name</span>
              <span className="truncate font-medium text-text-primary text-right">
                {user.displayName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <span className="shrink-0 text-text-muted">Username</span>
              <span className="truncate font-mono text-text-primary text-right">
                @{user.username}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <span className="shrink-0 text-text-muted">Role</span>
              <Badge tone={isSuperAdmin ? "brand" : "info"}>{user.role}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="shrink-0 text-text-muted">Session Expiry</span>
              <span className="font-mono text-xs text-text-secondary text-right tabular-nums">
                {user.sessionExpiresAt.toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Security & Integration Policy</CardTitle>
            <CardDescription>
              Active Phase 1 platform guardrails enforced server-side.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <span className="text-text-muted">Authentication Mode</span>
              <span className="font-medium text-text-primary">
                Username + Password Only
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <span className="text-text-muted">Password Hashing</span>
              <span className="font-mono text-text-primary">Argon2id</span>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <span className="text-text-muted">Public Registration / 2FA</span>
              <span className="text-text-primary">Disabled</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">Cloudinary Direct Upload</span>
              <Badge
                tone={systemStatus.cloudinaryConfigured ? "positive" : "neutral"}
              >
                {systemStatus.cloudinaryConfigured
                  ? "Configured"
                  : "Not Configured"}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Super Admin Only Governance Controls */}
      {isSuperAdmin ? (
        <AdminSettingsPanels
          currentUserPublicId={user.publicId}
          initialUsers={managedUsers}
          consolidatedOpeningBalancePaise={
            cashSummary.cashPosition.openingBalancePaise
          }
          hasOpeningBalanceConfigured={
            cashSummary.hasAnyOpeningBalanceConfigured
          }
        />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-text-muted">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-text-primary">
                  Super Admin User Governance Restricted
                </h2>
                <p className="mt-1 text-xs text-text-muted">
                  User provisioning, account deactivation, and role changes can
                  only be modified by the Super Admin account. All operational
                  finance controls — including opening balances (currently{" "}
                  <span className="font-mono text-text-secondary">
                    {cashSummary.hasAnyOpeningBalanceConfigured
                      ? formatPaiseToInr(
                          cashSummary.cashPosition.openingBalancePaise,
                        )
                      : "not yet configured"}
                  </span>
                  ), accounts, expenses, and salaries — are accessible to all
                  six active team members.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
