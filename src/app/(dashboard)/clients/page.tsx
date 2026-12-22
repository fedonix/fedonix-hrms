import { clientListFilterSchema } from "@/lib/validators/clients";
import { requirePageUser } from "@/server/auth/guards";
import {
  listClients,
  listDistinctBusinessTypes,
} from "@/server/queries/clients";
import { ClientsDirectoryClient } from "@/components/clients/ClientsDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = clientListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    clientType: firstParam(sp.clientType),
    businessType: firstParam(sp.businessType),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : clientListFilterSchema.parse({});

  const [data, businessTypes] = await Promise.all([
    listClients(filters),
    listDistinctBusinessTypes(),
  ]);

  return (
    <ClientsDirectoryClient
      data={data}
      filters={{
        q: filters.q,
        status: filters.status,
        clientType: filters.clientType,
        businessType: filters.businessType,
      }}
      businessTypes={businessTypes}
    />
  );
}
