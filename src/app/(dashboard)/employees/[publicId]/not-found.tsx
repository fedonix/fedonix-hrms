import Link from "next/link";
import { UserX } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function EmployeeNotFound() {
  return (
    <div className="py-12">
      <EmptyState
        icon={<UserX className="h-5 w-5" />}
        title="Employee not found"
        description="The requested employee profile does not exist or the identifier is invalid."
        action={
          <Link
            href="/employees"
            className="inline-flex min-h-9 items-center rounded-lg bg-brand-primary px-4 text-xs font-medium text-white hover:bg-brand-hover"
          >
            Back to Employees
          </Link>
        }
      />
    </div>
  );
}
