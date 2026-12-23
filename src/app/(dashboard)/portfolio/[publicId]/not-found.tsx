import Link from "next/link";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

export default function PortfolioNotFound() {
  return (
    <div className="py-10">
      <EmptyState
        icon={<Globe className="h-6 w-6" />}
        title="Portfolio entry not found"
        description="The requested portfolio entry does not exist or could not be loaded."
        action={
          <Link href="/portfolio">
            <Button variant="secondary">Return to Portfolio</Button>
          </Link>
        }
      />
    </div>
  );
}
