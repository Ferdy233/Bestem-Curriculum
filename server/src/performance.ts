import type { Term } from "@prisma/client";
import { prisma } from "./lib.js";
import { addDays, dateOnly, localDate, toMinutes, ymd, zonedInstant } from "./time.js";

/** A session report is late this long after the session ends. */
const REPORT_HOURS = 48;
/** Results are due this many days before the term ends. */
export const resultsDue = (term: { endDate: Date }) => dateOnly(ymd(addDays(term.endDate, -7)));
export const reportDeadline = (s: { date: Date; startTime: string | null; endTime: string | null }) =>
  new Date(+zonedInstant(ymd(s.date), s.endTime ?? s.startTime ?? "23:59") + REPORT_HOURS * 36e5);

export type Issue = { kind: "DISPUTE" | "PENALTY" | "REPORT" | "RESULTS"; text: string; link: string };

/** Everything that has to be settled before this term can end and the next one start. */
export async function openIssues(term: Pick<Term, "id">, now = new Date()): Promise<Issue[]> {
  const [flags, sanctions, sessions, sentBack, unpublished] = await Promise.all([
    prisma.flag.findMany({ where: { open: true }, select: { reporterName: true, authorName: true } }),
    prisma.sanction.findMany({ where: { lifted: false, verdict: "" }, include: { user: { select: { name: true } } } }),
    prisma.session.findMany({
      where: { class: { termId: term.id }, status: "SCHEDULED", date: { lte: dateOnly(localDate(now)) }, report: { is: null } },
      orderBy: { date: "asc" },
      select: { id: true, date: true, class: { select: { name: true } }, instructor: { select: { name: true } } },
    }),
    prisma.sessionReport.findMany({ where: { status: "CHANGES_REQUESTED", session: { class: { termId: term.id } } }, select: { sessionId: true, author: { select: { name: true } } } }),
    prisma.class.findMany({ where: { termId: term.id, resultsStatus: { not: "PUBLISHED" }, enrollments: { some: {} } }, select: { id: true, name: true } }),
  ]);
  const active = sanctions.filter((s) => !s.until || s.until > now);
  return [
    ...flags.map((f) => ({ kind: "DISPUTE" as const, text: `Report by ${f.reporterName} about ${f.authorName}`, link: "/moderation" })),
    // An unanswered appeal stays open even if the penalty has run out.
    ...sanctions.filter((s) => s.appeal).map((s) => ({ kind: "DISPUTE" as const, text: `Appeal from ${s.user.name} is waiting for a verdict`, link: "/moderation" })),
    ...active.filter((s) => !s.appeal && s.kind !== "WARNING" && s.rule?.startsWith("attendance:")).map((s) => ({ kind: "PENALTY" as const, text: `Attendance penalty on ${s.user.name}`, link: "/moderation" })),
    ...sessions.map((s) => ({ kind: "REPORT" as const, text: `No report: ${s.class.name}, ${ymd(s.date)}${s.instructor ? ` (${s.instructor.name})` : ""}`, link: `/reports/session/${s.id}` })),
    ...sentBack.map((r) => ({ kind: "REPORT" as const, text: `Report sent back to ${r.author?.name ?? "an instructor"}, not resubmitted`, link: `/reports/session/${r.sessionId}` })),
    ...unpublished.map((c) => ({ kind: "RESULTS" as const, text: `Results not published: ${c.name}`, link: `/classes/${c.id}` })),
  ];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const rate = (good: number, all: number) => (all ? round1((100 * good) / all) : null);

export type Score = { value: number | null; possible: number | null };
export type Metrics = { schools: Score; hours: Score; activity: Score; quality: Score & { clockIns: number | null; reports: number | null; results: number | null } };
export const METRICS = ["schools", "hours", "activity", "quality"] as const;

/** Each instructor's four measures for the days from..to (both included). No single overall score, on purpose. */
export async function leaderboard(from: Date, to: Date, now = new Date()) {
  const today = dateOnly(localDate(now));
  const last = to < today ? to : today;
  const [people, sessions, marks, classes] = await Promise.all([
    prisma.user.findMany({ where: { role: "INSTRUCTOR", active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.session.findMany({
      where: { date: { gte: from, lte: last }, status: { not: "CANCELLED" } },
      select: { instructorId: true, date: true, startTime: true, endTime: true, class: { select: { schoolId: true, instructorId: true } }, report: { select: { submittedAt: true, firstSubmittedAt: true } } },
    }),
    prisma.staffAttendance.findMany({ where: { date: { gte: from, lte: last }, status: { not: "EXCUSED" } }, select: { userId: true, status: true, date: true } }),
    prisma.class.findMany({ where: { instructorId: { not: null }, term: { endDate: { gte: from } }, enrollments: { some: {} } }, select: { instructorId: true, publishedAt: true, term: { select: { endDate: true } } } }),
  ]);
  const hoursOf = (s: { startTime: string | null; endTime: string | null }) => (s.startTime && s.endTime ? (toMinutes(s.endTime) - toMinutes(s.startTime)) / 60 : 0);
  const allSchools = new Set(sessions.map((s) => s.class.schoolId).filter(Boolean)).size;

  const rows = people.map((p) => {
    const mine = sessions.filter((s) => (s.instructorId ?? s.class.instructorId) === p.id);
    const days = marks.filter((m) => m.userId === p.id);
    const reported = mine.filter((s) => s.report);
    const due = mine.filter((s) => s.report || reportDeadline(s) < now);
    const onTime = due.filter((s) => s.report && (s.report.firstSubmittedAt ?? s.report.submittedAt) <= reportDeadline(s));
    // Results count once their due day falls in the period and has passed, or they are already out.
    const owed = classes.filter((c) => c.instructorId === p.id && c.term && resultsDue(c.term) >= from && resultsDue(c.term) <= to && (c.publishedAt || resultsDue(c.term) < today));
    const published = owed.filter((c) => c.publishedAt && localDate(c.publishedAt) <= ymd(resultsDue(c.term!)));
    const clockIns = rate(days.filter((m) => m.status === "PRESENT").length, days.length);
    const reports = rate(onTime.length, due.length);
    const results = rate(published.length, owed.length);
    const parts = [clockIns, reports, results].filter((x): x is number => x !== null);
    const clocked = days.filter((m) => m.status !== "ABSENT").length;
    const sessionDays = new Set(mine.map((s) => ymd(s.date))).size;
    const metrics: Metrics = {
      schools: { value: new Set(mine.map((s) => s.class.schoolId).filter(Boolean)).size, possible: allSchools },
      hours: { value: round1(reported.reduce((n, s) => n + hoursOf(s), 0)), possible: round1(mine.reduce((n, s) => n + hoursOf(s), 0)) },
      // Activity: what they actually turned in (reports and days clocked in) out of what there was to do.
      activity: { value: reported.length + clocked, possible: mine.length + Math.max(sessionDays, days.length) },
      quality: { value: parts.length ? round1(parts.reduce((a, b) => a + b, 0) / parts.length) : null, possible: 100, clockIns, reports, results },
    };
    return { ...p, ...metrics };
  });

  const sections = Object.fromEntries(
    METRICS.map((k) => {
      const values = rows.map((r) => r[k].value).filter((v): v is number => v !== null);
      const total = round1(values.reduce((a, b) => a + b, 0));
      const possible = rows.map((r) => r[k].possible ?? 0);
      return [k, { total: k === "quality" ? null : total, highest: values.length ? Math.max(...values) : 0, possible: k === "quality" ? 100 : Math.max(0, ...possible), average: values.length ? round1(total / values.length) : 0 }];
    }),
  ) as Record<(typeof METRICS)[number], { total: number | null; highest: number; possible: number; average: number }>;
  return { from: ymd(from), to: ymd(to), rows, sections };
}

/** Team averages month by month, for the line graph. */
export async function trend(from: Date, to: Date, now = new Date()) {
  const months: { month: string; quality: number | null; activity: number | null }[] = [];
  for (let d = from; d <= to && d <= now && months.length < 12; ) {
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const { rows } = await leaderboard(d, addDays(next, -1) < to ? addDays(next, -1) : to, now);
    const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null; };
    months.push({ month: ymd(d).slice(0, 7), quality: avg(rows.map((r) => r.quality.value)), activity: avg(rows.map((r) => rate(r.activity.value!, r.activity.possible!))) });
    d = next;
  }
  return months;
}
