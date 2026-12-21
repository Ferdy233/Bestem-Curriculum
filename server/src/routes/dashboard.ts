import { Router } from "express";
import { classesOf, h, isAdmin, prisma } from "../lib.js";
import { dateOnly, localDate } from "../time.js";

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
          _count: { select: { enrollments: { where: { status: "ACTIVE" } }, sessions: true, assessments: true } },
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
