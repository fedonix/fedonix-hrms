export default function PortfolioShareLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-24 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-96 rounded-xl border border-border-subtle bg-bg-surface lg:col-span-7" />
        <div className="h-96 rounded-xl border border-border-subtle bg-bg-surface lg:col-span-5" />
      </div>
    </div>
  );
}
