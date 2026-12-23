"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ClipboardCheck,
  FolderKanban,
  Globe,
  RotateCcw,
  Search,
  Server,
} from "lucide-react";
import { formatIstDateTime } from "@/lib/dates";
import {
  HANDOVER_STATUS_LABELS,
  type HandoverFilterStatus,
} from "@/lib/validators/handovers";
import type { HandoverListResult } from "@/server/queries/handovers";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";

const STATUS_TONE: Record<
  "NOT_STARTED" | "IN_PROGRESS" | "READY_FOR_HANDOVER" | "COMPLETED",
  "neutral" | "info" | "warning" | "positive"
> = {
  NOT_STARTED: "neutral",
  IN_PROGRESS: "info",
  READY_FOR_HANDOVER: "warning",
  COMPLETED: "positive",
};

export function HandoversDirectoryClient({
  data,
  filters,
}: {
  data: HandoverListResult;
  filters: { q: string; status: HandoverFilterStatus };
}) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(filters.q);

  function pushFilters(next: Partial<typeof filters> & { page?: number }) {
    const merged = {
      q: next.q ?? filters.q,
      status: next.status ?? filters.status,
      page: next.page ?? 1,
    };
    const params = new URLSearchParams();
    if (merged.q.trim()) params.set("q", merged.q.trim());
    if (merged.status !== "ALL") params.set("status", merged.status);
    if (merged.page > 1) params.set("page", String(merged.page));
    const qs = params.toString();
    router.push(qs ? `/handovers?${qs}` : "/handovers");
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    pushFilters({ q: searchInput, page: 1 });
  }

  function handleReset() {
    setSearchInput("");
    router.push("/handovers");
  }

  const tabs: Array<{
    key: HandoverFilterStatus;
    label: string;
    count: number;
  }> = [
    { key: "ALL", label: "All", count: data.counts.all },
    { key: "NOT_STARTED", label: "Not started", count: data.counts.notStarted },
    { key: "IN_PROGRESS", label: "In progress", count: data.counts.inProgress },
    { key: "READY_FOR_HANDOVER", label: "Ready", count: data.counts.ready },
    { key: "COMPLETED", label: "Completed", count: data.counts.completed },
  ];

  const hasActiveFilters = Boolean(filters.q) || filters.status !== "ALL";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Project Handovers"
        description="Track client handovers, deliverables, hosting/domain details, training, and Credential Vault references."
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Handovers" },
        ]}
        badge={
          <Badge tone="brand">
            <ClipboardCheck className="h-3 w-3" />
            {data.counts.completed}/{data.counts.all} Completed
          </Badge>
        }
        actions={
          <Link href="/projects">
            <Button variant="secondary">
              <FolderKanban className="h-4 w-4" />
              Browse Projects
            </Button>
          </Link>
        }
      />

      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = filters.status === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => pushFilters({ status: tab.key, page: 1 })}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "border-brand-primary bg-brand-muted text-brand-accent"
                  : "border-border-subtle bg-bg-surface text-text-secondary hover:bg-bg-elevated"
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

      <Card className="p-4">
        <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search project code, project name, client, domain, hosting..."
              className="pl-9"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary">
              Search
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

      {data.items.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? "No handovers match your filters"
              : "No project handovers initialized yet"
          }
          description={
            hasActiveFilters
              ? "Try clearing your search or status filter."
              : "Open any project workspace and go to its Handover tab to initialize a checklist."
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={handleReset}>
                Reset Filters
              </Button>
            ) : (
              <Link href="/projects">
                <Button>Open Projects</Button>
              </Link>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-border-subtle">
            {data.items.map((item) => (
              <div
                key={item.publicId}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/projects/${item.project.publicId}/handover`}
                      className="text-sm font-semibold text-text-primary hover:text-brand-accent"
                    >
                      {item.project.projectCode} — {item.project.name}
                    </Link>
                    <Badge tone={STATUS_TONE[item.status]}>
                      {HANDOVER_STATUS_LABELS[item.status]}
                    </Badge>
                    {item.project.isArchived && (
                      <Badge tone="neutral">Archived Project</Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                    <span>
                      Client: {item.client.displayName} ({item.client.clientCode})
                    </span>
                    {item.domainName && (
                      <span className="inline-flex items-center gap-1">
                        <Globe className="h-3 w-3" />
                        {item.domainName}
                      </span>
                    )}
                    {item.hostingProvider && (
                      <span className="inline-flex items-center gap-1">
                        <Server className="h-3 w-3" />
                        {item.hostingProvider}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3 text-brand-accent" />
                      {item.doneItems}/{item.totalItems} items done
                      {item.openRequiredItems > 0
                        ? ` (${item.openRequiredItems} required open)`
                        : ""}
                    </span>
                    <span>Updated {formatIstDateTime(item.updatedAt)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link href={`/projects/${item.project.publicId}/handover`}>
                    <Button size="sm" variant="secondary">
                      Open Handover
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            totalItems={data.total}
            pageSize={data.pageSize}
            onPageChange={(nextPage) => pushFilters({ page: nextPage })}
          />
        </Card>
      )}
    </div>
  );
}
