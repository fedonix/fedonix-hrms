import { History, ShieldAlert } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import { listRecentAuditLogs } from "@/server/queries/foundation";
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

function formatUtcTimestamp(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getActionTone(action: string) {
  if (
    action.includes("FAILED") ||
    action.includes("RATE_LIMITED") ||
    action.includes("DEACTIVATED") ||
    action.includes("VOIDED") ||
    action.includes("REFUND_CREATED") ||
    action.includes("DELETED")
  ) {
    return "danger" as const;
  }
  if (
    action.includes("SUCCESS") ||
    action.includes("CREATED") ||
    action.includes("RECORDED") ||
    action.includes("UPLOADED") ||
    action.includes("RESTORED") ||
    action.includes("BOOTSTRAP")
  ) {
    return "positive" as const;
  }
  if (
    action.includes("REVEALED") ||
    action.includes("COPIED") ||
    action.includes("KEY_ROTATED")
  ) {
    return "vault" as const;
  }
  if (
    action.includes("CONTRACT") ||
    action.includes("TRANSFER") ||
    action.includes("SALARY_REVISION")
  ) {
    return "brand" as const;
  }
  if (
    action.includes("SETTING") ||
    action.includes("ROLE") ||
    action.includes("ARCHIVED") ||
    action.includes("ADJUSTED") ||
    action.includes("RECONCILED")
  ) {
    return "warning" as const;
  }
  return "info" as const;
}

export default async function AuditHistoryPage() {
  await requirePageUser();
  const logs = await listRecentAuditLogs(50);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit History"
        description="Append-only security, authentication, and governance event trail. Readable by all six FEDONIX accounts; records cannot be edited or deleted."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Audit History" },
        ]}
        badge={
          <Badge tone="brand">
            <History className="h-3 w-3" />
            Read-Only Trail
          </Badge>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Recent Audit Events</CardTitle>
          <CardDescription>
            Showing up to the 50 most recent events. Sensitive values (passwords,
            tokens, decrypted secrets) are scrubbed before storage.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-5">
          {logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <ShieldAlert className="h-8 w-8 text-text-muted" />
              <p className="mt-3 text-sm font-medium text-text-primary">
                No audit events recorded yet
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Authentication, bootstrap, user changes, and settings updates will
                appear here automatically.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-text-muted">
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Timestamp (IST)
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Actor
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Action
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        Target
                      </th>
                      <th className="px-3 py-3 font-semibold uppercase tracking-wider">
                        IP
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {logs.map((log) => (
                      <tr
                        key={log.publicId}
                        className="hover:bg-bg-elevated/40 transition-colors"
                      >
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-text-secondary tabular-nums">
                          {formatUtcTimestamp(log.createdAt)}
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-mono text-text-primary">
                            {log.actorUsername ? `@${log.actorUsername}` : "system"}
                          </span>
                          {log.actorRole && (
                            <span className="ml-2 text-[11px] text-text-muted">
                              ({log.actorRole})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={getActionTone(log.action)}>
                            {log.action}
                          </Badge>
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-3 font-mono text-text-secondary" title={`${log.entityType}${log.entityId ? `:${log.entityId}` : ""}`}>
                          {log.entityType}
                          {log.entityId ? `:${log.entityId}` : ""}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-text-muted">
                          {log.ipAddress ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="divide-y divide-border-subtle md:hidden">
                {logs.map((log) => (
                  <div key={log.publicId} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={getActionTone(log.action)}>{log.action}</Badge>
                      <span className="font-mono text-[11px] text-text-muted tabular-nums">
                        {formatUtcTimestamp(log.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary">
                      <span className="font-medium text-text-primary">
                        {log.actorUsername ? `@${log.actorUsername}` : "system"}
                      </span>
                      <span className="mx-1.5 text-text-muted">·</span>
                      <span className="font-mono">
                        {log.entityType}
                        {log.entityId ? `:${log.entityId}` : ""}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-text-muted">
                      IP: {log.ipAddress ?? "—"}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
