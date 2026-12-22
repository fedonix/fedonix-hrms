export default function ProjectsLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="h-4 w-32 rounded bg-bg-elevated" />
          <div className="h-8 w-48 rounded bg-bg-elevated" />
          <div className="h-4 w-80 max-w-full rounded bg-bg-elevated" />
        </div>
        <div className="h-10 w-32 rounded-lg bg-bg-elevated" />
      </div>

      <div className="h-32 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="space-y-3 rounded-xl border border-border-subtle bg-bg-surface p-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="h-16 rounded-lg bg-bg-elevated/60" />
        ))}
      </div>
    </div>
  );
}
