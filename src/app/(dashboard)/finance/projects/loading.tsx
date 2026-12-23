export default function GlobalProjectFinanceLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-16 w-72 rounded-xl bg-bg-elevated" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 rounded-xl border border-border-subtle bg-bg-surface"
          />
        ))}
      </div>
      <div className="h-28 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="h-72 rounded-xl border border-border-subtle bg-bg-surface" />
    </div>
  );
}
