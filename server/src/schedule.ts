import { prisma } from "./lib.js";
import { addDays, dateOnly, localDate, toMinutes, ymd } from "./time.js";

/** A session nobody has touched yet: safe to delete and recreate when its slot changes. */
const untouched = {
  status: "SCHEDULED" as const,
  isException: false,
  lessonId: null,
  notes: "",
  report: { is: null },
  attendance: { none: {} },
};

/** Dates from `from` to `to` (inclusive, stored-date form) that fall on dayOfWeek. */
export function slotDates(dayOfWeek: number, from: Date, to: Date) {
  const out: Date[] = [];
  let d = new Date(from);
  d = addDays(d, (dayOfWeek - d.getUTCDay() + 7) % 7);
  for (; d <= to; d = addDays(d, 7)) out.push(d);
  return out;
}

/** Future dates a slot would generate (from today, or its start date if later). */
export function futureSlotDates(slot: { dayOfWeek: number; startDate: Date; endDate: Date }) {
  const today = dateOnly(localDate());
  return slotDates(slot.dayOfWeek, slot.startDate > today ? slot.startDate : today, slot.endDate);
}

const overlaps = (a1: string, a2: string, b1: string, b2: string) => toMinutes(a1) < toMinutes(b2) && toMinutes(b1) < toMinutes(a2);

/** Sessions that would double-book an instructor on these dates and times. */
export async function findClashes(opts: { instructorId: string | null; dates: Date[]; startTime: string; endTime: string; excludeSlotId?: string; excludeSessionId?: string }) {
  if (!opts.instructorId || opts.dates.length === 0) return [];
  const others = await prisma.session.findMany({
    where: {
      instructorId: opts.instructorId,
      date: { in: opts.dates },
      status: { not: "CANCELLED" },
      startTime: { not: null },
      ...(opts.excludeSlotId ? { OR: [{ slotId: null }, { slotId: { not: opts.excludeSlotId } }] } : {}),
      ...(opts.excludeSessionId ? { id: { not: opts.excludeSessionId } } : {}),
    },
    include: { class: { select: { name: true, school: { select: { name: true } } } } },
  });
  return others
    .filter((s) => overlaps(opts.startTime, opts.endTime, s.startTime!, s.endTime ?? s.startTime!))
    .map((s) => ({ date: ymd(s.date), startTime: s.startTime, endTime: s.endTime, className: s.class.name, school: s.class.school?.name ?? null }));
}

/**
 * Bring a slot's future sessions in line with the slot: delete untouched future occurrences,
 * then create one for every future date that doesn't already have a session from this slot.
 * Past sessions, and any an admin edited or an instructor started recording, are kept.
 */
export async function regenerateSlot(slotId: string) {
  const slot = await prisma.timetableSlot.findUniqueOrThrow({ where: { id: slotId }, include: { class: { select: { instructorId: true } } } });
  const today = dateOnly(localDate());
  await prisma.session.deleteMany({ where: { slotId, date: { gte: today }, ...untouched } });
  const kept = await prisma.session.findMany({ where: { slotId, date: { gte: today } }, select: { date: true } });
  const keptDates = new Set(kept.map((k) => ymd(k.date)));
  const dates = futureSlotDates(slot).filter((d) => !keptDates.has(ymd(d)));
  await prisma.session.createMany({
    data: dates.map((date) => ({
      classId: slot.classId,
      slotId: slot.id,
      date,
      startTime: slot.startTime,
      endTime: slot.endTime,
      instructorId: slot.instructorId ?? slot.class.instructorId,
    })),
  });
  return dates.length;
}

/** Remove a slot's untouched future sessions (used before deleting the slot). */
export async function clearFutureSlotSessions(slotId: string) {
  await prisma.session.deleteMany({ where: { slotId, date: { gte: dateOnly(localDate()) }, ...untouched } });
}
