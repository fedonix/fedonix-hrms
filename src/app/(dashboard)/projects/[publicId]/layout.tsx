import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import { getProjectHeaderByPublicId } from "@/server/queries/projects";
import { ProjectWorkspaceHeader } from "@/components/projects/ProjectWorkspaceHeader";

export const dynamic = "force-dynamic";

export default async function ProjectWorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const header = await getProjectHeaderByPublicId(publicId);
  if (!header) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <ProjectWorkspaceHeader project={header} />
      {children}
    </div>
  );
}
