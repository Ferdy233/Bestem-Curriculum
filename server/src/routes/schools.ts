import { Router } from "express";
import { z } from "zod";
import { classesOf, h, HttpError, isAdmin, parse, prisma, requireAdmin } from "../lib.js";

export const schoolsRouter = Router();

const schoolInput = z.object({
  name: z.string().trim().min(1),
  area: z.string().default(""),
  address: z.string().default(""),
  contactName: z.string().default(""),
  contactPhone: z.string().default(""),
  contactEmail: z.string().trim().email().or(z.literal("")).default(""),
  notes: z.string().default(""),
  active: z.boolean().default(true),
});

schoolsRouter.get(
  "/schools",
  h(async (req, res) => {
    const schools = await prisma.school.findMany({
      orderBy: { name: "asc" },
      include: {
        classes: {
          where: isAdmin(req) ? {} : classesOf(req.user!.id),
          select: { id: true, instructorId: true, term: { select: { isCurrent: true } }, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } },
        },
      },
    });
    res.json(
      schools.map(({ classes, ...s }) => {
        const current = classes.filter((c) => c.term?.isCurrent);
        return {
          ...s,
          classCount: classes.length,
          currentClasses: current.length,
          currentStudents: current.reduce((n, c) => n + c._count.enrollments, 0),
          instructorCount: new Set(classes.map((c) => c.instructorId).filter(Boolean)).size,
        };
      }),
    );
  }),
);

schoolsRouter.get(
  "/schools/:id",
  h(async (req, res) => {
    const school = await prisma.school.findUnique({
      where: { id: req.params.id },
      include: {
        classes: {
          where: isAdmin(req) ? {} : classesOf(req.user!.id),
          orderBy: [{ term: { startDate: "desc" } }, { name: "asc" }],
          include: {
            term: { select: { id: true, name: true, academicYear: true, isCurrent: true } },
            level: { select: { name: true, program: { select: { name: true } } } },
            instructor: { select: { id: true, name: true, email: true, phone: true } },
            slots: { orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }], include: { instructor: { select: { id: true, name: true } } } },
            _count: { select: { enrollments: { where: { status: "ACTIVE" } } } },
          },
        },
      },
    });
    if (!school) throw new HttpError(404, "School not found");
    res.json(school);
  }),
);

schoolsRouter.post(
  "/schools",
  requireAdmin,
  h(async (req, res) => {
    res.status(201).json(await prisma.school.create({ data: parse(schoolInput, req.body) }));
  }),
);

schoolsRouter.patch(
  "/schools/:id",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.school.update({ where: { id: req.params.id }, data: parse(schoolInput.partial(), req.body) }));
  }),
);

schoolsRouter.delete(
  "/schools/:id",
  requireAdmin,
  h(async (req, res) => {
    const n = await prisma.class.count({ where: { schoolId: req.params.id } });
    if (n) throw new HttpError(409, `This school has ${n} class(es). Mark it inactive instead of deleting it.`);
    // MongoDB keeps many-to-many links as id lists on both sides: unlink first so no stale ids are left behind.
    await prisma.$transaction([
      prisma.school.update({ where: { id: req.params.id }, data: { events: { set: [] } } }),
      prisma.school.delete({ where: { id: req.params.id } }),
    ]);
    res.status(204).end();
  }),
);
