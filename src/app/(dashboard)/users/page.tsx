import Link from "next/link";
import { ShieldAlert, Users } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import { listSimplifiedManagedUsers } from "@/server/queries/users";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { UsersManagementClient } from "@/components/users/UsersManagementClient";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const user = await requirePageUser();

  if (user.role !== "SUPER_ADMIN") {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Users"
          description="Internal user governance and account management."
          breadcrumbs={[{ label: "Dashboard", href: "/" }, { label: "Users" }]}
        />
        <Card>
          <CardContent className="py-10 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-status-danger" />
            <h2 className="mt-3 text-base font-semibold text-text-primary">
              Super Admin Access Required
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              Only the SUPER_ADMIN account can view or manage user accounts.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-border-subtle bg-bg-elevated px-4 text-xs font-medium text-text-primary hover:border-border-strong"
            >
              Return to Dashboard
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const managedUsers = await listSimplifiedManagedUsers();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Manage internal accounts, roles, account status, and password resets."
        breadcrumbs={[{ label: "Dashboard", href: "/" }, { label: "Users" }]}
        badge={
          <Badge tone="brand">
            <Users className="h-3 w-3" />
            SUPER_ADMIN Only
          </Badge>
        }
      />

      <UsersManagementClient
        currentUserPublicId={user.publicId}
        initialUsers={managedUsers}
      />
    </div>
  );
}
