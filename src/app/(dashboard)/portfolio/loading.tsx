export default function PortfolioLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="h-4 w-32 rounded bg-bg-elevated" />
          <div className="h-8 w-52 rounded bg-bg-elevated" />
          <div className="h-4 w-80 max-w-full rounded bg-bg-elevated" />
        </div>
        <div className="h-10 w-40 rounded-lg bg-bg-elevated" />
      </div>
      <div className="h-20 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-72 rounded-xl border border-border-subtle bg-bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
