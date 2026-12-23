export default function CredentialDetailLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-24 rounded-xl border border-border-subtle bg-bg-surface" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <div className="h-44 rounded-xl border border-border-subtle bg-bg-surface" />
          <div className="h-64 rounded-xl border border-border-subtle bg-bg-surface" />
          <div className="h-48 rounded-xl border border-border-subtle bg-bg-surface" />
        </div>
        <div className="space-y-6">
          <div className="h-52 rounded-xl border border-border-subtle bg-bg-surface" />
          <div className="h-60 rounded-xl border border-border-subtle bg-bg-surface" />
        </div>
      </div>
    </div>
  );
}
