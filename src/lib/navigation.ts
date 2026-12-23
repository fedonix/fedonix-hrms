import type { UserRole } from "@/db/schema";

export type NavIconKey =
  | "dashboard"
  | "projects"
  | "clients"
  | "employees"
  | "vault"
  | "project-finance"
  | "company-finance"
  | "company-expenses"
  | "company-income"
  | "cash-register"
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
  exact?: boolean;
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
    exact: true,
  },
  {
    id: "projects",
    label: "Projects",
    href: "/projects",
    icon: "projects",
    group: "Operations",
  },
  {
    id: "clients",
    label: "Clients",
    href: "/clients",
    icon: "clients",
    group: "Operations",
  },
  {
    id: "employees",
    label: "Employees",
    href: "/employees",
    icon: "employees",
    group: "Operations",
  },
  {
    id: "vault",
    label: "Credential Vault",
    href: "/credentials",
    icon: "vault",
    group: "Operations",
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
    id: "company-finance",
    label: "Company Finance",
    href: "/finance",
    icon: "company-finance",
    group: "Finance",
    exact: true,
  },
  {
    id: "project-finance",
    label: "Project Finance",
    href: "/finance/projects",
    icon: "project-finance",
    group: "Finance",
  },
  {
    id: "company-expenses",
    label: "Company Expenses",
    href: "/finance/company-expenses",
    icon: "company-expenses",
    group: "Finance",
  },
  {
    id: "company-income",
    label: "Other Income",
    href: "/finance/income",
    icon: "company-income",
    group: "Finance",
  },
  {
    id: "cash-register",
    label: "Cash Register",
    href: "/finance/cash-register",
    icon: "cash-register",
    group: "Finance",
  },
  {
    id: "salaries",
    label: "Salaries",
    href: "/finance/salaries",
    icon: "salaries",
    group: "Finance",
  },
  {
    id: "reports",
    label: "Reports",
    href: "/finance/reports",
    icon: "reports",
    group: "Finance",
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
