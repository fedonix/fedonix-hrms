import Link from "next/link";
import { KeyRound } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function CredentialNotFound() {
  return (
    <EmptyState
      icon={<KeyRound className="h-6 w-6" />}
      title="Credential Not Found"
      description="The credential record you requested does not exist or the identifier is invalid."
      action={
        <Link
          href="/credentials"
          className="inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-hover"
        >
          Back to Credential Vault
        </Link>
      }
    />
  );
}
