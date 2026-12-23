import { Check, ChevronLeft, ChevronRight, MapPin, Users } from "lucide-react";
import { useState } from "react";
import { api, fmtDay, type AttendanceStatus } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { okToLeave, useUnsaved } from "../lib/unsaved";
import { STATUSES } from "../components/ClassTabs";
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, cx } from "../components/ui";

type Row = { id: string; name: string; role: string; status: AttendanceStatus | null; note: string; markedBy: string; clock: { time: string; late: number; lat: number; lng: number; accuracy: number; away: { school: string; metres: number } | null } | null; schools: string[]; month: Partial<Record<AttendanceStatus, number>> };
type Register = { date: string; today: string; workStart: string; people: Row[] };
type Marks = Record<string, { status: AttendanceStatus | null; note: string }>;

const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

/** Admins only: who on the team was at work, one day at a time. */
export default function StaffAttendancePage() {
  const [day, setDay] = useState("");
  const { data, isLoading, error } = useApi<Register>(["staff-attendance", day], `/staff-attendance${day ? `?date=${day}` : ""}`);
  const go = (d: string) => d && okToLeave() && setDay(d);
  return (
    <>
      <PageHeader title="Staff attendance" subtitle="See who clocked in and where, and correct any mark. Only administrators can see this page." />
      {data && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Button variant="secondary" aria-label="Day before" onClick={() => go(shift(data.date, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input type="date" aria-label="Day" className="w-auto" max={data.today} value={data.date} onChange={(e) => go(e.target.value)} />
          <Button variant="secondary" aria-label="Day after" disabled={data.date >= data.today} onClick={() => go(shift(data.date, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="mr-auto text-sm font-medium text-slate-700">{fmtDay(data.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
          <ReportingTime key={data.workStart} now={data.workStart} />
        </div>
      )}
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorBox error={error} />
      ) : !data.people.length ? (
        <Empty title="No staff yet" icon={<Users className="h-5 w-5" />} />
      ) : (
        <DayRegister key={data.date} data={data} />
      )}
    </>
  );
}

/** Applies to clock-ins from now on. The other limits are on the settings page. */
function ReportingTime({ now }: { now: string }) {
  const [time, setTime] = useState(now);
  const save = useMut(() => api("/settings", { method: "PATCH", body: { workStart: time } }), [["staff-attendance"], ["settings"]]);
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label htmlFor="reporting-time" className="font-medium text-slate-700">
        Late from
      </label>
      <Input id="reporting-time" type="time" required className="w-auto" value={time} onChange={(e) => setTime(e.target.value)} />
      {time !== now && (
        <Button type="submit" size="sm" loading={save.isPending}>
          Save time
        </Button>
      )}
      <ErrorBox error={save.error} />
    </form>
  );
}

function DayRegister({ data }: { data: Register }) {
  const [marks, setMarks] = useState<Marks>(() => Object.fromEntries(data.people.map((p) => [p.id, { status: p.status, note: p.note }])));
  const [saved, setSaved] = useState(false);
  const changed = data.people.filter((p) => marks[p.id] && (marks[p.id]!.status !== p.status || marks[p.id]!.note !== p.note));
  useUnsaved(changed.length > 0);
  const save = useMut(
    () => api("/staff-attendance", { method: "PUT", body: { date: data.date, marks: changed.map((p) => ({ userId: p.id, ...marks[p.id] })) } }),
    [["staff-attendance"], ["sanctions"]],
    () => setSaved(true),
  );
  const set = (id: string, m: Partial<Marks[string]>) => {
    setSaved(false);
    setMarks((all) => ({ ...all, [id]: { ...(all[id] ?? { status: null, note: "" }), ...m } }));
  };
  const month = fmtDay(data.date, { month: "long" });
  return (
    <Card className="p-5">
      <div className="mb-3 flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => data.people.forEach((p) => !marks[p.id]?.status && set(p.id, { status: "PRESENT" }))}>
          Mark the rest present
        </Button>
      </div>
      <ul className="divide-y divide-slate-100">
        {data.people.map((p) => {
          const m = marks[p.id];
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
              <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
                <Avatar name={p.name} />
                <div className="min-w-0 text-sm">
                  <div className="font-medium text-slate-900">
                    {p.name} {p.role === "ADMIN" && <Badge tone="blue">Admin</Badge>}
                  </div>
                  <div className="text-slate-500">{p.schools.length ? p.schools.join(", ") : "No classes this day"}</div>
                  {p.clock && (
                    <div className={cx("mt-0.5", p.clock.late > 0 ? "font-medium text-amber-800" : "text-slate-700")}>
                      Clocked in {p.clock.time}
                      {p.clock.late > 0 && `, ${p.clock.late} min late`}
                      {" · "}
                      <a href={`https://www.google.com/maps?q=${p.clock.lat},${p.clock.lng}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                        <MapPin className="h-3.5 w-3.5" /> Location
                      </a>{" "}
                      <span className="text-xs font-normal text-slate-500">within {p.clock.accuracy} m</span>
                    </div>
                  )}
                  {p.clock?.away && (
                    <div className="mt-0.5 font-medium text-red-700">
                      Away from school: {p.clock.away.metres < 1000 ? `${p.clock.away.metres} m` : `${(p.clock.away.metres / 1000).toFixed(1)} km`} from {p.clock.away.school}
                    </div>
                  )}
                  <div className="text-xs text-slate-500">
                    {month}: {STATUSES.filter((s) => p.month[s.id]).map((s) => `${p.month[s.id]} ${s.label.toLowerCase()}`).join(", ") || "nothing marked yet"}
                    {p.markedBy && ` · Marked by ${p.markedBy}`}
                  </div>
                </div>
              </div>
              <div className="flex gap-1" role="group" aria-label={`Attendance for ${p.name}`}>
                {STATUSES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={m?.status === s.id}
                    onClick={() => set(p.id, { status: m?.status === s.id ? null : s.id })}
                    className={cx("rounded-md border px-3 py-2 text-xs font-medium", m?.status === s.id ? s.cls : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {m?.status && <Input aria-label={`Note about ${p.name}`} placeholder="Note, such as time in or reason" maxLength={300} className="basis-full sm:max-w-xs sm:basis-56" value={m.note} onChange={(e) => set(p.id, { note: e.target.value })} />}
            </li>
          );
        })}
      </ul>
      <ErrorBox error={save.error} />
      <div className="mt-4 flex items-center justify-end gap-3">
        {saved && !changed.length && (
          <span className="flex items-center gap-1 text-sm text-emerald-700">
            <Check className="h-4 w-4" /> Saved
          </span>
        )}
        <Button disabled={!changed.length} loading={save.isPending} onClick={() => save.mutate()}>
          Save attendance
        </Button>
      </div>
    </Card>
  );
}
