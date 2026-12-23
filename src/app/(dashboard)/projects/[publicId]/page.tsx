import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import { getSimplifiedProjectWorkspace } from "@/server/queries/simplified-projects";
import { SimplifiedProjectWorkspaceClient } from "@/components/projects/SimplifiedProjectWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function ProjectWorkspacePage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const workspace = await getSimplifiedProjectWorkspace(publicId);
  if (!workspace) {
    notFound();
  }

  return <SimplifiedProjectWorkspaceClient initialWorkspace={workspace} />;
}
