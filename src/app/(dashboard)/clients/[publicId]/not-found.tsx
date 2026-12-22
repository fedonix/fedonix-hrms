import Link from "next/link";
import { UserX } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function ClientNotFound() {
  return (
    <EmptyState
      icon={<UserX className="h-6 w-6" />}
      title="Client Not Found"
      description="The client record you requested does not exist or the identifier is invalid."
      action={
        <Link
          href="/clients"
          className="inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-hover"
        >
          Back to Clients
        </Link>
      }
    />
  );
}
