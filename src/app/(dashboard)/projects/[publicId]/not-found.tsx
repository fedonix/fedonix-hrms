import Link from "next/link";
import { FolderX } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function ProjectNotFound() {
  return (
    <EmptyState
      icon={<FolderX className="h-6 w-6" />}
      title="Project Not Found"
      description="The project you requested does not exist or the identifier is invalid."
      action={
        <Link
          href="/projects"
          className="inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-hover"
        >
          Back to Projects
        </Link>
      }
    />
  );
}
