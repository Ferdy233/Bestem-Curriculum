import {
  BookOpen,
  Building2,
  CalendarDays,
  CalendarHeart,
  CalendarRange,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  School,
  Settings,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { cx } from "./ui";

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean };

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  // Close the mobile menu on navigation and with Escape.
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const groups: { title?: string; items: Item[] }[] = [
    { items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard, end: true }] },
    {
      title: "Teaching",
      items: [
        { to: "/timetable", label: isAdmin ? "Timetable" : "My timetable", icon: CalendarDays },
        { to: "/reports", label: isAdmin ? "Session reports" : "My reports", icon: FileText },
        { to: "/events", label: "Events", icon: CalendarHeart },
        { to: "/classes", label: isAdmin ? "Classes" : "My classes", icon: School },
        { to: "/students", label: "Students", icon: GraduationCap },
        { to: "/schools", label: "Schools", icon: Building2 },
        { to: "/curriculum", label: "Curriculum", icon: BookOpen },
      ],
    },
    ...(isAdmin
      ? [
          {
            title: "Administration",
            items: [
              { to: "/results", label: "Results", icon: ClipboardCheck },
              { to: "/terms", label: "Terms", icon: CalendarRange },
              { to: "/users", label: "Instructors & staff", icon: Users },
              { to: "/settings", label: "Grading & settings", icon: Settings },
            ],
          },
        ]
      : []),
  ];

  const brand = (
    <div className="flex items-center gap-3 px-5 py-5">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white shadow-soft ring-1 ring-slate-200">
        <img src="/logo-mark.png" alt="" className="h-6 w-6 object-contain" />
      </div>
      <div className="leading-tight">
        <div className="font-semibold tracking-tight text-slate-900">BeSTEM</div>
        <div className="text-xs text-slate-500">Curriculum Manager</div>
      </div>
    </div>
  );

  const nav = (
    <nav className="scrollbar-thin flex flex-1 flex-col overflow-y-auto px-3 pb-3" aria-label="Main">
      <div className="space-y-6">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.title && <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.title}</div>}
            <ul className="space-y-0.5">
              {g.items.map(({ to, label, icon: Icon, end }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      cx(
                        "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                        isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-brand-600" aria-hidden />}
                        <Icon className={cx("h-[18px] w-[18px] shrink-0", isActive ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600")} />
                        {label}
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
    <div className="border-t border-slate-200 p-3">
      <div className="flex items-center gap-1">
        <NavLink
          to="/account"
          title="My account"
          className={({ isActive }) =>
            cx(
              "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-slate-100",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
              isActive && "bg-slate-100",
            )
          }
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-xs font-semibold text-white">
            {initials(user?.name)}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-medium text-slate-800">{user?.name}</span>
            <span className="block text-xs text-slate-500">{isAdmin ? "Administrator" : "Instructor"}</span>
          </span>
        </NavLink>
        <button
          onClick={logout}
          title="Sign out"
          aria-label="Sign out"
          className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen">
        {brand}
        {nav}
        {account}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/85 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <img src="/logo-mark.png" alt="" className="h-6 w-6 object-contain" />
          <span className="font-semibold tracking-tight">BeSTEM</span>
        </div>
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Open menu" aria-expanded={open}>
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-pop animate-slide-in">
            <div className="flex items-center justify-between pr-3">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            {account}
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-10">
        <div key={location.pathname} className="mx-auto max-w-6xl animate-fade-in">
          {children}
        </div>
      </main>
    </div>
  );
}
