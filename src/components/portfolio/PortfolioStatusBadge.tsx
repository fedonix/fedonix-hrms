import { Star } from "lucide-react";
import type { PortfolioStatus } from "@/db/schema";
import { PORTFOLIO_STATUS_LABELS } from "@/lib/validators/portfolio";
import { Badge } from "@/components/ui/Badge";

const STATUS_TONE: Record<
  PortfolioStatus,
  "warning" | "positive" | "neutral"
> = {
  DRAFT: "warning",
  PUBLISHED: "positive",
  ARCHIVED: "neutral",
};

export function PortfolioStatusBadge({ status }: { status: PortfolioStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]}>
      {PORTFOLIO_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PortfolioFeaturedBadge() {
  return (
    <Badge tone="brand">
      <Star className="h-3 w-3 fill-current" />
      Featured
    </Badge>
  );
}
