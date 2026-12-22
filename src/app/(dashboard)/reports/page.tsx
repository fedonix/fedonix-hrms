import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function ReportsPage() {
  return (
    <ModulePlaceholder
      title="Reports"
      description="Monthly, quarterly, and yearly financial reports separating Project Profitability, Actual Cash Flow, and Company Overhead."
      plannedPhase="Phase 5"
      capabilities={[
        "Project Profitability Report (Accrual / Contractual view)",
        "Actual Cash Flow Report (Cash-basis including opening cash balance)",
        "Company Operating Expenses Breakdown by category & period",
        "Zero double-counting across project and company ledgers",
      ]}
    />
  );
}
