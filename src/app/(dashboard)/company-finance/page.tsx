import { requirePageUser } from "@/server/auth/guards";
import { getCompanyFinanceWorkspace } from "@/server/queries/simplified-company-finance";
import { PageHeader } from "@/components/ui/PageHeader";
import { SimplifiedCompanyFinanceClient } from "@/components/company-finance/SimplifiedCompanyFinanceClient";

export const dynamic = "force-dynamic";

export default async function CompanyFinancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  await requirePageUser();
  const sp = await searchParams;
  const data = await getCompanyFinanceWorkspace(sp.month);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company Finance"
        description="Consolidated project receipts, project expenses, company expenses, salaries, and net cash movement."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Company Finance" },
        ]}
      />
      <SimplifiedCompanyFinanceClient initialData={data} />
    </div>
  );
}
