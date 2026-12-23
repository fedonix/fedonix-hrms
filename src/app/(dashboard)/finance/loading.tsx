export default function FinanceLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-16 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-xl border border-border-subtle bg-bg-surface"
          />
        ))}
      </div>
      <div className="h-72 rounded-xl border border-border-subtle bg-bg-surface" />
    </div>
  );
}
