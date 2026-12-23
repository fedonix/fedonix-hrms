import { handoverListFilterSchema } from "@/lib/validators/handovers";
import { requirePageUser } from "@/server/auth/guards";
import { listHandovers } from "@/server/queries/handovers";
import { HandoversDirectoryClient } from "@/components/handovers/HandoversDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function HandoversPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = handoverListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    page: firstParam(sp.page),
    pageSize: firstParam(sp.pageSize),
  });

  const filters = parsed.success
    ? parsed.data
    : handoverListFilterSchema.parse({});

  const data = await listHandovers(filters);

  return (
    <HandoversDirectoryClient
      data={data}
      filters={{ q: filters.q, status: filters.status }}
    />
  );
}
