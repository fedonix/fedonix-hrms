export default function ProjectHandoverLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-16 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
        <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
      </div>
    </div>
  );
}
