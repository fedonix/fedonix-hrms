import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function ProjectsPage() {
  return (
    <ModulePlaceholder
      title="Projects"
      description="Manage all FEDONIX client website and IT projects, delivery schedules, and workspaces."
      plannedPhase="Phase 2"
      capabilities={[
        "Full project lifecycle tracking (Lead to Completed & Archived)",
        "Auto-generated project codes (FDX-YYYY-NNN)",
        "Unified project workspace with Overview, Vault, Finance & Handover tabs",
        "Accessible to all six internal accounts with full audit trails",
      ]}
    />
  );
}
