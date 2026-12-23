import Link from "next/link";
import { resolveBrandAssets } from "@/lib/brand-assets";
import { BrandLogo } from "@/components/brand/BrandLogo";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const brandAssets = resolveBrandAssets();

  return (
    <div className="flex min-h-screen flex-col bg-bg-canvas text-text-primary">
      <header className="sticky top-0 z-20 border-b border-border-subtle bg-bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/work" className="shrink-0">
            <BrandLogo assets={brandAssets} variant="full" />
          </Link>
          <nav aria-label="Public portfolio" className="flex items-center gap-4">
            <Link
              href="/work"
              className="text-xs font-semibold tracking-wide text-text-secondary transition-colors hover:text-brand-accent sm:text-sm"
            >
              Selected Work
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        {children}
      </main>

      <footer className="border-t border-border-subtle bg-bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-semibold text-text-secondary">
            FEDONIX – Business Solutions
          </span>
          <span>Websites · Custom Software · Digital Systems</span>
        </div>
      </footer>
    </div>
  );
}
