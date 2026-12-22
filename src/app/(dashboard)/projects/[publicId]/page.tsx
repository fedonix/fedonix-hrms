import { notFound } from "next/navigation";
import { getCurrentBusinessDate } from "@/lib/dates";
import { requirePageUser } from "@/server/auth/guards";
import { listClientOptions } from "@/server/queries/clients";
import {
  getProjectDetailByPublicId,
  listAssignableUsers,
  listDistinctProjectTypes,
} from "@/server/queries/projects";
import { ProjectDetailClient } from "@/components/projects/ProjectDetailClient";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [project, activeClients, allUsers, projectTypes] = await Promise.all([
    getProjectDetailByPublicId(publicId),
    listClientOptions({ activeOnly: true }),
    listAssignableUsers({ activeOnly: false }),
    listDistinctProjectTypes(),
  ]);

  if (!project) {
    notFound();
  }

  return (
    <ProjectDetailClient
      project={project}
      businessDate={getCurrentBusinessDate()}
      activeClients={activeClients}
      allUsers={allUsers}
      projectTypes={projectTypes}
    />
  );
}
