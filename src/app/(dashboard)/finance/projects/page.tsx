import { projectFinanceListFilterSchema } from "@/lib/validators/finance";
import { requirePageUser } from "@/server/auth/guards";
import { listClientOptions } from "@/server/queries/clients";
import { listProjectFinanceOverview } from "@/server/queries/finance";
import { GlobalProjectFinanceClient } from "@/components/finance/GlobalProjectFinanceClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function GlobalProjectFinancePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = projectFinanceListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    archive: firstParam(sp.archive),
    clientPublicId: firstParam(sp.clientPublicId),
    balance: firstParam(sp.balance),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : projectFinanceListFilterSchema.parse({});

  const [data, clientOptions] = await Promise.all([
    listProjectFinanceOverview(filters),
    listClientOptions({ activeOnly: false }),
  ]);

  return (
    <GlobalProjectFinanceClient
      data={data}
      filters={{
        q: filters.q,
        status: filters.status,
        archive: filters.archive,
        clientPublicId: filters.clientPublicId,
        balance: filters.balance,
      }}
      clientOptions={clientOptions}
    />
  );
}
