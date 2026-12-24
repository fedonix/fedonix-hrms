import Link from "next/link";
import { ArrowRight, KeyRound, Lock } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import { listAllSimplifiedCredentials } from "@/server/queries/simplified-credentials";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function CredentialsDirectoryPage() {
  await requirePageUser();
  const items = await listAllSimplifiedCredentials();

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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((cred) => (
            <Card key={cred.publicId}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <KeyRound className="h-4 w-4 text-brand-accent shrink-0" />
                    <span className="truncate">{cred.name}</span>
                  </CardTitle>
                  <Badge tone="neutral">
                    <Lock className="h-2.5 w-2.5" />
                    {cred.fields.filter((f) => f.isSensitive).length} secret
                  </Badge>
                </div>
                <p className="text-xs text-text-muted">
                  Project: {cred.projectName}
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {cred.fields.map((f) => (
                    <Badge key={f.publicId} tone="info">
                      {f.fieldName}
                    </Badge>
                  ))}
                </div>
                <Link
                  href={`/projects/${cred.projectPublicId}`}
                  className="inline-flex items-center gap-1 pt-2 text-xs font-medium text-brand-accent hover:underline"
                >
                  Open in Project
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
