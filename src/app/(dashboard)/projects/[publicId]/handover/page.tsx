import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import { getHandoverWorkspaceByProjectPublicId } from "@/server/queries/handovers";
import { HandoverWorkspaceClient } from "@/components/handovers/HandoverWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function ProjectHandoverPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const workspace = await getHandoverWorkspaceByProjectPublicId(publicId);
  if (!workspace) {
    notFound();
  }

  return <HandoverWorkspaceClient workspace={workspace} />;
}
