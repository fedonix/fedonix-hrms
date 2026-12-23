export default function ProjectFinanceLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="h-10 w-64 rounded-lg bg-bg-elevated" />
        <div className="flex gap-2">
          <div className="h-9 w-28 rounded-lg bg-bg-elevated" />
          <div className="h-9 w-28 rounded-lg bg-bg-elevated" />
          <div className="h-9 w-28 rounded-lg bg-bg-elevated" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-xl border border-border-subtle bg-bg-surface"
          />
        ))}
      </div>

      <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
    </div>
  );
}
