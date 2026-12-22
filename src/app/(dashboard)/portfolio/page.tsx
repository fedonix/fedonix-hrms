import { ModulePlaceholder } from "@/components/ui/ModulePlaceholder";

export default function PortfolioPage() {
  return (
    <ModulePlaceholder
      title="Portfolio"
      description="Catalog completed websites with free-text categories, Cloudinary previews, and WhatsApp showcase generator."
      plannedPhase="Phase 6"
      capabilities={[
        "Preset and custom project types with free-text categories",
        "Direct browser-to-Cloudinary image uploads using Phase 1 signing API",
        "Combined search and multi-filter queries across tags and tech stack",
        "One-click WhatsApp portfolio showcase generator",
      ]}
    />
  );
}
