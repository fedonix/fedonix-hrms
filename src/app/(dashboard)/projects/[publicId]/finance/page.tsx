import { notFound } from "next/navigation";
import { getCurrentBusinessDate } from "@/lib/dates";
import { requirePageUser } from "@/server/auth/guards";
import { listFinancialAccountOptions } from "@/server/queries/company-finance";
import {
  getProjectFinanceWorkspace,
  listDistinctProjectExpenseCategories,
} from "@/server/queries/finance";
import { ProjectFinanceClient } from "@/components/finance/ProjectFinanceClient";

export const dynamic = "force-dynamic";

export default async function ProjectFinanceTabPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requirePageUser();
  const { publicId } = await params;

  const [data, categorySuggestions, accounts] = await Promise.all([
    getProjectFinanceWorkspace(publicId),
    listDistinctProjectExpenseCategories(),
    listFinancialAccountOptions({ activeOnly: true }),
  ]);

  if (!data) {
    notFound();
  }

  return (
    <ProjectFinanceClient
      data={data}
      businessDate={getCurrentBusinessDate()}
      categorySuggestions={categorySuggestions}
      accounts={accounts}
    />
  );
}
