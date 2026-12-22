import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function SalariesPage() {
  return (
    <ModulePlaceholder
      title="Salaries"
      description="Team roster, monthly base salaries, payouts, advances, bonuses, and pending balance tracking."
      plannedPhase="Phase 5"
      capabilities={[
        "Employee profiles and monthly base salary definitions in integer paise",
        "Regular, partial, advance, bonus, and settlement payout recording",
        "Monthly pending salary and advance balance calculations",
        "Atomic TiDB transaction syncing each payout 1:1 to Company Expenses",
      ]}
    />
  );
}
