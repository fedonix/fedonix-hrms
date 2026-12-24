"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Lock, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FormField, Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";

export function LoginForm({
  databaseConfigured,
}: {
  databaseConfigured: boolean;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Invalid username or password.");
        setSubmitting(false);
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {!databaseConfigured && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-warning/35 bg-status-warning-bg p-3 text-xs text-status-warning"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Database connection is not yet configured in this environment. Set{" "}
            <code className="font-mono">DATABASE_URL</code> in{" "}
            <code className="font-mono">.env.local</code>, run migrations, and
            execute the one-time 6-account bootstrap before signing in.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-status-danger/40 bg-status-danger-bg p-3 text-xs text-status-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <FormField
        label="Username"
        htmlFor="login-username"
        info="Enter your assigned FEDONIX username (e.g. admin or rahul.k)."
        required
      >
        <div className="relative">
          <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <Input
            id="login-username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="pl-10"
          />
        </div>
      </FormField>

      <FormField
        label="Password"
        htmlFor="login-password"
        info="Enter your internal account password."
        required
      >
        <PasswordInput
          id="login-password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          leftIcon={
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          }
        />
      </FormField>

      <Button
        type="submit"
        size="lg"
        loading={submitting}
        className="w-full mt-2"
      >
        {submitting ? "Signing in..." : "Sign In to FEDONIX"}
      </Button>

      <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-text-muted">
        <ShieldCheck className="h-3.5 w-3.5 text-brand-accent" />
        <span>Internal access only · Individual team credentials required</span>
      </div>
    </form>
  );
}
