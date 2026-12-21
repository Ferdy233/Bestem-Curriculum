import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin, zId } from "../lib.js";
import { fileSelect, removeStored, storedNamesWhere } from "./files.js";

export const curriculumRouter = Router();

const byPosition = { orderBy: { position: "asc" as const } };

const programInput = z.object({
  name: z.string().trim().min(1),
  description: z.string().default(""),
  published: z.boolean().default(false),
});
const levelInput = z.object({
  name: z.string().trim().min(1),
  description: z.string().default(""),
  ageGroup: z.string().default(""),
  durationWeeks: z.coerce.number().int().min(1).max(260).default(12),
});
const moduleInput = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().default(""),
    startWeek: z.coerce.number().int().min(1).default(1),
    endWeek: z.coerce.number().int().min(1).default(1),
  })
  .refine((m) => m.endWeek >= m.startWeek, { message: "End week must be on or after start week", path: ["endWeek"] });
const lessonInput = z.object({
  title: z.string().trim().min(1),
  objectives: z.string().default(""),
  materials: z.string().default(""),
  activities: z.string().default(""),
  durationMinutes: z.coerce.number().int().min(5).max(600).default(60),
});

// ---------- Reads (any signed-in user) ----------

curriculumRouter.get(
  "/programs",
  h(async (_req, res) => {
    const programs = await prisma.program.findMany({
      ...byPosition,
      include: { levels: { ...byPosition, select: { id: true, name: true, _count: { select: { modules: true, classes: true } } } } },
    });
    res.json(programs);
  }),
);

curriculumRouter.get(
  "/programs/:id",
  h(async (req, res) => {
    const program = await prisma.program.findUnique({
      where: { id: req.params.id },
      include: {
        levels: {
          ...byPosition,
          include: {
            modules: { ...byPosition, include: { lessons: { ...byPosition, include: { files: { orderBy: { createdAt: "asc" }, select: fileSelect } } } } },
            _count: { select: { classes: true } },
          },
        },
      },
    });
    if (!program) throw new HttpError(404, "Program not found");
    res.json(program);
  }),
);

curriculumRouter.get(
  "/levels",
  h(async (_req, res) => {
    res.json(
      await prisma.level.findMany({
        orderBy: [{ program: { position: "asc" } }, { position: "asc" }],
        select: { id: true, name: true, program: { select: { id: true, name: true } } },
      }),
    );
  }),
);

curriculumRouter.get(
  "/lessons/:id",
  h(async (req, res) => {
    const lesson = await prisma.lesson.findUnique({
      where: { id: req.params.id },
      include: {
        module: { select: { id: true, name: true, level: { select: { id: true, name: true, programId: true } } } },
        files: { orderBy: { createdAt: "asc" }, select: fileSelect },
      },
    });
    if (!lesson) throw new HttpError(404, "Lesson not found");
    res.json(lesson);
  }),
);

// ---------- Writes (admins) ----------

curriculumRouter.post(
  "/programs",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(programInput, req.body);
    const position = await prisma.program.count();
    res.status(201).json(await prisma.program.create({ data: { ...d, position } }));
  }),
);
curriculumRouter.patch(
  "/programs/:id",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.program.update({ where: { id: req.params.id }, data: parse(programInput.partial(), req.body) }));
  }),
);
curriculumRouter.delete(
  "/programs/:id",
  requireAdmin,
  h(async (req, res) => {
    const inUse = await prisma.class.count({ where: { level: { programId: req.params.id } } });
    if (inUse) throw new HttpError(409, `This program has ${inUse} class(es). Delete or move those classes first.`);
    const stored = await storedNamesWhere({ lesson: { module: { level: { programId: req.params.id } } } });
    await prisma.program.delete({ where: { id: req.params.id } });
    await removeStored(stored);
    res.status(204).end();
  }),
);

curriculumRouter.post(
  "/levels",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(levelInput.extend({ programId: zId }), req.body);
    const position = await prisma.level.count({ where: { programId: d.programId } });
    res.status(201).json(await prisma.level.create({ data: { ...d, position } }));
  }),
);
curriculumRouter.patch(
  "/levels/:id",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.level.update({ where: { id: req.params.id }, data: parse(levelInput.partial(), req.body) }));
  }),
);
curriculumRouter.delete(
  "/levels/:id",
  requireAdmin,
  h(async (req, res) => {
    const inUse = await prisma.class.count({ where: { levelId: req.params.id } });
    if (inUse) throw new HttpError(409, `This level is taught in ${inUse} class(es). Delete those classes first.`);
    const stored = await storedNamesWhere({ lesson: { module: { levelId: req.params.id } } });
    await prisma.level.delete({ where: { id: req.params.id } });
    await removeStored(stored);
    res.status(204).end();
  }),
);

curriculumRouter.post(
  "/modules",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(moduleInput.and(z.object({ levelId: zId })), req.body);
    const position = await prisma.module.count({ where: { levelId: d.levelId } });
    res.status(201).json(await prisma.module.create({ data: { ...d, position } }));
  }),
);
curriculumRouter.patch(
  "/modules/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(moduleInput.innerType().partial(), req.body);
    const current = await prisma.module.findUniqueOrThrow({ where: { id: req.params.id } });
    if ((d.endWeek ?? current.endWeek) < (d.startWeek ?? current.startWeek)) {
      throw new HttpError(400, "End week must be on or after start week");
    }
    res.json(await prisma.module.update({ where: { id: req.params.id }, data: d }));
  }),
);
curriculumRouter.delete(
  "/modules/:id",
  requireAdmin,
  h(async (req, res) => {
    const stored = await storedNamesWhere({ lesson: { moduleId: req.params.id } });
    await prisma.module.delete({ where: { id: req.params.id } });
    await removeStored(stored);
    res.status(204).end();
  }),
);

curriculumRouter.post(
  "/lessons",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(lessonInput.extend({ moduleId: zId }), req.body);
    const position = await prisma.lesson.count({ where: { moduleId: d.moduleId } });
    res.status(201).json(await prisma.lesson.create({ data: { ...d, position } }));
  }),
);
curriculumRouter.patch(
  "/lessons/:id",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.lesson.update({ where: { id: req.params.id }, data: parse(lessonInput.partial(), req.body) }));
  }),
);
curriculumRouter.delete(
  "/lessons/:id",
  requireAdmin,
  h(async (req, res) => {
    const stored = await storedNamesWhere({ lessonId: req.params.id });
    await prisma.lesson.delete({ where: { id: req.params.id } });
    await removeStored(stored);
    res.status(204).end();
  }),
);

/** Set the order of siblings: ids are given in their new order. */
curriculumRouter.post(
  "/reorder",
  requireAdmin,
  h(async (req, res) => {
    const { kind, ids } = parse(z.object({ kind: z.enum(["program", "level", "module", "lesson"]), ids: z.array(zId).min(1) }), req.body);
    const delegate = {
      program: prisma.program,
      level: prisma.level,
      module: prisma.module,
      lesson: prisma.lesson,
    }[kind] as unknown as { update: (a: { where: { id: string }; data: { position: number } }) => Promise<unknown> };
    await prisma.$transaction(ids.map((id, position) => delegate.update({ where: { id }, data: { position } }) as never));
    res.json({ ok: true });
  }),
);
