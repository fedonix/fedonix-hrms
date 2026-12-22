export default function ProjectDetailLoading() {
  return (
    <div className="grid grid-cols-1 gap-6 animate-pulse xl:grid-cols-3">
      <div className="space-y-6 xl:col-span-2">
        <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
        <div className="h-40 rounded-xl border border-border-subtle bg-bg-surface" />
        <div className="h-44 rounded-xl border border-border-subtle bg-bg-surface" />
      </div>
      <div className="space-y-6">
        <div className="h-72 rounded-xl border border-border-subtle bg-bg-surface" />
        <div className="h-56 rounded-xl border border-border-subtle bg-bg-surface" />
      </div>
    </div>
  );
}
