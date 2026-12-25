import Link from "next/link";
import { ArrowRight, FolderKanban, KeyRound, Lock } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import {
  listAllSimplifiedCredentials,
  type CredentialDirectoryItemDto,
} from "@/server/queries/simplified-credentials";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function CredentialsDirectoryPage() {
  await requirePageUser();
  const items = await listAllSimplifiedCredentials();

  const groupedByProject = Array.from(
    items
      .reduce((map, cred) => {
        const existing = map.get(cred.projectPublicId);
        if (existing) {
          existing.credentials.push(cred);
        } else {
          map.set(cred.projectPublicId, {
            projectPublicId: cred.projectPublicId,
            projectName: cred.projectName,
            credentials: [cred],
          });
        }
        return map;
      }, new Map<string, { projectPublicId: string; projectName: string; credentials: CredentialDirectoryItemDto[] }>())
      .values(),
  ).sort((a, b) => a.projectName.localeCompare(b.projectName));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Credentials"
        description="Cross-project credential index. Sensitive values remain AES-256-GCM encrypted and masked until revealed inside a project."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Credentials" },
        ]}
      />

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <KeyRound className="mx-auto h-10 w-10 text-text-muted" />
            <p className="mt-3 text-sm font-medium text-text-primary">
              No credentials recorded yet
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Open any project and add credentials under its Credentials tab.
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
      ) : (
        <div className="space-y-6">
          {groupedByProject.map((group) => (
            <Card key={group.projectPublicId}>
              <CardHeader className="flex flex-col gap-2 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderKanban className="h-4 w-4 text-brand-accent shrink-0" />
                  <CardTitle className="truncate text-base">
                    {group.projectName}
                  </CardTitle>
                  <Badge tone="neutral">
                    {group.credentials.length}{" "}
                    {group.credentials.length === 1
                      ? "credential"
                      : "credentials"}
                  </Badge>
                </div>
                <Link
                  href={`/projects/${group.projectPublicId}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-accent hover:underline shrink-0"
                >
                  Open Project
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {group.credentials.map((cred) => {
                    const secretCount = cred.fields.filter(
                      (f) => f.isSensitive,
                    ).length;
                    return (
                      <div
                        key={cred.publicId}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-border-subtle bg-bg-canvas/60 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <KeyRound className="h-3.5 w-3.5 text-brand-accent shrink-0" />
                            <span className="truncate text-sm font-semibold text-text-primary">
                              {cred.name}
                            </span>
                          </div>
                          <Badge tone="neutral">
                            <Lock className="h-2.5 w-2.5" />
                            {secretCount}{" "}
                            {secretCount === 1 ? "secret" : "secrets"}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {cred.fields.map((f) => (
                            <Badge key={f.publicId} tone="info">
                              {f.fieldName}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
