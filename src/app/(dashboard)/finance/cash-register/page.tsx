import { getCurrentBusinessDate } from "@/lib/dates";
import { cashRegisterFilterSchema } from "@/lib/validators/company-finance";
import { requirePageUser } from "@/server/auth/guards";
import { listCashRegisterWorkspace } from "@/server/queries/company-finance";
import { CashRegisterClient } from "@/components/company-finance/CashRegisterClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function CashRegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = cashRegisterFilterSchema.safeParse({
    q: firstParam(sp.q),
    accountPublicId: firstParam(sp.accountPublicId),
    sourceType: firstParam(sp.sourceType),
    fromDate: firstParam(sp.fromDate),
    toDate: firstParam(sp.toDate),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });
  const filters = parsed.success
    ? parsed.data
    : cashRegisterFilterSchema.parse({});

  const data = await listCashRegisterWorkspace(filters);

  return (
    <CashRegisterClient
      data={data}
      filters={{
        q: filters.q,
        accountPublicId: filters.accountPublicId,
        sourceType: filters.sourceType,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
      }}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
