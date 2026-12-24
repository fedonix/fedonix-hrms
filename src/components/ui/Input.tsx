import type { InputHTMLAttributes, ReactNode } from "react";
import { FieldInfoButton } from "@/components/ui/FieldInfoButton";

export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full min-h-10 rounded-lg border border-border-subtle bg-bg-input px-3.5 py-2 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/30 disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

export function FormField({
  label,
  htmlFor,
  hint,
  info,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  info?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label
          htmlFor={htmlFor}
          className="text-xs font-medium text-text-secondary"
        >
          {label}
          {required && <span className="ml-0.5 text-status-danger">*</span>}
        </label>
        {info && <FieldInfoButton info={info} label={label} />}
      </div>
      {children}
      {hint && !error && <p className="text-xs text-text-muted">{hint}</p>}
      {error && (
        <p className="text-xs text-status-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
