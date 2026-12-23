import { Router } from "express";
import { classesOf, h, isAdmin, prisma } from "../lib.js";
import { addDays, dateOnly, localDate, ymd } from "../time.js";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/dashboard",
  h(async (req, res) => {
    const admin = isAdmin(req);
    const mine = admin ? {} : classesOf(req.user!.id);
    const currentTerm = await prisma.term.findFirst({ where: { isCurrent: true } });
    const inTerm = currentTerm ? { termId: currentTerm.id } : {};

    const today = dateOnly(localDate());
    const mySessions = admin ? {} : { instructorId: req.user!.id };
    // Today's list also shows sessions of classes the instructor assists on.
    const todayWhere = admin ? {} : { OR: [{ instructorId: req.user!.id }, { class: { assistants: { some: { id: req.user!.id } } } }] };
    // Summer programs and holiday camps count as current while they run, whatever the term.
    const runningSpecial = { type: { in: ["SUMMER", "HOLIDAY"] as ("SUMMER" | "HOLIDAY")[] }, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] };
    const [todaySessions, reportsDue, reportsToReview, sentBack] = await Promise.all([
      prisma.session.findMany({
        where: { ...todayWhere, date: today },
        orderBy: [{ startTime: "asc" }],
        include: {
          class: { select: { id: true, name: true, school: { select: { name: true } } } },
          instructor: { select: { name: true } },
          report: { select: { status: true } },
        },
      }),
      prisma.session.count({ where: { ...mySessions, status: "SCHEDULED", date: { lte: today }, report: { is: null } } }),
      admin ? prisma.sessionReport.count({ where: { status: "SUBMITTED" } }) : Promise.resolve(0),
      prisma.sessionReport.count({ where: { status: "CHANGES_REQUESTED", session: mySessions } }),
    ]);
    const [programs, lessons, students, termClasses, pendingApproval, recentSessions] = await Promise.all([
      prisma.program.count(),
      prisma.lesson.count(),
      admin
        ? prisma.student.count({ where: { status: "ACTIVE" } })
        : prisma.student.count({ where: { enrollments: { some: { status: "ACTIVE", class: mine } } } }),
      prisma.class.findMany({
        where: { AND: [mine, currentTerm ? { OR: [inTerm, runningSpecial] } : {}] },
        orderBy: { name: "asc" },
        include: {
          school: { select: { name: true } },
          level: { select: { name: true, program: { select: { name: true } } } },
          instructor: { select: { name: true } },
          _count: { select: { enrollments: { where: { status: "ACTIVE" } }, sessions: { where: { status: { not: "CANCELLED" }, date: { lte: today } } }, assessments: true } },
        },
      }),
      admin
        ? prisma.class.findMany({
            where: { resultsStatus: "SUBMITTED" },
            orderBy: { submittedAt: "asc" },
            select: { id: true, name: true, submittedAt: true, instructor: { select: { name: true } }, term: { select: { name: true } } },
          })
        : Promise.resolve([]),
      prisma.session.findMany({
        where: { class: mine, status: "COMPLETED" },
        orderBy: { date: "desc" },
        take: 6,
        include: { class: { select: { id: true, name: true } }, lesson: { select: { title: true } }, _count: { select: { attendance: true } } },
      }),
    ]);

    res.json({
      currentTerm,
      counts: { programs, lessons, students, classes: termClasses.length },
      termClasses,
      pendingApproval,
      recentSessions,
      today: localDate(),
      todaySessions,
      reportsDue,
      reportsToReview,
      sentBack,
    });
  }),
);

/**
 * The figures behind the dashboard charts: this term's attendance, scores, reports and one row per school.
 * Separate from /dashboard so the page opens straight away and the charts follow.
 */
dashboardRouter.get(
  "/dashboard/metrics",
  h(async (req, res) => {
    const today = dateOnly(localDate());
    const term = await prisma.term.findFirst({ where: { isCurrent: true }, select: { id: true } });
    const [classes, bands, events] = await Promise.all([
      term
        ? prisma.class.findMany({
            where: { AND: [{ termId: term.id }, isAdmin(req) ? {} : classesOf(req.user!.id)] },
            select: {
              id: true,
              resultsStatus: true,
              school: { select: { id: true, name: true } },
              enrollments: { where: { status: "ACTIVE" }, select: { studentId: true } },
            },
          })
        : Promise.resolve([]),
      prisma.gradeBand.findMany({ orderBy: { minScore: "desc" } }),
      prisma.event.findMany({
        where: { date: { gte: today }, ...(isAdmin(req) ? {} : { instructors: { some: { id: req.user!.id } } }) },
        orderBy: { date: "asc" },
        take: 5,
        select: { id: true, title: true, date: true, startTime: true, location: true },
      }),
    ]);
    const ids = classes.map((c) => c.id);
    const [sessions, marks, results] = ids.length
      ? await Promise.all([
          prisma.session.findMany({
            where: { classId: { in: ids }, status: { not: "CANCELLED" } },
            select: { id: true, classId: true, date: true, report: { select: { status: true } } },
          }),
          prisma.attendance.groupBy({ by: ["sessionId", "status"], where: { session: { classId: { in: ids } } }, _count: true }),
          prisma.termResult.findMany({ where: { classId: { in: ids }, publishedAt: { not: null } }, select: { classId: true, finalScore: true, grade: true } }),
        ])
      : [[], [], []];

    const rate = (a: { attended: number; marked: number }) => (a.marked ? a.attended / a.marked : null);
    const bySession = new Map<string, { attended: number; marked: number }>();
    for (const m of marks) {
      const t = bySession.get(m.sessionId) ?? { attended: 0, marked: 0 };
      t.marked += m._count;
      if (m.status === "PRESENT" || m.status === "LATE") t.attended += m._count;
      bySession.set(m.sessionId, t);
    }
    const sum = (list: { id: string }[]) =>
      list.reduce(
        (t, s) => {
          const x = bySession.get(s.id);
          return x ? { attended: t.attended + x.attended, marked: t.marked + x.marked } : t;
        },
        { attended: 0, marked: 0 },
      );
    const average = (list: { finalScore: number | null }[]) => {
      const v = list.flatMap((r) => (r.finalScore === null ? [] : [r.finalScore]));
      return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
    };
    const held = sessions.filter((s) => s.date <= today);
    const reportCount = (list: typeof held, status: string) => list.filter((s) => s.report?.status === status).length;

    // Attendance week by week (weeks start on Monday), the latest twelve that had a register.
    const weeks = new Map<string, typeof held>();
    for (const s of held) {
      const monday = ymd(addDays(s.date, -((s.date.getUTCDay() + 6) % 7)));
      weeks.set(monday, [...(weeks.get(monday) ?? []), s]);
    }

    const schools = [...new Map(classes.map((c) => [c.school?.id ?? "", c.school?.name ?? "No school"])).entries()].map(([id, name]) => {
      const mine = classes.filter((c) => (c.school?.id ?? "") === id);
      const inSchool = new Set(mine.map((c) => c.id));
      const done = held.filter((s) => inSchool.has(s.classId));
      return {
        id: id || null,
        name,
        classes: mine.length,
        students: new Set(mine.flatMap((c) => c.enrollments.map((e) => e.studentId))).size,
        sessionsHeld: done.length,
        attendance: rate(sum(done)),
        averageScore: average(results.filter((r) => inSchool.has(r.classId))),
        reported: done.length ? done.filter((s) => s.report).length / done.length : null,
        published: mine.length ? mine.filter((c) => c.resultsStatus === "PUBLISHED").length / mine.length : null,
      };
    });
    schools.sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));

    res.json({
      attendance: rate(sum(held)),
      averageScore: average(results),
      sessions: { held: held.length, planned: sessions.length },
      reports: {
        approved: reportCount(held, "APPROVED"),
        waiting: reportCount(held, "SUBMITTED"),
        sentBack: reportCount(held, "CHANGES_REQUESTED"),
        missing: held.filter((s) => !s.report).length,
      },
      results: {
        published: classes.filter((c) => c.resultsStatus === "PUBLISHED").length,
        submitted: classes.filter((c) => c.resultsStatus === "SUBMITTED").length,
        draft: classes.filter((c) => c.resultsStatus === "DRAFT").length,
      },
      weekly: [...weeks.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([week, list]) => ({ week, rate: rate(sum(list)), sessions: list.length }))
        .filter((w) => w.rate !== null)
        .slice(-12),
      grades: bands.map((b) => ({ grade: b.grade, remark: b.remark, count: results.filter((r) => r.grade === b.grade).length })),
      schools,
      events,
    });
  }),
);
