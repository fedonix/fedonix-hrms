import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function ClientsPage() {
  return (
    <ModulePlaceholder
      title="Clients"
      description="Central internal directory of FEDONIX clients, contacts, WhatsApp numbers, and linked projects."
      plannedPhase="Phase 2"
      capabilities={[
        "Client profiles with primary contacts, company names & WhatsApp numbers",
        "Soft-archive support preserving historical projects and invoices",
        "Linked project overview and payment balance visibility",
        "Server-side search and pagination",
      ]}
    />
  );
}
