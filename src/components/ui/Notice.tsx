import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type NoticeTone = "ok" | "error" | "warning" | "info";

const TONE_STYLES: Record<NoticeTone, string> = {
  ok: "border-status-positive/40 bg-status-positive-bg text-status-positive",
  error: "border-status-danger/40 bg-status-danger-bg text-status-danger",
  warning: "border-status-warning/40 bg-status-warning-bg text-status-warning",
  info: "border-status-info/40 bg-status-info-bg text-status-info",
};

const TONE_ICON: Record<NoticeTone, React.ComponentType<{ className?: string }>> = {
  ok: CheckCircle2,
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

/**
 * Accessible status/alert banner pairing semantic color with an icon so status
 * is never communicated by color alone.
 */
export function Notice({
  tone,
  children,
  onDismiss,
}: {
  tone: NoticeTone;
  children: React.ReactNode;
  onDismiss?: () => void;
}) {
  const Icon = TONE_ICON[tone];
  const isAlert = tone === "error" || tone === "warning";

  return (
    <div
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${TONE_STYLES[tone]}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="leading-relaxed">{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md opacity-80 hover:opacity-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
