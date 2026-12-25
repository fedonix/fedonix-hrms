import { requirePageUser } from "@/server/auth/guards";
import { listProjectsWithCredentials } from "@/server/queries/simplified-credentials";
import { PageHeader } from "@/components/ui/PageHeader";
import { SimplifiedCredentialsDirectoryClient } from "@/components/credentials/SimplifiedCredentialsDirectoryClient";

export const dynamic = "force-dynamic";

export default async function CredentialsDirectoryPage() {
  await requirePageUser();
  const groups = await listProjectsWithCredentials();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Credentials"
        description="Project-wise credential directory. Select any project to view, copy, or add encrypted credentials."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Credentials" },
        ]}
      />

      <SimplifiedCredentialsDirectoryClient initialGroups={groups} />
    </div>
  );
}
