import {
  portfolioListFilterSchema,
} from "@/lib/validators/portfolio";
import { requirePageUser } from "@/server/auth/guards";
import {
  listDistinctPortfolioIndustries,
  listPortfolioProjects,
} from "@/server/queries/portfolio";
import { PortfolioDirectoryClient } from "@/components/portfolio/PortfolioDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = portfolioListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    featured: firstParam(sp.featured),
    industry: firstParam(sp.industry),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : portfolioListFilterSchema.parse({});

  const [data, industries] = await Promise.all([
    listPortfolioProjects(filters),
    listDistinctPortfolioIndustries(),
  ]);

  return (
    <PortfolioDirectoryClient
      data={data}
      filters={{
        q: filters.q,
        status: filters.status,
        featured: filters.featured,
        industry: filters.industry,
      }}
      industries={industries}
    />
  );
}
