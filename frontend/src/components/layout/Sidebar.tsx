"use client";

import { tierLabel } from "@/lib/subscription-tier";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  LayoutDashboard,
  MessageSquare,
  Calendar,
  BarChart3,
  Briefcase,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Users,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { logoutAction } from "@/app/logout/actions";

type SidebarUser = {
  display_name: string | null;
  email: string;
  role: string;
  access_tier: string;
};

const navItems = [
  {
    href: "/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
  },
  {
    href: "/interviews",
    label: "Interviews",
    icon: MessageSquare,
  },
  {
    href: "/target-job",
    label: "Target Job",
    icon: Briefcase,
  },
  {
    href: "/resume",
    label: "Resume",
    icon: FileText,
  },
  {
    href: "/calendar",
    label: "Calendar",
    icon: Calendar,
  },
  {
    href: "/progress",
    label: "Progress",
    icon: BarChart3,
  },
];

const COLLAPSE_MS = 200; // matches the aside's duration-200

// Hover / keyboard-focus label shown next to an icon while the sidebar is
// collapsed. The parent must be `relative group`.
function Tip({ label }: { label: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-md bg-nav px-2.5 py-1.5 text-xs font-medium text-inverse opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {label}
    </span>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  collapsed,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  collapsed: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={collapsed ? label : undefined}
      className={cn(
        "group relative flex items-center whitespace-nowrap rounded-lg py-3 text-base font-medium transition-colors",
        collapsed ? "justify-center px-0" : "gap-4 px-4",
        active
          ? "bg-hover text-link border-r-4 border-cta"
          : "text-secondary hover:bg-hover",
      )}
    >
      <Icon className="w-5 h-5 shrink-0" />
      {collapsed ? <Tip label={label} /> : label}
    </Link>
  );
}

export function Sidebar({ user }: { user: SidebarUser }) {
  const pathname = usePathname();
  // `collapsed` is the target state; `compact` is what is drawn. Labels only
  // come back once the width animation has finished, so they never squeeze
  // into the narrow bar and spill out while it is still growing.
  const [collapsed, setCollapsed] = useState(false);
  const [labelsReady, setLabelsReady] = useState(true);
  const labelTimer = useRef<number | undefined>(undefined);
  const compact = collapsed || !labelsReady;

  useEffect(() => () => window.clearTimeout(labelTimer.current), []);

  function collapse() {
    window.clearTimeout(labelTimer.current);
    setLabelsReady(false);
    setCollapsed(true);
  }

  function expand() {
    window.clearTimeout(labelTimer.current);
    setCollapsed(false);
    labelTimer.current = window.setTimeout(
      () => setLabelsReady(true),
      COLLAPSE_MS,
    );
  }

  const showAdminLink = user.role === "ADMIN";

  const displayName = user.display_name?.trim() || user.email.split("@")[0];

  const plan = `${tierLabel(user.access_tier)} plan`;

  const accountPlan = user.role === "ADMIN" ? `Admin · ${plan}` : plan;

  async function handleSignOut() {
    await logoutAction();
  }

  return (
    <aside
      className={cn(
        "relative z-40 flex h-screen shrink-0 flex-col bg-card border-r border-line-subtle transition-[width] duration-200 motion-reduce:transition-none",
        collapsed ? "w-20" : "w-64",
      )}
    >
      {/* Logo + collapse toggle */}
      <div
        className={cn(
          "flex items-center h-24 border-b border-line-subtle",
          compact ? "justify-center" : "gap-3 px-4",
        )}
      >
        {compact ? (
          <button
            type="button"
            onClick={expand}
            aria-label="Expand sidebar"
            aria-expanded={false}
            className="group relative flex w-10 h-10 items-center justify-center rounded-xl bg-cta text-white"
          >
            {/* The logo turns into the expand icon on hover / focus. */}
            <Bot className="w-6 h-6 group-hover:hidden group-focus-visible:hidden" />
            <PanelLeftOpen className="hidden w-6 h-6 group-hover:block group-focus-visible:block" />
            <Tip label="Expand sidebar" />
          </button>
        ) : (
          <>
            <div className="flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-cta">
              <Bot className="w-6 h-6 text-white" />
            </div>

            <span className="min-w-0 truncate text-lg font-semibold text-primary">
              InterviewBot
            </span>

            <button
              type="button"
              onClick={collapse}
              aria-label="Collapse sidebar"
              aria-expanded
              className="ml-auto flex w-8 h-8 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-hover"
            >
              <PanelLeftClose className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {/* Navigation. Not scrollable while collapsed so tooltips can overflow. */}
      <nav
        className={cn(
          "flex-1 space-y-2 px-4 py-6",
          compact ? "overflow-visible" : "overflow-y-auto",
        )}
      >
        {navItems.map((item) => {
          const isActive =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);

          return (
            <NavLink
              key={item.href}
              href={item.href}
              label={item.label}
              icon={item.icon}
              active={isActive}
              collapsed={compact}
            />
          );
        })}

        {showAdminLink && (
          <NavLink
            href="/admin/users"
            label="Admin Users"
            icon={Users}
            active={pathname.startsWith("/admin")}
            collapsed={compact}
          />
        )}
      </nav>

      {/* New Practice Interview */}
      <div className="px-4 pb-6">
        <Link
          href="/interview/setup"
          aria-label={compact ? "New Practice Interview" : undefined}
          className={cn(
            "group relative flex items-center justify-center gap-2 whitespace-nowrap w-full py-3 bg-cta text-white text-sm font-medium rounded-lg hover:bg-cta-hover active:bg-cta-pressed transition-colors",
            compact ? "px-0" : "px-4",
          )}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {compact ? (
            <Tip label="New Practice Interview" />
          ) : (
            "New Practice Interview"
          )}
        </Link>
      </div>

      {/* Account */}
      <div
        className={cn(
          "border-t border-line-subtle py-3",
          compact ? "px-2" : "px-3",
        )}
      >
        {compact ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={expand}
              aria-label={`${displayName}, ${accountPlan}. Expand sidebar`}
              className="group relative flex w-10 h-10 items-center justify-center rounded-full bg-tinted text-sm font-semibold uppercase text-primary hover:bg-pressed"
            >
              {displayName.charAt(0)}
              <Tip label={`${displayName} · ${accountPlan}`} />
            </button>
          </div>
        ) : (
          <AccountMenu
            user={{
              name: displayName,
              plan: accountPlan,
            }}
            onSignOut={handleSignOut}
          />
        )}
      </div>
    </aside>
  );
}
