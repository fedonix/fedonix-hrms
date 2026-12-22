import { redirect } from "next/navigation";
import { resolveBrandAssets } from "@/lib/brand-assets";
import { isDatabaseConfigured } from "@/lib/env";
import { getCurrentUser } from "@/server/auth/guards";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LoginForm } from "@/components/auth/LoginForm";
import { Card, CardContent } from "@/components/ui/Card";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }

  const brandAssets = resolveBrandAssets();
  const databaseConfigured = isDatabaseConfigured();

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-bg-canvas px-4 py-10">
      {/* Subtle Violet Radial Accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[520px] -translate-x-1/2 rounded-full bg-brand-primary/15 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo assets={brandAssets} variant="full" className="items-center" />
          <p className="mt-3 text-xs text-text-muted">
            Internal Business Management Platform
          </p>
        </div>

        <Card className="border-border-subtle/90 shadow-2xl">
          <CardContent className="p-6 sm:p-8">
            <div className="mb-6">
              <h1 className="text-xl font-semibold tracking-tight text-text-primary">
                Team Sign In
              </h1>
              <p className="mt-1 text-xs text-text-muted">
                Sign in with your assigned FEDONIX username and password.
              </p>
            </div>

            <LoginForm databaseConfigured={databaseConfigured} />
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-[11px] text-text-muted">
          Public registration is disabled. Contact the Super Admin for account
          provisioning or password reset.
        </p>
      </div>
    </div>
  );
}
