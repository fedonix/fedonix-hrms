"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardCheck,
  FolderKanban,
  Globe,
  IndianRupee,
  KeyRound,
  LayoutGrid,
} from "lucide-react";
import type { ProjectWorkspaceHeaderDto } from "@/server/queries/projects";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProjectStatusBadge } from "@/components/ui/ProjectStatusBadge";

/**
 * Extensible workspace tab registry. Future phases (3: Credential Vault,
 * 4: Project Finance, 7: Portfolio & Handovers) append additive sub-routes here
 * without modifying the Phase 2 Overview page.
 */
function getProjectWorkspaceTabs(publicId: string) {
  return [
    {
      id: "overview",
      label: "Project Details",
      href: `/projects/${publicId}`,
      icon: LayoutGrid,
      exact: true,
    },
    {
      id: "credentials",
      label: "Credentials",
      href: `/projects/${publicId}/credentials`,
      icon: KeyRound,
      exact: false,
    },
    {
      id: "finance",
      label: "Finance",
      href: `/projects/${publicId}/finance`,
      icon: IndianRupee,
      exact: false,
    },
    {
      id: "portfolio",
      label: "Portfolio",
      href: `/projects/${publicId}/portfolio`,
      icon: Globe,
      exact: false,
    },
    {
      id: "handover",
      label: "Handover",
      href: `/projects/${publicId}/handover`,
      icon: ClipboardCheck,
      exact: false,
    },
  ] as const;
}

export function ProjectWorkspaceHeader({
  project,
}: {
  project: ProjectWorkspaceHeaderDto;
}) {
  const pathname = usePathname();
  const tabs = getProjectWorkspaceTabs(project.publicId);

  return (
    <div className="space-y-4">
      <PageHeader
        title={project.name}
        description={`Client: ${project.client.displayName} (${project.client.clientCode})${
          project.projectType ? ` · ${project.projectType}` : ""
        }`}
        breadcrumbs={[
          { label: "Dashboard", href: "/" },
          { label: "Projects", href: "/projects" },
          { label: project.projectCode },
        ]}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">
              <FolderKanban className="h-3 w-3" />
              <span className="font-mono">{project.projectCode}</span>
            </Badge>
            <ProjectStatusBadge status={project.status} />
            {project.isArchived && <Badge tone="warning">Archived</Badge>}
          </div>
        }
        actions={
          <Link
            href={`/clients/${project.client.publicId}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated px-3.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
          >
            View Client ({project.client.clientCode})
          </Link>
        }
      />

      {/* Workspace Sub-Navigation Strip (Ready for Phases 3, 4, 7 additive routes) */}
      <nav
        aria-label="Project workspace sections"
        className="flex flex-wrap items-center gap-2 border-b border-border-subtle pb-3"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.exact
            ? pathname === tab.href
            : pathname.startsWith(tab.href);

          return (
            <Link
              key={tab.id}
              href={tab.href}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
                isActive
                  ? "border-brand-primary/40 bg-brand-muted text-text-primary"
                  : "border-transparent text-text-muted hover:bg-bg-elevated hover:text-text-primary"
              }`}
            >
              <Icon className="h-3.5 w-3.5 text-brand-accent" />
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
