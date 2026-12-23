import { notFound } from "next/navigation";
import { Archive, Globe } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import {
  getPortfolioForProject,
  listDistinctPortfolioIndustries,
} from "@/server/queries/portfolio";
import { EmptyState } from "@/components/ui/EmptyState";
import { PortfolioDetailClient } from "@/components/portfolio/PortfolioDetailClient";
import { PortfolioForm } from "@/components/portfolio/PortfolioForm";

export const dynamic = "force-dynamic";

export default async function ProjectPortfolioPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [{ entry, prefill }, industries] = await Promise.all([
    getPortfolioForProject(publicId),
    listDistinctPortfolioIndustries(),
  ]);

  if (!prefill) {
    notFound();
  }

  if (entry) {
    return (
      <PortfolioDetailClient
        entry={entry}
        industries={industries}
        showBreadcrumbs={false}
      />
    );
  }

  if (prefill.isArchived) {
    return (
      <EmptyState
        icon={<Archive className="h-6 w-6" />}
        title="Project is archived"
        description="Archived projects cannot have a new portfolio entry created."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <Globe className="h-4 w-4 text-brand-accent" />
        <span>
          This project does not have a portfolio entry yet. Create one below
          and optionally prefill public-safe fields.
        </span>
      </div>
      <PortfolioForm
        mode="create"
        lockedProjectPrefill={prefill}
        industrySuggestions={industries}
        onSuccessRedirect={`/projects/${prefill.publicId}/portfolio`}
      />
    </div>
  );
}
