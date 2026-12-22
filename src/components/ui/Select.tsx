import type { SelectHTMLAttributes } from "react";

export function Select({
  className = "",
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full min-h-10 rounded-lg border border-border-subtle bg-bg-input px-3 py-2 text-sm text-text-primary transition-colors focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/30 disabled:opacity-50 ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}
