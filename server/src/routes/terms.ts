import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin, zDate, zName } from "../lib.js";
import { startNextTerm } from "../nextTerm.js";
import { openIssues } from "../performance.js";

export const termsRouter = Router();

const zOverride = z.object({ override: z.boolean().optional(), reason: z.string().trim().max(500).default("") });

/** Refuses while anything is open, unless an admin overrides with a written reason. Returns what to save on the term. */
async function termLock(term: { id: string; name: string }, body: unknown) {
  const { override, reason } = parse(zOverride, body ?? {});
  const issues = await openIssues(term);
  if (!issues.length) return {};
  if (override && reason.length >= 5) return { overrideReason: reason };
  const some = issues.slice(0, 8).map((i) => i.text).join("; ");
  throw new HttpError(409, `${term.name} still has ${issues.length} open item(s): ${some}${issues.length > 8 ? "; …" : ""}. ${override ? "Write a reason to override." : "Settle them first, or override with a reason."}`, "OPEN_ISSUES");
}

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
    const target = await prisma.term.findUniqueOrThrow({ where: { id: req.params.id } });
    // Moving on to a later term by hand mustn't be a way round the lock. Going back is allowed.
    const running = await prisma.term.findFirst({ where: { isCurrent: true, status: "OPEN", startDate: { lt: target.startDate } } });
    if (running) {
      const saved = await termLock(running, req.body);
      if (saved.overrideReason) await prisma.term.update({ where: { id: running.id }, data: { ...saved, overrideBy: req.user!.name } });
    }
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
  h(async (req, res) => {
    const ended = await prisma.term.findFirst({ where: { isCurrent: true, status: "CLOSED", overrideReason: null } });
    if (ended) {
      const saved = await termLock(ended, req.body);
      if (saved.overrideReason) await prisma.term.update({ where: { id: ended.id }, data: { ...saved, overrideBy: req.user!.name } });
    }
    res.json(await startNextTerm());
  }),
);

/** Closing a term locks every class in it. See openIssues for what has to be settled first. */
termsRouter.post(
  "/terms/:id/close",
  requireAdmin,
  h(async (req, res) => {
    const term = await prisma.term.findUniqueOrThrow({ where: { id: req.params.id } });
    const saved = await termLock(term, req.body);
    res.json(await prisma.term.update({ where: { id: term.id }, data: { status: "CLOSED", ...saved, overrideBy: saved.overrideReason ? req.user!.name : null, overrideReason: saved.overrideReason ?? null } }));
  }),
);

termsRouter.post(
  "/terms/:id/reopen",
  requireAdmin,
  h(async (req, res) => {
    res.json(await prisma.term.update({ where: { id: req.params.id }, data: { status: "OPEN", overrideReason: null, overrideBy: null } }));
  }),
);
