import { getCurrentBusinessDate } from "@/lib/dates";
import { projectListFilterSchema } from "@/lib/validators/projects";
import { requirePageUser } from "@/server/auth/guards";
import { listClientOptions } from "@/server/queries/clients";
import {
  listAssignableUsers,
  listDistinctProjectTypes,
  listProjects,
} from "@/server/queries/projects";
import { ProjectsDirectoryClient } from "@/components/projects/ProjectsDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requirePageUser();
  const sp = await searchParams;

  const parsed = projectListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    archive: firstParam(sp.archive),
    clientPublicId: firstParam(sp.clientPublicId),
    assigneePublicId: firstParam(sp.assigneePublicId),
    projectType: firstParam(sp.projectType),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : projectListFilterSchema.parse({});
  const newForClient = firstParam(sp.newForClient);

  const [
    data,
    activeClients,
    allClientOptions,
    allTeamUsers,
    projectTypes,
  ] = await Promise.all([
    listProjects(filters),
    listClientOptions({ activeOnly: true }),
    listClientOptions({ activeOnly: false }),
    listAssignableUsers({ activeOnly: false }),
    listDistinctProjectTypes(),
  ]);

  return (
    <ProjectsDirectoryClient
      data={data}
      filters={{
        q: filters.q,
        status: filters.status,
        archive: filters.archive,
        clientPublicId: filters.clientPublicId,
        assigneePublicId: filters.assigneePublicId,
        projectType: filters.projectType,
      }}
      currentUserPublicId={user.publicId}
      businessDate={getCurrentBusinessDate()}
      activeClients={activeClients}
      allClientOptions={allClientOptions}
      allTeamUsers={allTeamUsers}
      projectTypes={projectTypes}
      initialNewForClient={
        newForClient && newForClient.length === 26 ? newForClient : undefined
      }
    />
  );
}
