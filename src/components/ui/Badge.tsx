import type { ReactNode } from "react";

type BadgeTone =
  | "brand"
  | "positive"
  | "warning"
  | "danger"
  | "info"
  | "vault"
  | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  brand: "bg-brand-muted text-brand-accent border-brand-primary/30",
  positive:
    "bg-status-positive-bg text-status-positive border-status-positive/30",
  warning: "bg-status-warning-bg text-status-warning border-status-warning/30",
  danger: "bg-status-danger-bg text-status-danger border-status-danger/30",
  info: "bg-status-info-bg text-status-info border-status-info/30",
  vault: "bg-status-vault-bg text-status-vault border-status-vault/30",
  neutral: "bg-bg-elevated text-text-secondary border-border-subtle",
};

export function Badge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
