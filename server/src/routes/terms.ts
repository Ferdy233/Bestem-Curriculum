import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin, zDate, zName } from "../lib.js";
import { startNextTerm } from "../nextTerm.js";

export const termsRouter = Router();

const termInput = z
  .object({
    name: zName,
    academicYear: zName,
    startDate: zDate,
    endDate: zDate,
  })
  .refine((t) => t.endDate >= t.startDate, { message: "End date must be after start date", path: ["endDate"] });

termsRouter.get(
  "/terms",
  h(async (_req, res) => {
    res.json(
      await prisma.term.findMany({
        orderBy: { startDate: "desc" },
        include: { _count: { select: { classes: true } } },
      }),
    );
  }),
);

termsRouter.post(
  "/terms",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(termInput, req.body);
    const first = (await prisma.term.count()) === 0;
    res.status(201).json(await prisma.term.create({ data: { ...d, isCurrent: first } }));
  }),
);

termsRouter.patch(
  "/terms/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(termInput.innerType().partial(), req.body);
    const current = await prisma.term.findUniqueOrThrow({ where: { id: req.params.id } });
    if ((d.endDate ?? current.endDate) < (d.startDate ?? current.startDate)) throw new HttpError(400, "End date must be after start date");
    res.json(await prisma.term.update({ where: { id: req.params.id }, data: d }));
  }),
);

termsRouter.delete(
  "/terms/:id",
  requireAdmin,
  h(async (req, res) => {
    const n = await prisma.class.count({ where: { termId: req.params.id } });
    if (n) throw new HttpError(409, `This term has ${n} class(es). Move or delete them first.`);
    await prisma.term.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

termsRouter.post(
  "/terms/:id/make-current",
  requireAdmin,
  h(async (req, res) => {
    await prisma.term.findUniqueOrThrow({ where: { id: req.params.id } });
    await prisma.$transaction([
      prisma.term.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } }),
      prisma.term.update({ where: { id: req.params.id }, data: { isCurrent: true } }),
    ]);
    res.json({ ok: true });
  }),
);

/** Moves on from the term that just ended: First, Second, Third, then First of the next school year. */
termsRouter.post(
  "/terms/start-next",
  requireAdmin,
  h(async (_req, res) => {
    res.json(await startNextTerm());
  }),
);

/** Closing a term locks every class in it. All classes must have published results first. */
termsRouter.post(
  "/terms/:id/close",
  requireAdmin,
  h(async (req, res) => {
    const unpublished = await prisma.class.findMany({
      where: { termId: req.params.id, resultsStatus: { not: "PUBLISHED" }, enrollments: { some: {} } },
      select: { name: true },
    });
    if (unpublished.length) {
      throw new HttpError(
        409,
        `Publish results for every class before ending the term. Still to publish: ${unpublished.map((c) => c.name).join(", ")}`,
      );
    }
    res.json(await prisma.term.update({ where: { id: req.params.id }, data: { status: "CLOSED" } }));
  }),
);

termsRouter.post(
  "/terms/:id/reopen",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.term.update({ where: { id: req.params.id }, data: { status: "OPEN" } }));
  }),
);
