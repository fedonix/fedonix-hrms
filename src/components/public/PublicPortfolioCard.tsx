import Link from "next/link";
import { ArrowUpRight, Calendar, Image as ImageIcon, Sparkles } from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import type { PublicPortfolioSummaryDto } from "@/server/queries/portfolio-public";
import { Badge } from "@/components/ui/Badge";

export function PublicPortfolioCard({
  entry,
}: {
  entry: PublicPortfolioSummaryDto;
}) {
  return (
    <Link
      href={`/work/${entry.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-bg-surface transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-primary/60 hover:shadow-[var(--shadow-brand-glow)]"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-border-subtle bg-bg-elevated">
        {entry.coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={entry.coverImage.secureUrl}
            alt={entry.coverImage.altText}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-text-muted">
            <ImageIcon className="h-7 w-7 opacity-50" />
          </div>
        )}
        {entry.isFeatured && (
          <div className="absolute left-3 top-3">
            <Badge tone="brand">
              <Sparkles className="h-3 w-3" />
              Featured
            </Badge>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight text-text-primary transition-colors group-hover:text-brand-accent sm:text-lg">
            {entry.title}
          </h2>
          <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand-accent" />
        </div>

        {entry.tagline && (
          <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary sm:text-sm">
            {entry.tagline}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {entry.industry && <Badge tone="info">{entry.industry}</Badge>}
          {entry.publicClientLabel && (
            <Badge tone="neutral">{entry.publicClientLabel}</Badge>
          )}
          {entry.services.slice(0, 3).map((srv) => (
            <Badge key={srv} tone="neutral">
              {srv}
            </Badge>
          ))}
        </div>

        {entry.completedOn && (
          <p className="mt-auto flex items-center gap-1.5 pt-2 text-[11px] text-text-muted">
            <Calendar className="h-3 w-3" />
            Delivered {formatCalendarDate(entry.completedOn)}
          </p>
        )}
      </div>
    </Link>
  );
}
