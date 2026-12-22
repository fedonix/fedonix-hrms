import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function CompanyFinancePage() {
  return (
    <ModulePlaceholder
      title="Company Finance"
      description="Manage company-wide operating expenses, cash position baseline, and non-duplicated cash flow."
      plannedPhase="Phase 5"
      capabilities={[
        "Categorized operating expenses (Rent, Internet, Software, Marketing, etc.)",
        "Integrates Company Opening Cash Balance without counting it as revenue",
        "1:1 atomic salary expense linkage preventing double-counting",
        "Optional Cloudinary direct receipt upload support",
      ]}
    />
  );
}
