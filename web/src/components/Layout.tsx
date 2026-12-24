import {
  BookOpen,
  Building2,
  CalendarDays,
  CalendarHeart,
  CalendarRange,
  CircleHelp,
  DatabaseBackup,
  Trophy,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageCircle,
  Newspaper,
  School,
  Settings,
  ShieldAlert,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import type { CommunityMe } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import { turnAlertsOff } from "../lib/alerts";
import { okToLeave } from "../lib/unsaved";
import { cx, initials } from "./ui";

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number };

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const { data: community } = useApi<CommunityMe>(["community-me"], "/community/me", 30_000);

  // Close the mobile menu on navigation and with Escape.
  useEffect(() => setOpen(false), [location.key]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const groups: { title?: string; items: Item[] }[] = [
    { items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard, end: true }] },
    {
      title: "Community",
      items: [
        { to: "/feed", label: "News feed", icon: Newspaper },
        { to: "/chat", label: "Chat", icon: MessageCircle, count: community?.unread },
        { to: "/events", label: "Events", icon: CalendarHeart },
      ],
    },
    {
      title: "Teaching",
      items: [
        { to: "/timetable", label: isAdmin ? "Timetable" : "My timetable", icon: CalendarDays },
        { to: "/reports", label: isAdmin ? "Session reports" : "My reports", icon: FileText },
        { to: "/classes", label: isAdmin ? "Classes" : "My classes", icon: School },
        { to: "/students", label: "Students", icon: GraduationCap },
        { to: "/schools", label: "Schools", icon: Building2 },
        { to: "/curriculum", label: "Curriculum", icon: BookOpen },
        { to: "/help", label: "Help", icon: CircleHelp },
      ],
    },
    ...(isAdmin
      ? [
          {
            title: "Administration",
            items: [
              { to: "/attendance", label: "Staff attendance", icon: ListChecks },
              { to: "/results", label: "Results", icon: ClipboardCheck },
              { to: "/terms", label: "Terms", icon: CalendarRange },
              { to: "/users", label: "Instructors & staff", icon: Users },
              { to: "/moderation", label: "Reports & penalties", icon: ShieldAlert, count: community?.waiting },
              { to: "/leaderboard", label: "Leaderboard", icon: Trophy },
              { to: "/backup", label: "Backup", icon: DatabaseBackup },
              { to: "/settings", label: "Grading & settings", icon: Settings },
            ],
          },
        ]
      : []),
  ];

  const brand = (
    <div className="flex-1 bg-white px-5 pb-4 pt-5">
      <img src="/logo-full.webp" alt="BeSTEM Innovation Hub" className="h-14 w-auto object-contain" />
      <div className="mt-2 text-xs font-medium text-brand-900">BeSTEM Management System</div>
    </div>
  );

  const nav = (
    <nav className="scrollbar-thin flex flex-1 flex-col overflow-y-auto px-3 pb-3 pt-4" aria-label="Main">
      <div className="space-y-6">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.title && <div className="mb-1.5 px-3 text-xs font-medium text-brand-100">{g.title}</div>}
            <ul className="space-y-0.5">
              {g.items.map(({ to, label, icon: Icon, end, count }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      cx(
                        "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
                        isActive ? "bg-white text-brand-800 shadow-soft" : "text-white hover:bg-white/15",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={cx("h-[18px] w-[18px] shrink-0", isActive ? "text-brand-600" : "text-brand-200 group-hover:text-white")} />
                        {label}
                        {!!count && (
                          <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                            {count}
                            <span className="sr-only"> waiting</span>
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );

  const account = (
    <div className="border-t border-white/10 p-3">
      <div className="flex items-center gap-1">
        <NavLink
          to="/account"
          title="My account"
          className={({ isActive }) =>
            cx(
              "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-white/10",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
              isActive && "bg-white/10",
            )
          }
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-xs font-semibold text-white">
            {initials(user?.name)}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-medium text-white">{user?.name}</span>
            <span className="block text-xs text-brand-100">{isAdmin ? "Administrator" : "Instructor"}</span>
          </span>
        </NavLink>
        <button
          onClick={async () => {
            if (!okToLeave()) return;
            // Otherwise the next person on this phone would see alerts meant for this one.
            await turnAlertsOff().catch(() => undefined);
            logout();
          }}
          title="Sign out"
          aria-label="Sign out"
          className="rounded-lg p-2 text-brand-200 transition hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex print:block">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 print:!hidden flex-col bg-gradient-to-b from-brand-700 to-brand-950 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="flex">{brand}</div>
        {nav}
        {account}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/85 px-4 py-2.5 backdrop-blur lg:hidden print:hidden">
        <div className="flex items-center gap-2">
          <img src="/logo-full.webp" alt="BeSTEM Innovation Hub" className="h-8 w-auto object-contain" />
        </div>
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Open menu" aria-expanded={open}>
          <span className="relative block">
            <Menu className="h-5 w-5" />
            {!!(community?.unread || community?.waiting) && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white" />}
          </span>
        </button>
      </header>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-72 max-w-[85vw] flex-col bg-gradient-to-b from-brand-700 to-brand-950 shadow-pop animate-slide-in">
            <div className="flex items-center justify-between bg-white pr-3">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            {account}
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-10">
        <div key={location.pathname} className="mx-auto max-w-7xl animate-fade-in">
          {children}
        </div>
      </main>
    </div>
  );
}
