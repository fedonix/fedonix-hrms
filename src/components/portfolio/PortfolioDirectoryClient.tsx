"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Star,
} from "lucide-react";
import { formatCalendarDate } from "@/lib/dates";
import type {
  PortfolioFeaturedFilter,
  PortfolioFilterStatus,
} from "@/lib/validators/portfolio";
import {
  reorderPortfolioProjectsAction,
  toggleFeaturedPortfolioAction,
} from "@/server/actions/portfolio";
import type {
  PortfolioListItemDto,
  PortfolioListResult,
} from "@/server/queries/portfolio";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import {
  PortfolioFeaturedBadge,
  PortfolioStatusBadge,
} from "@/components/portfolio/PortfolioStatusBadge";

export function PortfolioDirectoryClient({
  data,
  filters,
  industries,
}: {
  data: PortfolioListResult;
  filters: {
    q: string;
    status: PortfolioFilterStatus;
    featured: PortfolioFeaturedFilter;
    industry: string;
  };
  industries: string[];
}) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();
  const [searchInput, setSearchInput] = useState(filters.q);
  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  function pushFilters(next: Partial<typeof filters> & { page?: number }) {
    const merged = {
      q: next.q ?? filters.q,
      status: next.status ?? filters.status,
      featured: next.featured ?? filters.featured,
      industry: next.industry ?? filters.industry,
      page: next.page ?? 1,
    };

    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ALL") params.set("status", merged.status);
    if (merged.featured !== "ALL") params.set("featured", merged.featured);
    if (merged.industry) params.set("industry", merged.industry);
    if (merged.page > 1) params.set("page", String(merged.page));

    const qs = params.toString();
    router.push(qs ? `/portfolio?${qs}` : "/portfolio");
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleReset() {
    setSearchInput("");
    router.push("/portfolio");
  }

  function handleToggleFeatured(item: PortfolioListItemDto) {
    setBanner(null);
    startTransition(async () => {
      const res = await toggleFeaturedPortfolioAction({
        portfolioPublicId: item.publicId,
        isFeatured: !item.isFeatured,
      });
      if (!res.ok) {
        setBanner({
          type: "error",
          text: res.error ?? "Could not update featured state.",
        });
        return;
      }
      setBanner({ type: "ok", text: res.message ?? "Updated." });
      router.refresh();
    });
  }

  function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= data.items.length) return;
    const reordered = [...data.items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved!);

    setBanner(null);
    startTransition(async () => {
      const res = await reorderPortfolioProjectsAction({
        orderedPublicIds: reordered.map((x) => x.publicId),
      });
      if (!res.ok) {
        setBanner({
          type: "error",
          text: res.error ?? "Could not update display order.",
        });
        return;
      }
      setBanner({ type: "ok", text: "Display order updated." });
      router.refresh();
    });
  }

  const hasActiveFilters =
    Boolean(filters.q) ||
    filters.status !== "ALL" ||
    filters.featured !== "ALL" ||
    Boolean(filters.industry);

  const statusTabs: Array<{
    key: PortfolioFilterStatus;
    label: string;
    count: number;
  }> = [
    { key: "ALL", label: "All", count: data.counts.all },
    { key: "DRAFT", label: "Drafts", count: data.counts.draft },
    { key: "PUBLISHED", label: "Published", count: data.counts.published },
    { key: "ARCHIVED", label: "Archived", count: data.counts.archived },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website Portfolio"
        description="Curate approved project snapshots for public showcase. Draft entries remain internal until explicitly approved and published."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Portfolio" },
        ]}
        badge={
          <Badge tone="brand">
            <Globe className="h-3 w-3" />
            {data.counts.published} Published
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/portfolio/share">
              <Button variant="secondary">
                <MessageCircle className="h-4 w-4" />
                WhatsApp Generator
              </Button>
            </Link>
            <Link href="/portfolio/new">
              <Button>
                <Plus className="h-4 w-4" />
                New Portfolio Entry
              </Button>
            </Link>
          </div>
        }
      />

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            banner.type === "ok"
              ? "border-status-positive/40 bg-status-positive-bg text-status-positive"
              : "border-status-danger/40 bg-status-danger-bg text-status-danger"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline opacity-80 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status tabs */}
      <div className="flex flex-wrap gap-2">
        {statusTabs.map((tab) => {
          const active = filters.status === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => pushFilters({ status: tab.key, page: 1 })}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "border-brand-primary bg-brand-muted text-brand-accent"
                  : "border-border-subtle bg-bg-surface text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
              }`}
            >
              <span>{tab.label}</span>
              <span className="rounded-full bg-bg-canvas/70 px-1.5 py-0.5 text-[11px] tabular-nums">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="relative sm:col-span-2 lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title, slug, industry, client label..."
              className="pl-9"
            />
          </div>

          <Select
            value={filters.industry}
            onChange={(e) => pushFilters({ industry: e.target.value, page: 1 })}
            aria-label="Filter by industry"
          >
            <option value="">All industries</option>
            {industries.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </Select>

          <div className="flex gap-2">
            <Select
              value={filters.featured}
              onChange={(e) =>
                pushFilters({
                  featured: e.target.value as PortfolioFeaturedFilter,
                  page: 1,
                })
              }
              aria-label="Filter by featured"
            >
              <option value="ALL">All entries</option>
              <option value="FEATURED">Featured only</option>
            </Select>
            <Button type="submit" variant="secondary">
              Filter
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleReset}
                title="Reset filters"
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            )}
          </div>
        </form>
      </Card>

      {/* Grid */}
      {data.items.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? "No portfolio entries match your filters"
              : "No portfolio entries yet"
          }
          description={
            hasActiveFilters
              ? "Try clearing your search or status filters to see other entries."
              : "Create your first portfolio draft from a completed project or as a standalone showcase."
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={handleReset}>
                Reset Filters
              </Button>
            ) : (
              <Link href="/portfolio/new">
                <Button>
                  <Plus className="h-4 w-4" />
                  New Portfolio Entry
                </Button>
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((item, idx) => (
              <Card
                key={item.publicId}
                className="flex flex-col overflow-hidden transition-colors hover:border-border-strong"
              >
                {/* Cover preview */}
                <Link
                  href={`/portfolio/${item.publicId}`}
                  className="relative block aspect-[16/10] w-full overflow-hidden border-b border-border-subtle bg-bg-elevated"
                >
                  {item.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.coverImageUrl}
                      alt={item.coverImageAlt ?? item.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-text-muted">
                      <ImageIcon className="h-6 w-6 text-brand-accent/60" />
                      <span className="text-[11px]">
                        No cover image (Stage 3)
                      </span>
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                    <PortfolioStatusBadge status={item.status} />
                    {item.isFeatured && <PortfolioFeaturedBadge />}
                  </div>
                </Link>

                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div>
                    <Link
                      href={`/portfolio/${item.publicId}`}
                      className="text-base font-semibold text-text-primary hover:text-brand-accent"
                    >
                      {item.title}
                    </Link>
                    <p className="mt-0.5 font-mono text-[11px] text-text-muted">
                      /{item.slug}
                    </p>
                    {item.tagline && (
                      <p className="mt-2 line-clamp-2 text-xs text-text-secondary">
                        {item.tagline}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {item.industry && <Badge tone="info">{item.industry}</Badge>}
                    {item.completedOn && (
                      <Badge tone="neutral">
                        {formatCalendarDate(item.completedOn)}
                      </Badge>
                    )}
                    {item.linkedProject && (
                      <Badge tone="neutral">
                        <FolderKanban className="h-3 w-3" />
                        {item.linkedProject.projectCode}
                      </Badge>
                    )}
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={item.isFeatured ? "secondary" : "ghost"}
                        onClick={() => handleToggleFeatured(item)}
                        disabled={isMutating || item.status === "ARCHIVED"}
                        title={
                          item.isFeatured
                            ? "Remove featured"
                            : "Mark as featured"
                        }
                        aria-label={
                          item.isFeatured
                            ? `Remove ${item.title} from featured`
                            : `Mark ${item.title} as featured`
                        }
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${item.isFeatured ? "fill-current text-brand-accent" : ""}`}
                        />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleMove(idx, -1)}
                        disabled={isMutating || idx === 0 || hasActiveFilters}
                        title="Move earlier"
                        aria-label="Move earlier"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleMove(idx, 1)}
                        disabled={
                          isMutating ||
                          idx === data.items.length - 1 ||
                          hasActiveFilters
                        }
                        title="Move later"
                        aria-label="Move later"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <div className="flex items-center gap-2">
                      {item.projectUrl && (
                        <a
                          href={item.projectUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle text-text-muted hover:text-text-primary"
                          title="Open live URL"
                          aria-label={`Open live site for ${item.title}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <Link href={`/portfolio/${item.publicId}`}>
                        <Button size="sm" variant="secondary">
                          Manage
                        </Button>
                      </Link>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <Card>
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              totalItems={data.total}
              pageSize={data.pageSize}
              onPageChange={(nextPage) => pushFilters({ page: nextPage })}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
