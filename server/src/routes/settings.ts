import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin, zId, zName, zShort } from "../lib.js";
import { mailConfigured, sendMail } from "../mailer.js";
import { TZ } from "../time.js";

export const settingsRouter = Router();

async function getSettings() {
  return prisma.setting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** Everything about grading and report cards. Readable by all staff. */
settingsRouter.get(
  "/settings",
  h(async (_req, res) => {
    const [settings, categories, bands] = await Promise.all([
      getSettings(),
      prisma.assessmentCategory.findMany({ orderBy: { position: "asc" }, include: { _count: { select: { assessments: true } } } }),
      prisma.gradeBand.findMany({ orderBy: { minScore: "desc" } }),
    ]);
    res.json({ settings, categories, bands, mail: { configured: mailConfigured(), timezone: TZ } });
  }),
);

settingsRouter.patch(
  "/settings",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(
      z.object({
        schoolName: zName.optional(),
        schoolAddress: zShort.optional(),
        showPositions: z.boolean().optional(),
        reportFootnote: z.string().max(1000).optional(),
        remindersEnabled: z.boolean().optional(),
        dailyDigestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM").optional(),
        reminderMinutesBefore: z.coerce.number().int().min(0).max(1440).optional(),
        reportReminders: z.boolean().optional(),
        workStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM").optional(),
        lateInviteMinutes: z.coerce.number().int().min(1).max(600).optional(),
        lateInviteCount: z.coerce.number().int().min(1).max(31).optional(),
        missedWarnCount: z.coerce.number().int().min(1).max(100).optional(),
      }),
      req.body,
    );
    await getSettings();
    res.json(await prisma.setting.update({ where: { id: 1 }, data: d }));
  }),
);

/** Replace the list of assessment categories. Categories left out are deleted (their assessments become uncategorised). */
settingsRouter.put(
  "/settings/categories",
  requireAdmin,
  h(async (req, res) => {
    const { categories } = parse(
      z.object({
        categories: z
          .array(z.object({ id: zId.optional(), name: zName, weight: z.coerce.number().min(0).max(100) }))
          .min(1, "Keep at least one category"),
      }),
      req.body,
    );
    const total = categories.reduce((s, c) => s + c.weight, 0);
    if (Math.abs(total - 100) > 0.01) throw new HttpError(400, `Weights must add up to 100% (they add up to ${total}%)`);
    const keep = categories.filter((c) => c.id).map((c) => c.id!);
    await prisma.$transaction([
      prisma.assessmentCategory.deleteMany({ where: { id: { notIn: keep } } }),
      ...categories.map((c, position) =>
        c.id
          ? prisma.assessmentCategory.update({ where: { id: c.id }, data: { name: c.name, weight: c.weight, position } })
          : prisma.assessmentCategory.create({ data: { name: c.name, weight: c.weight, position } }),
      ),
    ]);
    res.json({ ok: true });
  }),
);

settingsRouter.put(
  "/settings/grade-bands",
  requireAdmin,
  h(async (req, res) => {
    const { bands } = parse(
      z.object({
        bands: z
          .array(z.object({ grade: z.string().trim().min(1).max(10), minScore: z.coerce.number().min(0).max(100), remark: z.string().default("") }))
          .min(1),
      }),
      req.body,
    );
    if (!bands.some((b) => b.minScore === 0)) throw new HttpError(400, "One grade must start at 0% so every score gets a grade");
    if (new Set(bands.map((b) => b.minScore)).size !== bands.length) throw new HttpError(400, "Two grades can't start at the same score");
    if (new Set(bands.map((b) => b.grade.toUpperCase())).size !== bands.length) throw new HttpError(400, "Each grade letter must be different");
    await prisma.$transaction([prisma.gradeBand.deleteMany(), prisma.gradeBand.createMany({ data: bands })]);
    res.json({ ok: true });
  }),
);

/** Recent emails, newest first (skipped digests hidden). */
settingsRouter.get(
  "/email-log",
  requireAdmin,
  h(async (_req, res) => {
    res.json(await prisma.emailLog.findMany({ where: { status: { not: "SKIPPED" } }, orderBy: { createdAt: "desc" }, take: 100 }));
  }),
);

settingsRouter.post(
  "/settings/test-email",
  requireAdmin,
  h(async (req, res) => {
    const result = await sendMail({
      to: req.user!.email,
      subject: "BeSTEM test email",
      text: `Hi ${req.user!.name.split(" ")[0]},\n\nIf you can read this, email reminders are working.`,
      kind: "test",
    });
    res.json({ result });
  }),
);
