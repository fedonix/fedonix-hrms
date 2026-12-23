import Link from "next/link";
import { Globe } from "lucide-react";

export default function PublicShareNotFound() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-bg-surface/60 px-6 py-16 text-center">
      <Globe className="h-8 w-8 text-brand-accent/70" />
      <h1 className="mt-4 text-lg font-semibold text-text-primary">
        Showcase link unavailable
      </h1>
      <p className="mt-1.5 max-w-md text-xs text-text-muted">
        This share link is invalid, expired, or no longer active.
      </p>
      <Link
        href="/work"
        className="mt-5 inline-flex min-h-10 items-center rounded-lg border border-border-strong px-4 text-xs font-medium text-text-primary hover:bg-bg-elevated"
      >
        Browse Public Portfolio
      </Link>
    </div>
  );
}
