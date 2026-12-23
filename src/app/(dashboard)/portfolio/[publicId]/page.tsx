import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";
import {
  getPortfolioProjectByPublicId,
  listDistinctPortfolioIndustries,
} from "@/server/queries/portfolio";
import { PortfolioDetailClient } from "@/components/portfolio/PortfolioDetailClient";

export const dynamic = "force-dynamic";

export default async function PortfolioDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [entry, industries] = await Promise.all([
    getPortfolioProjectByPublicId(publicId),
    listDistinctPortfolioIndustries(),
  ]);

  if (!entry) {
    notFound();
  }

  return <PortfolioDetailClient entry={entry} industries={industries} />;
}
