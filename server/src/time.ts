/**
 * Date/time helpers. Timetable times are local wall-clock times ("HH:MM") in APP_TIMEZONE
 * (default Africa/Accra). A session's `date` is its local calendar date stored as UTC midnight.
 */
export const TZ = process.env.APP_TIMEZONE || "Africa/Accra";

const parts = (d: Date) => {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

/** Local calendar date "YYYY-MM-DD" of an instant. */
export const localDate = (d = new Date()) => parts(d).date;
/** Local wall-clock time "HH:MM" of an instant. */
export const localTime = (d = new Date()) => parts(d).time;

/** "YYYY-MM-DD" → UTC midnight Date (how session dates are stored). */
export const dateOnly = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
/** Stored date → "YYYY-MM-DD". */
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The instant at which local date+time happens in TZ. */
export function zonedInstant(dateYmd: string, hhmm: string): Date {
  const guess = new Date(`${dateYmd}T${hhmm}:00.000Z`);
  // Offset of TZ at that moment: difference between what TZ shows and UTC.
  const shown = parts(guess);
  const shownAsUtc = new Date(`${shown.date}T${shown.time}:00.000Z`);
  return new Date(guess.getTime() - (shownAsUtc.getTime() - guess.getTime()));
}

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const prettyDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
