import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function HandoversPage() {
  return (
    <ModulePlaceholder
      title="Handover Documents"
      description="Generate branded FEDONIX project handover PDFs with optional encryption and WhatsApp greetings."
      plannedPhase="Phase 7"
      capabilities={[
        "Select specific credential groups for client delivery",
        "In-memory branded FEDONIX handover PDF generation (never stored publicly)",
        "Optional AES-256 PDF password protection",
        "Professional WhatsApp handover greeting excluding raw passwords",
      ]}
    />
  );
}
