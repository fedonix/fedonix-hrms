import { resolveBrandAssets } from "@/lib/brand-assets";
import { requirePageUser } from "@/server/auth/guards";
import { AppShell } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageUser();
  const brandAssets = resolveBrandAssets();

  return (
    <AppShell
      brandAssets={brandAssets}
      user={{
        publicId: user.publicId,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
      }}
    >
      {children}
    </AppShell>
  );
}
