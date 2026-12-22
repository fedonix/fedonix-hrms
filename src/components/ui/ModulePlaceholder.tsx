import Link from "next/link";
import { ArrowLeft, Layers } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";

export function ModulePlaceholder({
  title,
  description,
  plannedPhase,
  capabilities,
}: {
  title: string;
  description: string;
  plannedPhase: string;
  capabilities: string[];
}) {
  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        breadcrumbs={[{ label: "Dashboard", href: "/" }, { label: title }]}
        badge={<Badge tone="brand">{plannedPhase}</Badge>}
        actions={
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
        }
      />

      <Card>
        <CardContent className="py-8 sm:py-10">
          <div className="mx-auto max-w-2xl">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-brand-primary/30 bg-brand-muted text-brand-accent">
              <Layers className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-text-primary">
              Scheduled for {plannedPhase}
            </h2>
            <p className="mt-1.5 text-sm text-text-muted leading-relaxed">
              This workspace route is protected by FEDONIX server-side session
              authorization and ready for implementation. All six internal team
              accounts have full operational access once built.
            </p>

            <div className="mt-6 rounded-lg border border-border-subtle bg-bg-canvas/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Planned Capabilities
              </p>
              <ul className="mt-3 grid gap-2 text-sm text-text-secondary sm:grid-cols-2">
                {capabilities.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-accent"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
