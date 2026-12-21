import { Router } from "express";
import { z } from "zod";
import { h, HttpError, isAdmin, parse, prisma, requireAdmin } from "../lib.js";
import { APP_URL, sendMail } from "../mailer.js";
import { addDays, dateOnly, localDate, prettyDate, ymd } from "../time.js";

export const eventsRouter = Router();

const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM")
  .or(z.literal("").transform(() => null))
  .nullable()
  .optional();

const eventInput = z
  .object({
    title: z.string().trim().min(1, "required").max(200),
    description: z.string().max(5000).default(""),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD"),
    startTime: hhmm,
    endTime: hhmm,
    location: z.string().max(300).default(""),
    schoolIds: z.array(z.string().min(1)).default([]),
    instructorIds: z.array(z.string().min(1)).default([]),
  })
  .refine((e) => !e.startTime || !e.endTime || e.endTime > e.startTime, { message: "must be after the start time", path: ["endTime"] });

const include = {
  schools: { select: { id: true, name: true, contactName: true, contactEmail: true }, orderBy: { name: "asc" } },
  instructors: { select: { id: true, name: true, email: true, active: true }, orderBy: { name: "asc" } },
  createdBy: { select: { id: true, name: true } },
} as const;

/** Instructors only see events they're invited to. */
const visibleTo = (req: Parameters<typeof isAdmin>[0]) => (isAdmin(req) ? {} : { instructors: { some: { id: req.user!.id } } });

eventsRouter.get(
  "/events",
  h(async (req, res) => {
    const past = req.query.when === "past";
    const today = dateOnly(localDate());
    res.json(
      await prisma.event.findMany({
        where: { ...visibleTo(req), date: past ? { lt: today } : { gte: today } },
        orderBy: past ? [{ date: "desc" }, { startTime: "desc" }] : [{ date: "asc" }, { startTime: "asc" }],
        include,
        take: past ? 100 : undefined,
      }),
    );
  }),
);

eventsRouter.get(
  "/events/:id",
  h(async (req, res) => {
    const event = await prisma.event.findFirst({ where: { id: req.params.id, ...visibleTo(req) }, include });
    if (!event) throw new HttpError(404, "Event not found");
    res.json(event);
  }),
);

const toData = (d: z.infer<typeof eventInput>) => ({
  title: d.title,
  description: d.description,
  date: dateOnly(d.date),
  startTime: d.startTime ?? null,
  endTime: d.endTime ?? null,
  location: d.location,
});

eventsRouter.post(
  "/events",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(eventInput, req.body);
    const event = await prisma.event.create({
      data: {
        ...toData(d),
        createdById: req.user!.id,
        schools: { connect: d.schoolIds.map((id) => ({ id })) },
        instructors: { connect: d.instructorIds.map((id) => ({ id })) },
      },
      include,
    });
    res.status(201).json(event);
  }),
);

eventsRouter.put(
  "/events/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(eventInput, req.body);
    const event = await prisma.event.update({
      where: { id: req.params.id },
      data: {
        ...toData(d),
        schools: { set: d.schoolIds.map((id) => ({ id })) },
        instructors: { set: d.instructorIds.map((id) => ({ id })) },
      },
      include,
    });
    res.json(event);
  }),
);

eventsRouter.delete(
  "/events/:id",
  requireAdmin,
  h(async (req, res) => {
    // MongoDB keeps many-to-many links as id lists on both sides: unlink first so no stale ids are left behind.
    await prisma.$transaction([
      prisma.event.update({ where: { id: req.params.id }, data: { schools: { set: [] }, instructors: { set: [] } } }),
      prisma.event.delete({ where: { id: req.params.id } }),
    ]);
    res.status(204).end();
  }),
);

/** Admin emails a reminder about the event to its schools' contacts and/or its instructors, right now. */
eventsRouter.post(
  "/events/:id/remind",
  requireAdmin,
  h(async (req, res) => {
    const opts = parse(
      z.object({ schools: z.boolean().default(true), instructors: z.boolean().default(true), message: z.string().max(2000).default("") }),
      req.body ?? {},
    );
    if (!opts.schools && !opts.instructors) throw new HttpError(400, "Choose schools, instructors or both");
    const event = await prisma.event.findUnique({ where: { id: req.params.id }, include });
    if (!event) throw new HttpError(404, "Event not found");
    const settings = await prisma.setting.findUnique({ where: { id: 1 } });
    const org = settings?.schoolName || "BeSTEM Innovation Hub";

    const today = localDate();
    const day = ymd(event.date);
    const when =
      day === today ? "today" : day === ymd(addDays(dateOnly(today), 1)) ? "tomorrow" : `on ${prettyDate(event.date)}`;
    const time = event.startTime ? `${event.startTime}${event.endTime ? `–${event.endTime}` : ""}` : "";
    const details = [
      `• When: ${prettyDate(event.date)}${time ? `, ${time}` : ""}`,
      event.location ? `• Where: ${event.location}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    const extra = [event.description.trim(), opts.message.trim() && `Note from ${req.user!.name}: ${opts.message.trim()}`].filter(Boolean) as string[];
    const subject = `Reminder: ${event.title} ${when}${event.startTime ? ` at ${event.startTime}` : ""}`;

    type Outcome = { name: string; to?: string; status: string };
    const sent: Outcome[] = [];
    const skipped: Outcome[] = [];

    if (opts.schools) {
      for (const s of event.schools) {
        if (!s.contactEmail) {
          skipped.push({ name: s.name, status: "No contact email on the school's record" });
          continue;
        }
        const status = await sendMail({
          to: s.contactEmail,
          subject,
          text: [
            `Dear ${s.contactName.trim() || `${s.name} team`},`,
            `This is a reminder that ${s.name} is invited to ${event.title} ${when}.`,
            details,
            ...extra,
            "If you have any questions, just reply to this email.",
            `Kind regards,\n${org}`,
          ].join("\n\n"),
          kind: "event-reminder",
          external: true,
          replyTo: req.user!.email,
        });
        (status === "FAILED" ? skipped : sent).push({ name: s.name, to: s.contactEmail, status: status === "FAILED" ? "Sending failed" : status });
      }
    }

    if (opts.instructors) {
      for (const u of event.instructors) {
        if (!u.active) {
          skipped.push({ name: u.name, status: "Account is inactive" });
          continue;
        }
        const schools = event.schools.map((s) => s.name);
        const status = await sendMail({
          to: u.email,
          subject,
          text: [
            `Hi ${u.name.split(" ")[0]},`,
            `This is a reminder that you're down for ${event.title} ${when}.`,
            details,
            schools.length ? `Schools taking part:\n${schools.map((n) => `• ${n}`).join("\n")}` : null,
            ...extra,
          ]
            .filter(Boolean)
            .join("\n\n"),
          kind: "event-reminder",
          link: { url: `${APP_URL}/events`, label: "View events" },
        });
        (status === "FAILED" ? skipped : sent).push({ name: u.name, to: u.email, status: status === "FAILED" ? "Sending failed" : status });
      }
    }

    if (sent.length) await prisma.event.update({ where: { id: event.id }, data: { lastReminderAt: new Date() } });
    res.json({ sent, skipped });
  }),
);
