import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { classesOf, h, HttpError, parse, prisma, requireAdmin, zEmail, zName, zShort } from "../lib.js";
import { dateOnly, localDate } from "../time.js";

export const usersRouter = Router();

const publicFields = { id: true, name: true, email: true, role: true, active: true, phone: true, emailReminders: true, createdAt: true } as const;

usersRouter.get(
  "/users",
  requireAdmin,
  h(async (_req, res) => {
    res.json(await prisma.user.findMany({ select: { ...publicFields, _count: { select: { classes: true } } }, orderBy: { name: "asc" } }));
  }),
);

usersRouter.post(
  "/users",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(
      z.object({
        name: zName,
        email: zEmail,
        role: z.enum(["ADMIN", "INSTRUCTOR"]),
        phone: zShort.default(""),
        emailReminders: z.boolean().default(true),
        password: z.string().min(8, "must be at least 8 characters").max(200),
      }),
      req.body,
    );
    const user = await prisma.user.create({
      data: { name: d.name, email: d.email.toLowerCase(), role: d.role, phone: d.phone, emailReminders: d.emailReminders, passwordHash: await bcrypt.hash(d.password, 10) },
      select: publicFields,
    });
    res.status(201).json(user);
  }),
);

usersRouter.patch(
  "/users/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(
      z.object({
        name: zName.optional(),
        email: zEmail.optional(),
        role: z.enum(["ADMIN", "INSTRUCTOR"]).optional(),
        active: z.boolean().optional(),
        phone: zShort.optional(),
        emailReminders: z.boolean().optional(),
        password: z.string().min(8, "must be at least 8 characters").max(200).optional().or(z.literal("")),
      }),
      req.body,
    );
    if (req.params.id === req.user!.id && (d.active === false || d.role === "INSTRUCTOR")) {
      throw new HttpError(400, "You can't deactivate or demote your own account");
    }
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        name: d.name,
        email: d.email?.toLowerCase(),
        role: d.role,
        active: d.active,
        phone: d.phone,
        emailReminders: d.emailReminders,
        ...(d.password ? { passwordHash: await bcrypt.hash(d.password, 10) } : {}),
      },
      select: publicFields,
    });
    if (d.password) await prisma.passkey.deleteMany({ where: { userId: user.id } }); // same as changing it yourself
    res.json(user);
  }),
);

/** Lightweight list for pickers (e.g. choosing a class instructor). */
usersRouter.get(
  "/instructors",
  h(async (_req, res) => {
    res.json(await prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }));
  }),
);

/** Everything about one staff member: schools, classes, weekly timetable and report record. */
usersRouter.get(
  "/staff/:id",
  requireAdmin,
  h(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: publicFields });
    if (!user) throw new HttpError(404, "Staff member not found");
    const today = dateOnly(localDate());
    const [classes, slots, reportCounts, overdue, upcoming] = await Promise.all([
      prisma.class.findMany({
        where: classesOf(user.id),
        orderBy: [{ term: { startDate: "desc" } }, { name: "asc" }],
        include: {
          term: { select: { id: true, name: true, academicYear: true, isCurrent: true } },
          school: { select: { id: true, name: true } },
          level: { select: { name: true } },
          _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
        },
      }),
      prisma.timetableSlot.findMany({
        where: {
          OR: [{ instructorId: user.id }, { instructorId: null, class: { instructorId: user.id } }, { class: { assistants: { some: { id: user.id } } } }],
          endDate: { gte: today },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        include: { class: { select: { id: true, name: true, school: { select: { name: true } } } } },
      }),
      prisma.sessionReport.groupBy({ by: ["status"], where: { session: { instructorId: user.id } }, _count: true }),
      prisma.session.count({ where: { instructorId: user.id, status: "SCHEDULED", date: { lt: today }, report: { is: null } } }),
      prisma.session.count({ where: { instructorId: user.id, status: "SCHEDULED", date: { gte: today } } }),
    ]);
    const schools = [...new Map(classes.filter((c) => c.school).map((c) => [c.school!.id, c.school!])).values()];
    res.json({
      user,
      schools,
      // Mark which classes they lead and which they assist on.
      classes: classes.map((c) => ({ ...c, role: c.instructorId === user.id ? "lead" : "assistant" })),
      slots,
      reports: Object.fromEntries(reportCounts.map((r) => [r.status, r._count])),
      overdueReports: overdue,
      upcomingSessions: upcoming,
    });
  }),
);
