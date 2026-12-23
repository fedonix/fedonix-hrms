import { getCurrentBusinessDate } from "@/lib/dates";
import { companyExpenseFilterSchema } from "@/lib/validators/company-finance";
import { requirePageUser } from "@/server/auth/guards";
import {
  listCompanyExpensesWorkspace,
  listFinancialAccountOptions,
} from "@/server/queries/company-finance";
import { CompanyExpensesClient } from "@/components/company-finance/CompanyExpensesClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function CompanyExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = companyExpenseFilterSchema.safeParse({
    q: firstParam(sp.q),
    category: firstParam(sp.category),
    accountPublicId: firstParam(sp.accountPublicId),
    fromDate: firstParam(sp.fromDate),
    toDate: firstParam(sp.toDate),
    includeVoided: firstParam(sp.includeVoided),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });
  const filters = parsed.success
    ? parsed.data
    : companyExpenseFilterSchema.parse({});

  const [data, accounts] = await Promise.all([
    listCompanyExpensesWorkspace(filters),
    listFinancialAccountOptions({ activeOnly: true }),
  ]);

  return (
    <CompanyExpensesClient
      data={data}
      accounts={accounts}
      filters={{
        q: filters.q,
        category: filters.category,
        accountPublicId: filters.accountPublicId,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        includeVoided: filters.includeVoided,
      }}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
