import { AlertTriangle, ArrowRight, Award, BarChart3, CalendarClock, CalendarHeart, ClipboardCheck, FileText, GraduationCap, Grid3x3, History, School, TrendingUp, UserCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LOCALE, classTypeLabel, classTypeTone, fmtDate, fmtDay, reportStatusLabel, reportStatusTone, resultsStatusLabel, resultsStatusTone, termLabel, timeRange, pct, score, type ReportStatus, type ClassType, type ResultsStatus, type SessionStatus, type Term } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/hooks";
import { ClockIn } from "../components/ClockIn";
import { AttendanceChart, GradeChart, ReportsBar, SchoolMatrix, type DashboardMetrics } from "../components/Metrics";
import { useEffect } from "react";
import { Badge, Card, Empty, ErrorBox, Loading, Stat } from "../components/ui";

type Dashboard = {
  currentTerm: Term | null;
  counts: { programs: number; lessons: number; students: number; classes: number };
  termClasses: {
    id: string;
    name: string;
    type: ClassType;
    schedule: string;
    resultsStatus: ResultsStatus;
    school: { name: string } | null;
    level: { name: string; program: { name: string } };
    instructor: { name: string } | null;
    _count: { enrollments: number; sessions: number; assessments: number };
  }[];
  pendingApproval: { id: string; name: string; submittedAt: string | null; instructor: { name: string } | null; term: { name: string } | null }[];
  recentSessions: {
    id: string;
    date: string;
    class: { id: string; name: string };
    lesson: { title: string } | null;
    _count: { attendance: number };
  }[];
  today: string;
  todaySessions: {
    id: string;
    date: string;
    startTime: string | null;
    endTime: string | null;
    status: SessionStatus;
    class: { id: string; name: string; school: { name: string } | null };
    instructor: { name: string } | null;
    report: { status: ReportStatus } | null;
  }[];
  reportsDue: number;
  reportsToReview: number;
  sentBack: number;
};

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const { data, isLoading, error } = useApi<Dashboard>(["dashboard"], "/dashboard");
  const metrics = useApi<DashboardMetrics>(["dashboard", "metrics"], "/dashboard/metrics");
  const m = metrics.data;
  useEffect(() => {
    document.title = "Dashboard · BeSTEM";
  }, []);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;
  const t = data.currentTerm;

  const alerts = [
    data.sentBack > 0 && {
      to: isAdmin ? "/reports?tab=changes" : "/reports",
      icon: AlertTriangle,
      tone: "red" as const,
      count: data.sentBack,
      text: `report${data.sentBack === 1 ? "" : "s"} sent back for changes`,
    },
    data.reportsDue > 0 && {
      to: isAdmin ? "/reports?tab=overdue" : "/reports",
      icon: FileText,
      tone: "amber" as const,
      count: data.reportsDue,
      text: `session report${data.reportsDue === 1 ? "" : "s"} ${isAdmin ? "not written yet" : "to write"}`,
    },
    isAdmin &&
      data.reportsToReview > 0 && {
        to: "/reports",
        icon: ClipboardCheck,
        tone: "blue" as const,
        count: data.reportsToReview,
        text: `report${data.reportsToReview === 1 ? "" : "s"} to review`,
      },
  ].filter(Boolean) as { to: string; icon: typeof FileText; tone: "red" | "amber" | "blue"; count: number; text: string }[];

  const alertTones = {
    red: "border-red-200 bg-red-50 text-red-900 hover:border-red-300 [&_.ic]:bg-red-100 [&_.ic]:text-red-600",
    amber: "border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-300 [&_.ic]:bg-amber-100 [&_.ic]:text-amber-600",
    blue: "border-brand-200 bg-brand-50 text-brand-900 hover:border-brand-300 [&_.ic]:bg-brand-100 [&_.ic]:text-brand-600",
  };

  return (
    <>
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-900 via-brand-700 via-60% to-brand-600 px-6 py-7 text-white shadow-lift sm:px-8">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-brand-400/50 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="text-2xl font-semibold sm:text-3xl">
              {greeting()}, {user!.name.split(" ")[0]}
            </h1>
            <p className="mt-2 text-sm text-brand-100">
              {data.todaySessions.length === 0 ? "No sessions today" : `${data.todaySessions.length} session${data.todaySessions.length === 1 ? "" : "s"} today`}
              {" · "}
              {data.counts.classes} current class{data.counts.classes === 1 ? "" : "es"} · {data.counts.lessons} lessons in the curriculum
            </p>
          </div>
          {t ? (
            <TermProgress term={t} today={data.today} />
          ) : isAdmin ? (
            <Link to="/terms" className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-brand-800 hover:bg-brand-50">
              Set the current term
            </Link>
          ) : (
            <p className="text-sm text-brand-100">No current term set.</p>
          )}
        </div>
      </section>

      {!isAdmin && <ClockIn />}

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={isAdmin ? "Active students" : "My students"} value={data.counts.students} icon={<GraduationCap />} hint={m ? `In ${m.schools.length} school${m.schools.length === 1 ? "" : "s"} this term` : " "} />
        <Stat label="Attendance" value={m ? pct(m.attendance) : "…"} icon={<UserCheck />} hint="Present or late, this term" />
        <Stat label="Average score" value={m ? score(m.averageScore) : "…"} icon={<Award />} hint="Published results, this term" />
        <Stat label="Sessions held" value={m ? m.sessions.held : "…"} icon={<CalendarClock />} hint={m ? `of ${m.sessions.planned} planned this term` : " "} />
      </div>

      {alerts.length > 0 && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {alerts.map((a) => (
            <Link key={a.to + a.text} to={a.to} className={`group flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-soft transition hover:shadow-lift ${alertTones[a.tone]}`}>
              <span className="ic flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <a.icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-lg font-semibold tabular-nums">{a.count}</span> {a.text}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 opacity-50 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
            </Link>
          ))}
        </div>
      )}

      <ErrorBox error={metrics.error} />
      {m && (
        <>
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
            <Panel icon={<TrendingUp />} title="Attendance by week">
              <div className="px-5 pb-5 pt-8">
                {m.weekly.length ? <AttendanceChart data={m.weekly} /> : <p className="text-sm text-slate-500">Weeks appear here once registers are taken.</p>}
              </div>
            </Panel>
            <Panel
              icon={<BarChart3 />}
              title="Grades this term"
              action={
                isAdmin && (
                  <Link to="/results" className="text-sm font-medium text-brand-700 hover:underline">
                    {m.results.published} of {m.results.published + m.results.submitted + m.results.draft} classes published
                  </Link>
                )
              }
            >
              <div className="p-5">
                {m.grades.some((g) => g.count) ? <GradeChart data={m.grades} /> : <p className="text-sm text-slate-500">Grades appear here once results are published.</p>}
              </div>
            </Panel>
          </div>

          {m.schools.length > 0 && (
            <Panel className="mt-6" icon={<Grid3x3 />} title={isAdmin ? "Schools at a glance" : "My schools at a glance"}>
              <SchoolMatrix schools={m.schools} />
            </Panel>
          )}

          <Panel className="mt-6" icon={<FileText />} title="Session reports this term">
            <div className="p-5">
              <ReportsBar reports={m.reports} />
            </div>
          </Panel>
        </>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Panel
        icon={<CalendarClock />}
        title={`Today · ${fmtDay(data.today + "T00:00:00Z", { weekday: "long", day: "numeric", month: "long" })}`}
        action={
          <Link to="/timetable" className="text-sm font-medium text-brand-700 hover:underline">
            Timetable
          </Link>
        }
      >
        {data.todaySessions.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No sessions today.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.todaySessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm max-sm:flex-wrap">
                <div className={`flex min-w-0 items-center gap-4 ${s.status === "CANCELLED" ? "opacity-60" : ""}`}>
                  <span className="w-24 shrink-0 font-medium tabular-nums text-slate-900">{timeRange(s) || "Time not set"}</span>
                  <span className="min-w-0">
                    <Link to={`/classes/${s.class.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                      {s.class.name}
                    </Link>
                    <span className="block truncate text-slate-500">
                      {[s.class.school?.name, isAdmin && (s.instructor?.name ?? "no instructor")].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </div>
                {s.status === "CANCELLED" ? (
                  <Badge>Cancelled</Badge>
                ) : s.report ? (
                  <Link to={`/reports/session/${s.id}`}>
                    <Badge tone={reportStatusTone[s.report.status]}>{reportStatusLabel[s.report.status]}</Badge>
                  </Link>
                ) : (
                  <Link to={`/reports/session/${s.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                    {isAdmin ? "No report yet" : "Write report"} <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Panel
        icon={<CalendarHeart />}
        title="Coming up"
        action={
          <Link to="/events" className="text-sm font-medium text-brand-700 hover:underline">
            All events
          </Link>
        }
      >
        {m?.events.length ? (
          <div className="divide-y divide-slate-100">
            {m.events.map((e) => (
              <Link key={e.id} to="/events" className="flex items-center gap-4 px-5 py-3 transition hover:bg-slate-50">
                <DateChip iso={e.date} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{e.title}</span>
                  <span className="block truncate text-sm text-slate-500">{[e.startTime, e.location].filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="px-5 py-6 text-sm text-slate-500">{m ? "No events coming up." : "Loading…"}</p>
        )}
      </Panel>
      </div>

      {isAdmin && data.pendingApproval.length > 0 && (
        <Panel className="mt-6 border-amber-200" icon={<ClipboardCheck />} title="Results waiting for your approval" tone="amber">
          <div className="divide-y divide-slate-100">
            {data.pendingApproval.map((c) => (
              <Link key={c.id} to={`/classes/${c.id}?tab=results`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-slate-50">
                <span>
                  <span className="font-medium text-slate-900">{c.name}</span>
                  <span className="block text-slate-500">
                    {c.instructor?.name ?? "no instructor"} · submitted {fmtDate(c.submittedAt)}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </Link>
            ))}
          </div>
        </Panel>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel
          icon={<School />}
          title={isAdmin ? "Current classes" : "My current classes"}
          action={
            <Link to="/classes" className="text-sm font-medium text-brand-700 hover:underline">
              View all {data.termClasses.length}
            </Link>
          }
        >
          {data.termClasses.length === 0 ? (
            <div className="p-5">
              <Empty title="No current classes">
                <Link className="font-medium text-brand-700 hover:underline" to="/classes">
                  {isAdmin ? "Create a class" : "Add the classes you teach"}
                </Link>
              </Empty>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.termClasses.slice(0, 6).map((c) => (
                <Link key={c.id} to={`/classes/${c.id}`} className="block px-5 py-3.5 transition hover:bg-slate-50">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-slate-900">{c.name}</span>
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      {c.type !== "REGULAR" && <Badge tone={classTypeTone[c.type]}>{classTypeLabel[c.type]}</Badge>}
                      <Badge tone={resultsStatusTone[c.resultsStatus]}>{resultsStatusLabel[c.resultsStatus]}</Badge>
                    </span>
                  </div>
                  <div className="mt-0.5 text-sm text-slate-500">
                    {[c.school?.name, c.level.name, isAdmin && c.instructor?.name].filter(Boolean).join(" · ")}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span><b className="font-semibold text-slate-700">{c._count.enrollments}</b> students</span>
                    <span><b className="font-semibold text-slate-700">{c._count.sessions}</b> sessions</span>
                    <span><b className="font-semibold text-slate-700">{c._count.assessments}</b> assessments</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Panel>
        <Panel icon={<History />} title="Recent sessions">
          {data.recentSessions.length === 0 ? (
            <div className="p-5">
              <Empty title="No sessions held yet">Sessions appear here once they've been reported.</Empty>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentSessions.map((s) => (
                <Link key={s.id} to={`/classes/${s.class.id}?tab=sessions`} className="flex items-center gap-4 px-5 py-3.5 transition hover:bg-slate-50">
                  <DateChip iso={s.date} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{s.class.name}</span>
                    <span className="block truncate text-sm text-slate-500">
                      {s.lesson?.title ?? "No lesson linked"} · {s._count.attendance} marked
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

function TermProgress({ term, today }: { term: Term; today: string }) {
  const day = 86400000;
  const start = Date.parse(term.startDate);
  const end = Date.parse(term.endDate);
  const now = Date.parse(today);
  const weeks = Math.max(1, Math.ceil((end - start + day) / (7 * day)));
  const week = Math.min(weeks, Math.max(1, Math.floor((now - start) / (7 * day)) + 1));
  const status = term.status === "CLOSED" ? "Closed" : now < start ? `Starts ${fmtDate(term.startDate)}` : now > end ? `Ended ${fmtDate(term.endDate)}` : `Week ${week} of ${weeks}`;
  const done = Math.min(1, Math.max(0, (now - start) / Math.max(day, end - start)));
  return (
    <div className="w-full sm:w-72">
      <div className="flex justify-between gap-3 text-sm">
        <span className="font-medium">{termLabel(term)}</span>
        <span className="text-brand-100">{status}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20" aria-hidden>
        <div className="h-full rounded-full bg-white" style={{ width: `${done * 100}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-brand-100">
        <span>{fmtDate(term.startDate)}</span>
        <span>{fmtDate(term.endDate)}</span>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Panel({
  title,
  icon,
  action,
  tone,
  className,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  tone?: "amber";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={className}>
      <div className={`flex items-center justify-between gap-3 border-b px-5 py-3.5 ${tone === "amber" ? "border-amber-100 bg-amber-50/60" : "border-slate-100"}`}>
        <h2 className={`flex items-center gap-2 text-sm font-semibold ${tone === "amber" ? "text-amber-900" : "text-slate-900"}`}>
          {icon && <span className={`[&>svg]:h-4 [&>svg]:w-4 ${tone === "amber" ? "text-amber-600" : "text-slate-400"}`}>{icon}</span>}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function DateChip({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-slate-100 leading-none text-slate-700">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{d.toLocaleDateString(LOCALE, { month: "short", timeZone: "UTC" })}</span>
      <span className="mt-0.5 text-base font-semibold tabular-nums">{d.toLocaleDateString(LOCALE, { day: "numeric", timeZone: "UTC" })}</span>
    </span>
  );
}
