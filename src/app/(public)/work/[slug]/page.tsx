import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getPublicSiteUrl } from "@/lib/env";
import { getPublicPortfolioBySlug } from "@/server/queries/portfolio-public";
import { PortfolioPublicPreview } from "@/components/portfolio/PortfolioPublicPreview";

export const dynamic = "force-dynamic";

function tryPublicOrigin(): string | undefined {
  try {
    return getPublicSiteUrl();
  } catch {
    return undefined;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = await getPublicPortfolioBySlug(slug);
  if (!entry) {
    return {
      title: "Project Not Found",
      robots: { index: false, follow: false },
    };
  }

  const origin = tryPublicOrigin();
  const canonical = origin ? `${origin}/work/${entry.slug}` : undefined;
  const description =
    entry.tagline ?? entry.summary.slice(0, 155).replace(/\s+/g, " ");

  return {
    title: entry.title,
    description,
    robots: { index: true, follow: true },
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      title: `${entry.title} | FEDONIX – Business Solutions`,
      description,
      type: "article",
      ...(canonical ? { url: canonical } : {}),
      ...(entry.coverImage
        ? {
            images: [
              {
                url: entry.coverImage.secureUrl,
                alt: entry.coverImage.altText,
                ...(entry.coverImage.width
                  ? { width: entry.coverImage.width }
                  : {}),
                ...(entry.coverImage.height
                  ? { height: entry.coverImage.height }
                  : {}),
              },
            ],
          }
        : {}),
    },
  };
}

export default async function PublicPortfolioDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = await getPublicPortfolioBySlug(slug);
  if (!entry) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <Link
        href="/work"
        className="inline-flex items-center gap-2 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Selected Work
      </Link>

      <PortfolioPublicPreview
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
    </div>
  );
}
