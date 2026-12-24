import { Router } from "express";
import { z } from "zod";
import { h, HttpError, parse, prisma, requireAdmin } from "../lib.js";
import { leaderboard, openIssues, trend } from "../performance.js";
import { dateOnly, localDate } from "../time.js";

export const adminRouter = Router();

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

adminRouter.get(
  "/leaderboard",
  requireAdmin,
  h(async (req, res) => {
    const q = parse(z.object({ from: zDay.optional(), to: zDay.optional() }), req.query);
    const term = await prisma.term.findFirst({ where: { isCurrent: true } });
    const to = q.to ? dateOnly(q.to) : term?.endDate ?? dateOnly(localDate());
    const from = q.from ? dateOnly(q.from) : term?.startDate ?? new Date(+to - 90 * 864e5);
    if (to < from || +to - +from > 400 * 864e5) throw new HttpError(400, "Choose a period of up to a year, ending after it starts");
    res.json({ ...(await leaderboard(from, to)), trend: await trend(from, to) });
  }),
);

adminRouter.get(
  "/open-issues",
  requireAdmin,
  h(async (_req, res) => {
    const term = await prisma.term.findFirst({ where: { isCurrent: true } });
    res.json({ term, issues: term ? await openIssues(term) : [] });
  }),
);

// ---------- Backup and restore ----------

/** Parents before children. Sign-in devices, fingerprints and the email log are left out. Uploaded files are not in the database. */
const MODELS = ["setting", "user", "term", "assessmentCategory", "gradeBand", "program", "level", "module", "lesson", "lessonFile", "school", "student", "class", "enrollment", "timetableSlot", "session", "sessionReport", "staffAttendance", "attendance", "assessment", "grade", "termResult", "event", "post", "picture", "comment", "message", "flag", "sanction"] as const;
const PAGE = 500;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (name: string) => (prisma as any)[name];
const zModel = z.enum(MODELS);

adminRouter.get("/backup", requireAdmin, (_req, res) => void res.json({ models: MODELS }));

adminRouter.get(
  "/backup/:model",
  requireAdmin,
  h(async (req, res) => {
    const model = parse(zModel, req.params.model);
    const skip = parse(z.coerce.number().int().min(0).default(0), req.query.skip);
    const rows = await table(model).findMany({ orderBy: { id: "asc" }, skip, take: PAGE });
    res.json({ rows, more: rows.length === PAGE });
  }),
);

/** Puts records back as they were in the backup. Nothing is deleted: newer records stay. */
adminRouter.post(
  "/restore/:model",
  requireAdmin,
  h(async (req, res) => {
    const model = parse(zModel, req.params.model);
    const { rows } = parse(z.object({ confirm: z.literal("RESTORE"), rows: z.array(z.object({ id: z.union([z.string().min(1), z.number()]) }).passthrough()).max(PAGE) }), req.body);
    let restored = 0, skipped = 0;
    for (const row of rows as Record<string, unknown>[]) {
      const { id, ...data } = row;
      if (model === "user") {
        // Never change a password that is in use, or lock out the admin doing the restore.
        const clash = await prisma.user.findUnique({ where: { email: String(data.email) } });
        if (clash && clash.id !== id) Object.assign(data, { email: `restored-${id}-${data.email}`, active: false });
      }
      const update = { ...data };
      if (model === "user") delete update.passwordHash;
      try {
        await table(model).upsert({ where: { id }, create: { id, ...data }, update });
        restored++;
      } catch (e) {
        console.error(`Restore ${model} ${id}:`, (e as Error).message.slice(-300));
        skipped++;
      }
    }
    res.json({ restored, skipped });
  }),
);
