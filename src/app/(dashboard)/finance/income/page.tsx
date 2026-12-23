import { getCurrentBusinessDate } from "@/lib/dates";
import { companyIncomeFilterSchema } from "@/lib/validators/company-finance";
import { requirePageUser } from "@/server/auth/guards";
import {
  listCompanyOtherIncomesWorkspace,
  listFinancialAccountOptions,
} from "@/server/queries/company-finance";
import { CompanyIncomeClient } from "@/components/company-finance/CompanyIncomeClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function CompanyIncomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = companyIncomeFilterSchema.safeParse({
    q: firstParam(sp.q),
    incomeType: firstParam(sp.incomeType),
    accountPublicId: firstParam(sp.accountPublicId),
    fromDate: firstParam(sp.fromDate),
    toDate: firstParam(sp.toDate),
    includeVoided: firstParam(sp.includeVoided),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });
  const filters = parsed.success
    ? parsed.data
    : companyIncomeFilterSchema.parse({});

  const [data, accounts] = await Promise.all([
    listCompanyOtherIncomesWorkspace(filters),
    listFinancialAccountOptions({ activeOnly: true }),
  ]);

  return (
    <CompanyIncomeClient
      data={data}
      accounts={accounts}
      filters={{
        q: filters.q,
        incomeType: filters.incomeType,
        accountPublicId: filters.accountPublicId,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        includeVoided: filters.includeVoided,
      }}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
