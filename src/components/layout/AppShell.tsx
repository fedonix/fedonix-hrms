"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownCircle,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  ChevronDown,
  FileCheck2,
  FolderKanban,
  Globe,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import type { UserRole } from "@/db/schema";
import type { BrandAssetPaths } from "@/lib/brand-assets";
import {
  getNavigationForRole,
  NAV_GROUPS,
  type NavIconKey,
} from "@/lib/navigation";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Badge } from "@/components/ui/Badge";

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  clients: Users,
  employees: UserCheck,
  vault: KeyRound,
  "project-finance": WalletCards,
  "company-finance": Building2,
  "company-expenses": Receipt,
  "company-income": ArrowDownCircle,
  "cash-register": BookOpen,
  salaries: Wallet,
  portfolio: Globe,
  handovers: FileCheck2,
  reports: BarChart3,
  audit: History,
  settings: Settings,
};

export interface ShellUser {
  publicId: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export function AppShell({
  user,
  brandAssets,
  children,
}: {
  user: ShellUser;
  brandAssets: BrandAssetPaths;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const navItems = getNavigationForRole(user.role);
  const isNavItemActive = (href: string, exact?: boolean) =>
    exact || href === "/"
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);

  const activeItem =
    navItems.find((item) => isNavItemActive(item.href, item.exact)) ??
    navItems[0];

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMobileOpen(false);
        setProfileMenuOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  function renderNavContent(onNavigate?: () => void) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex h-16 items-center justify-between border-b border-border-subtle px-5">
          <Link
            href="/"
            onClick={onNavigate}
            className="flex items-center focus-visible:outline-none"
          >
            <BrandLogo assets={brandAssets} variant="full" />
          </Link>
          {onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-bg-elevated hover:text-text-primary lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        >
          {NAV_GROUPS.map((group) => {
            const items = navItems.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  {group}
                </p>
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = ICON_MAP[item.icon];
                    const isActive = isNavItemActive(item.href, item.exact);

                    return (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={isActive ? "page" : undefined}
                          className={`group flex min-h-10 items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                            isActive
                              ? "bg-brand-muted text-text-primary border border-brand-primary/35"
                              : "text-text-secondary border border-transparent hover:bg-bg-elevated hover:text-text-primary"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive
                                  ? "text-brand-accent"
                                  : "text-text-muted group-hover:text-text-secondary"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.id === "settings" && user.role === "SUPER_ADMIN" && (
                            <span className="ml-2 rounded bg-brand-muted px-1.5 py-0.5 text-[10px] font-semibold text-brand-accent">
                              Admin
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-border-subtle p-3">
          <div className="rounded-lg border border-border-subtle bg-bg-canvas/70 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-text-primary">
                {user.displayName}
              </span>
              <Badge tone={user.role === "SUPER_ADMIN" ? "brand" : "neutral"}>
                {user.role === "SUPER_ADMIN" ? "Super Admin" : "Member"}
              </Badge>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-text-muted">
              @{user.username}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg-canvas text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-brand-primary focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-border-subtle bg-bg-surface lg:block">
        {renderNavContent()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-border-subtle bg-bg-surface shadow-2xl">
            {renderNavContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-screen min-w-0 flex-col overflow-x-hidden lg:pl-64">
        {/* Top Navigation Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border-subtle bg-bg-surface/90 px-4 backdrop-blur-md sm:px-6 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-text-secondary hover:border-border-strong hover:text-text-primary lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <BrandLogo assets={brandAssets} variant="compact" />
            </div>
            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <Briefcase className="h-4 w-4 text-brand-accent shrink-0" />
              <span className="truncate text-sm font-semibold text-text-primary">
                {activeItem?.label ?? "Dashboard"}
              </span>
              <span className="text-xs text-text-muted">/</span>
              <span className="text-xs text-text-muted">
                FEDONIX Internal Workspace
              </span>
            </div>
          </div>

          {/* User Profile Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              className="flex min-h-10 items-center gap-2.5 rounded-lg border border-border-subtle bg-bg-elevated px-3 py-1.5 text-left transition-colors hover:border-border-strong"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-muted text-xs font-bold text-brand-accent">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[140px] truncate text-xs font-semibold text-text-primary leading-tight">
                  {user.displayName}
                </span>
                <span className="block font-mono text-[10px] text-text-muted leading-tight">
                  @{user.username}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-text-muted" />
            </button>

            {profileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setProfileMenuOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-2 w-60 rounded-xl border border-border-subtle bg-bg-surface p-2 shadow-2xl"
                >
                  <div className="border-b border-border-subtle px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-text-primary">
                      {user.displayName}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-text-muted">
                      @{user.username}
                    </p>
                    <div className="mt-2">
                      <Badge
                        tone={user.role === "SUPER_ADMIN" ? "brand" : "info"}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {user.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "MEMBER"}
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    <Link
                      href="/settings"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Settings & Governance
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={handleSignOut}
                      className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-status-danger hover:bg-status-danger-bg disabled:opacity-50 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {signingOut ? "Signing out..." : "Sign out"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8"
        >
          {children}
        </main>

        <footer className="border-t border-border-subtle/70 px-4 py-3 text-center text-[11px] text-text-muted sm:px-6 lg:px-8 print:hidden">
          FEDONIX – Business Solutions · Internal Operations Platform
        </footer>
      </div>
    </div>
  );
}
