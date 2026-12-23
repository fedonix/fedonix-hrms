import { notFound } from "next/navigation";
import { getCurrentBusinessDate } from "@/lib/dates";
import { requirePageUser } from "@/server/auth/guards";
import {
  getEmployeeProfile,
  listUsersForEmployeeLinking,
} from "@/server/queries/employees";
import { EmployeeDetailClient } from "@/components/employees/EmployeeDetailClient";

export const dynamic = "force-dynamic";

export default async function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [data, users] = await Promise.all([
    getEmployeeProfile(publicId),
    listUsersForEmployeeLinking(),
  ]);

  if (!data) {
    notFound();
  }

  return (
    <EmployeeDetailClient
      data={data}
      users={users}
      businessDate={getCurrentBusinessDate()}
    />
  );
}
