import type { ReactNode } from "react";

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong/70 bg-bg-surface/60 px-6 py-12 text-center">
      <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-brand-accent">
        {icon}
      </div>
      <h3 className="mt-4 text-base font-semibold text-text-primary">
        {title}
      </h3>
      <p className="mt-1.5 max-w-md text-xs text-text-muted leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
