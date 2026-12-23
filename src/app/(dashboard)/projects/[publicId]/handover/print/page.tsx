import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import {
  getHandoverWorkspaceByProjectPublicId,
  toHandoverPrintSummary,
} from "@/server/queries/handovers";
import { HandoverPrintClient } from "@/components/handovers/HandoverPrintClient";

export const dynamic = "force-dynamic";

export default async function ProjectHandoverPrintPage({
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

  const summary = toHandoverPrintSummary(workspace);
  if (!summary) {
    notFound();
  }

  return (
    <HandoverPrintClient
      summary={summary}
      projectPublicId={workspace.project.publicId}
    />
  );
}
