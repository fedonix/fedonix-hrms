import { financialReportFilterSchema } from "@/lib/validators/company-finance";
import { requirePageUser } from "@/server/auth/guards";
import { getFinancialReports } from "@/server/queries/reports";
import { FinancialReportsClient } from "@/components/company-finance/FinancialReportsClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function FinanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = financialReportFilterSchema.safeParse({
    mode: firstParam(sp.mode),
    month: firstParam(sp.month),
    year: firstParam(sp.year),
    quarter: firstParam(sp.quarter),
    fromDate: firstParam(sp.fromDate),
    toDate: firstParam(sp.toDate),
  });
  const filters = parsed.success
    ? parsed.data
    : financialReportFilterSchema.parse({});

  const data = await getFinancialReports(filters);
  return <FinancialReportsClient data={data} />;
}
