export default function PublicWorkLoading() {
  return (
    <div className="space-y-10 animate-pulse">
      <div className="space-y-3 border-b border-border-subtle pb-8">
        <div className="h-4 w-24 rounded bg-bg-elevated" />
        <div className="h-10 w-2/3 rounded bg-bg-elevated" />
        <div className="h-4 w-1/2 rounded bg-bg-elevated" />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-80 rounded-2xl border border-border-subtle bg-bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
