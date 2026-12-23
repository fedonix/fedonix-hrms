import {
  Calendar,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Sparkles,
} from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import { Badge } from "@/components/ui/Badge";

export interface PortfolioPreviewData {
  title: string;
  tagline: string | null;
  summary: string;
  industry: string | null;
  publicClientLabel: string | null;
  services: string[];
  technologies: string[];
  projectUrl: string | null;
  completedOn: string | null;
  isFeatured: boolean;
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  galleryImages?: Array<{
    publicId: string;
    secureUrl: string;
    altText: string | null;
    caption: string | null;
  }>;
}

/**
 * Renders the exact public-facing portfolio case view using ONLY allow-listed
 * public fields. Used inside the authenticated editor/detail preview so
 * operators inspect what will be published before confirming approval.
 */
export function PortfolioPublicPreview({
  entry,
}: {
  entry: PortfolioPreviewData;
}) {
  const paragraphs = entry.summary
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <article className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-canvas text-text-primary">
      {/* Cover hero */}
      <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-border-subtle bg-bg-elevated">
        {entry.coverImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={entry.coverImageUrl}
            alt={entry.coverImageAlt ?? entry.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-text-muted">
            <ImageIcon className="h-8 w-8 text-brand-accent/70" />
            <p className="text-xs font-medium">
              No cover image uploaded yet
            </p>
            <p className="text-[11px] opacity-80">
              Cover &amp; gallery image uploads are enabled in Stage 3.
            </p>
          </div>
        )}
      </div>

      <div className="space-y-6 p-5 sm:p-8">
        {/* Header meta */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {entry.isFeatured && (
              <Badge tone="brand">
                <Sparkles className="h-3 w-3" />
                Featured Work
              </Badge>
            )}
            {entry.industry && <Badge tone="info">{entry.industry}</Badge>}
            {entry.publicClientLabel && (
              <Badge tone="neutral">{entry.publicClientLabel}</Badge>
            )}
            {entry.completedOn && (
              <span className="inline-flex items-center gap-1 text-xs text-text-muted">
                <Calendar className="h-3.5 w-3.5" />
                {formatCalendarDate(entry.completedOn)}
              </span>
            )}
          </div>

          <h2 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
            {entry.title}
          </h2>
          {entry.tagline && (
            <p className="text-sm text-text-secondary leading-relaxed">
              {entry.tagline}
            </p>
          )}
        </div>

        {/* Summary */}
        <div className="space-y-3 text-sm leading-relaxed text-text-secondary">
          {paragraphs.length > 0 ? (
            paragraphs.map((p, idx) => (
              <p key={idx} className="whitespace-pre-line">
                {p}
              </p>
            ))
          ) : (
            <p className="whitespace-pre-line">{entry.summary}</p>
          )}
        </div>

        {/* Services & Tech */}
        {(entry.services.length > 0 || entry.technologies.length > 0) && (
          <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-5 sm:grid-cols-2">
            {entry.services.length > 0 && (
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  <Layers className="h-3.5 w-3.5" />
                  Services Provided
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {entry.services.map((srv) => (
                    <Badge key={srv} tone="neutral">
                      {srv}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            {entry.technologies.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Technologies Used
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {entry.technologies.map((tech) => (
                    <Badge key={tech} tone="brand">
                      {tech}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Gallery preview */}
        {entry.galleryImages && entry.galleryImages.length > 0 && (
          <div className="space-y-3 border-t border-border-subtle pt-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Project Gallery
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {entry.galleryImages.map((img) => (
                <figure
                  key={img.publicId}
                  className="overflow-hidden rounded-xl border border-border-subtle bg-bg-surface"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.secureUrl}
                    alt={img.altText ?? entry.title}
                    className="aspect-[16/10] w-full object-cover"
                  />
                  {img.caption && (
                    <figcaption className="px-3 py-2 text-xs text-text-muted">
                      {img.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </div>
        )}

        {/* Live URL CTA */}
        {entry.projectUrl && (
          <div className="border-t border-border-subtle pt-5">
            <a
              href={entry.projectUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-brand-primary/60 bg-brand-muted px-4 py-2 text-xs font-semibold text-brand-accent transition-colors hover:bg-brand-primary hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Visit Live Website
            </a>
          </div>
        )}
      </div>
    </article>
  );
}
