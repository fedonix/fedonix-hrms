import { getCurrentBusinessDate } from "@/lib/dates";
import { employeeListFilterSchema } from "@/lib/validators/employees";
import { requirePageUser } from "@/server/auth/guards";
import {
  listEmployeesDirectory,
  listUsersForEmployeeLinking,
} from "@/server/queries/employees";
import { EmployeesDirectoryClient } from "@/components/employees/EmployeesDirectoryClient";

export const dynamic = "force-dynamic";

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function EmployeesDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requirePageUser();
  const sp = await searchParams;

  const parsed = employeeListFilterSchema.safeParse({
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    linked: firstParam(sp.linked),
  });
  const filters = parsed.success
    ? parsed.data
    : employeeListFilterSchema.parse({});

  const [data, users] = await Promise.all([
    listEmployeesDirectory(filters),
    listUsersForEmployeeLinking(),
  ]);

  return (
    <EmployeesDirectoryClient
      data={data}
      users={users}
      filters={filters}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
