import type { UserRole } from "@/db/schema";

export type NavIconKey =
  | "dashboard"
  | "projects"
  | "clients"
  | "vault"
  | "project-finance"
  | "company-finance"
  | "salaries"
  | "portfolio"
  | "handovers"
  | "reports"
  | "audit"
  | "settings";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  group: "Overview" | "Operations" | "Finance" | "Governance";
  phaseLabel?: string;
  superAdminOnly?: boolean;
  adminBadge?: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/",
    icon: "dashboard",
    group: "Overview",
  },
  {
    id: "projects",
    label: "Projects",
    href: "/projects",
    icon: "projects",
    group: "Operations",
    phaseLabel: "Phase 2",
  },
  {
    id: "clients",
    label: "Clients",
    href: "/clients",
    icon: "clients",
    group: "Operations",
    phaseLabel: "Phase 2",
  },
  {
    id: "vault",
    label: "Credential Vault",
    href: "/vault",
    icon: "vault",
    group: "Operations",
    phaseLabel: "Phase 3",
  },
  {
    id: "portfolio",
    label: "Portfolio",
    href: "/portfolio",
    icon: "portfolio",
    group: "Operations",
    phaseLabel: "Phase 6",
  },
  {
    id: "handovers",
    label: "Handover Documents",
    href: "/handovers",
    icon: "handovers",
    group: "Operations",
    phaseLabel: "Phase 7",
  },
  {
    id: "project-finance",
    label: "Project Finance",
    href: "/finance/projects",
    icon: "project-finance",
    group: "Finance",
    phaseLabel: "Phase 4",
  },
  {
    id: "company-finance",
    label: "Company Finance",
    href: "/finance/company",
    icon: "company-finance",
    group: "Finance",
    phaseLabel: "Phase 5",
  },
  {
    id: "salaries",
    label: "Salaries",
    href: "/salaries",
    icon: "salaries",
    group: "Finance",
    phaseLabel: "Phase 5",
  },
  {
    id: "reports",
    label: "Reports",
    href: "/reports",
    icon: "reports",
    group: "Finance",
    phaseLabel: "Phase 5",
  },
  {
    id: "audit",
    label: "Audit History",
    href: "/audit",
    icon: "audit",
    group: "Governance",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    icon: "settings",
    group: "Governance",
    adminBadge: "Admin Controls",
  },
];

export const NAV_GROUPS = [
  "Overview",
  "Operations",
  "Finance",
  "Governance",
] as const;

export function getNavigationForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly && role !== "SUPER_ADMIN") {
      return false;
    }
    return true;
  });
}
