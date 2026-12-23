import { requirePageUser } from "@/server/auth/guards";
import { getCompanyFinanceDashboard } from "@/server/queries/company-finance";
import { CompanyFinanceDashboardClient } from "@/components/company-finance/CompanyFinanceDashboardClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function CompanyFinanceDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;
  const data = await getCompanyFinanceDashboard(firstParam(sp.month));
  return <CompanyFinanceDashboardClient data={data} />;
}
