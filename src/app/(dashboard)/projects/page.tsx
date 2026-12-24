import { requirePageUser } from "@/server/auth/guards";
import { listSimplifiedProjects } from "@/server/queries/simplified-projects";
import { PageHeader } from "@/components/ui/PageHeader";
import { SimplifiedProjectsListClient } from "@/components/projects/SimplifiedProjectsListClient";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  await requirePageUser();
  const projects = await listSimplifiedProjects();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Manage projects, dynamic custom fields, and per-project finance."
        breadcrumbs={[{ label: "Dashboard", href: "/" }, { label: "Projects" }]}
      />
      <SimplifiedProjectsListClient initialProjects={projects} />
    </div>
  );
}
