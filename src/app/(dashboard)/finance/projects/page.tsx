import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function ProjectFinancePage() {
  return (
    <ModulePlaceholder
      title="Project Finance"
      description="Track agreed contract amounts, client payments, direct project expenses, receivables, and profit."
      plannedPhase="Phase 4"
      capabilities={[
        "Exact integer paise (INR) financial precision",
        "Append-only voidable payment and direct expense ledgers",
        "Dynamic calculation of Outstanding, Available Project Cash & Project Profit",
        "Strict separation from company-wide operating overhead",
      ]}
    />
  );
}
