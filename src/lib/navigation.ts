import type { UserRole } from "@/db/schema";

export type NavIconKey =
  | "dashboard"
  | "projects"
  | "credentials"
  | "company-finance"
  | "users";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  group: "Workspace" | "Administration";
  exact?: boolean;
  superAdminOnly?: boolean;
  adminBadge?: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/",
    icon: "dashboard",
    group: "Workspace",
    exact: true,
  },
  {
    id: "projects",
    label: "Projects",
    href: "/projects",
    icon: "projects",
    group: "Workspace",
  },
  {
    id: "credentials",
    label: "Credentials",
    href: "/credentials",
    icon: "credentials",
    group: "Workspace",
  },
  {
    id: "company-finance",
    label: "Company Finance",
    href: "/company-finance",
    icon: "company-finance",
    group: "Workspace",
  },
  {
    id: "users",
    label: "Users",
    href: "/users",
    icon: "users",
    group: "Administration",
    superAdminOnly: true,
    adminBadge: "Super Admin",
  },
];

export const NAV_GROUPS = ["Workspace", "Administration"] as const;

export function getNavigationForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly && role !== "SUPER_ADMIN") {
      return false;
    }
    return true;
  });
}
