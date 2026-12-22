import type { ClientStatus, ProjectStatus } from "@/db/schema";
import { PROJECT_STATUS_LABELS } from "@/lib/validators/projects";
import { Badge } from "@/components/ui/Badge";

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const toneMap: Record<
    ProjectStatus,
    "neutral" | "info" | "brand" | "warning" | "vault" | "positive" | "danger"
  > = {
    INQUIRY: "neutral",
    PLANNING: "info",
    IN_PROGRESS: "brand",
    ON_HOLD: "warning",
    REVIEW: "vault",
    COMPLETED: "positive",
    CANCELLED: "danger",
  };

  return <Badge tone={toneMap[status]}>{PROJECT_STATUS_LABELS[status]}</Badge>;
}

export function ClientStatusBadge({ status }: { status: ClientStatus }) {
  return (
    <Badge tone={status === "ACTIVE" ? "positive" : "warning"}>
      {status === "ACTIVE" ? "Active" : "Archived"}
    </Badge>
  );
}
