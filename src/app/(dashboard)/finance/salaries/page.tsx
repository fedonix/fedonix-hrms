import { getCurrentBusinessDate } from "@/lib/dates";
import { requirePageUser } from "@/server/auth/guards";
import { listFinancialAccountOptions } from "@/server/queries/company-finance";
import { getMonthlySalaryWorkspace } from "@/server/queries/salaries";
import { SalariesWorkspaceClient } from "@/components/salaries/SalariesWorkspaceClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function FinanceSalariesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const [data, accounts] = await Promise.all([
    getMonthlySalaryWorkspace(firstParam(sp.period)),
    listFinancialAccountOptions({ activeOnly: true }),
  ]);

  return (
    <SalariesWorkspaceClient
      data={data}
      accounts={accounts}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
