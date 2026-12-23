import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicShareByToken } from "@/server/queries/portfolio-public";
import { PortfolioPublicPreview } from "@/components/portfolio/PortfolioPublicPreview";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const share = await getPublicShareByToken(token);
  const firstCover = share?.items[0]?.coverImage;

  return {
    title: "Curated Project Showcase",
    description:
      "Selected projects shared by FEDONIX – Business Solutions.",
    robots: { index: false, follow: false },
    openGraph: {
      title: "Curated Project Showcase | FEDONIX – Business Solutions",
      description:
        "Selected websites and software solutions delivered by FEDONIX.",
      type: "website",
      ...(firstCover
        ? {
            images: [
              {
                url: firstCover.secureUrl,
                alt: firstCover.altText,
              },
            ],
          }
        : {}),
    },
  };
}

export default async function PublicSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const share = await getPublicShareByToken(token);

  if (!share) {
    notFound();
  }

  return (
    <div className="space-y-10">
      <section className="space-y-2 border-b border-border-subtle pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-accent">
          Curated Showcase
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Selected Projects by FEDONIX
        </h1>
        <p className="max-w-2xl text-sm text-text-secondary">
          Prepared for your review. Each project below reflects approved public
          highlights.
        </p>
      </section>

      <div className="space-y-10">
        {share.items.map((entry) => (
          <PortfolioPublicPreview
            key={entry.slug}
            entry={{
              title: entry.title,
              tagline: entry.tagline,
              summary: entry.summary,
              industry: entry.industry,
              publicClientLabel: entry.publicClientLabel,
              services: entry.services,
              technologies: entry.technologies,
              projectUrl: entry.projectUrl,
              completedOn: entry.completedOn,
              isFeatured: entry.isFeatured,
              coverImageUrl: entry.coverImage?.secureUrl ?? null,
              coverImageAlt: entry.coverImage?.altText ?? null,
              galleryImages: entry.galleryImages.map((img, i) => ({
                publicId: `${entry.slug}-${i}`,
                secureUrl: img.secureUrl,
                altText: img.altText,
                caption: img.caption,
              })),
            }}
          />
        ))}
      </div>
    </div>
  );
}
