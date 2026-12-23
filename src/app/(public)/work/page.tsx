import type { Metadata } from "next";
import { Globe } from "lucide-react";
import { getPublicSiteUrl } from "@/lib/env";
import { listPublicPortfolioEntries } from "@/server/queries/portfolio-public";
import { PublicPortfolioCard } from "@/components/public/PublicPortfolioCard";

export const dynamic = "force-dynamic";

function tryPublicOrigin(): string | undefined {
  try {
    return getPublicSiteUrl();
  } catch {
    return undefined;
  }
}

export function generateMetadata(): Metadata {
  const origin = tryPublicOrigin();
  const canonical = origin ? `${origin}/work` : undefined;
  return {
    title: "Selected Work",
    description:
      "Explore completed websites and custom digital solutions delivered by FEDONIX – Business Solutions.",
    robots: { index: true, follow: true },
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      title: "Selected Work | FEDONIX – Business Solutions",
      description:
        "Websites, web applications, and digital platforms delivered by FEDONIX.",
      type: "website",
      ...(canonical ? { url: canonical } : {}),
    },
  };
}

export default async function PublicWorkGalleryPage() {
  const entries = await listPublicPortfolioEntries();
  const featured = entries.filter((e) => e.isFeatured);
  const standard = entries.filter((e) => !e.isFeatured);

  return (
    <div className="space-y-12">
      <section className="space-y-4 border-b border-border-subtle pb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-accent">
          Portfolio
        </p>
        <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-text-primary sm:text-4xl">
          Selected websites and digital platforms crafted by FEDONIX.
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-text-secondary sm:text-base">
          Every project below is built for speed, reliability, and clear
          business outcomes.
        </p>
      </section>

      {entries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-bg-surface/60 px-6 py-16 text-center">
          <Globe className="h-8 w-8 text-brand-accent/70" />
          <h2 className="mt-4 text-base font-semibold text-text-primary">
            Portfolio showcase coming soon
          </h2>
          <p className="mt-1.5 max-w-md text-xs text-text-muted">
            Published client case studies will appear here once approved.
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {featured.length > 0 && (
            <section aria-labelledby="featured-work-heading" className="space-y-5">
              <h2
                id="featured-work-heading"
                className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted"
              >
                Featured Projects
              </h2>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {featured.map((entry) => (
                  <PublicPortfolioCard key={entry.slug} entry={entry} />
                ))}
              </div>
            </section>
          )}

          {standard.length > 0 && (
            <section aria-labelledby="all-work-heading" className="space-y-5">
              {featured.length > 0 && (
                <h2
                  id="all-work-heading"
                  className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted"
                >
                  More Projects
                </h2>
              )}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {standard.map((entry) => (
                  <PublicPortfolioCard key={entry.slug} entry={entry} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
