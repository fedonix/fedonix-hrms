import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePageUser } from "@/server/auth/guards";
import {
  listDistinctPortfolioIndustries,
  listProjectsAvailableForPortfolio,
} from "@/server/queries/portfolio";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { PortfolioForm } from "@/components/portfolio/PortfolioForm";

export const dynamic = "force-dynamic";

export default async function NewPortfolioPage() {
  await requirePageUser();

  const [projectOptions, industries] = await Promise.all([
    listProjectsAvailableForPortfolio(),
    listDistinctPortfolioIndustries(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Portfolio Entry"
        description="Create a public-safe portfolio draft. Entries remain internal until previewed, approved, and published."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Portfolio", href: "/portfolio" },
          { label: "New Entry" },
        ]}
        actions={
          <Link href="/portfolio">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Portfolio
            </Button>
          </Link>
        }
      />

      <PortfolioForm
        mode="create"
        projectOptions={projectOptions}
        industrySuggestions={industries}
      />
    </div>
  );
}
