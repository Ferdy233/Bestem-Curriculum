import { Bell, CalendarPlus, ChevronLeft, ChevronRight, Clock, FileText, MapPin, Pencil, Plus, User } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LOCALE,
  ApiError,
  api,
  DAYS,
  DAYS_SHORT,
  fmtDay,
  reportStatusLabel,
  reportStatusTone,
  termLabel,
  timeRange,
  toDateInput,
  ymdLocal,
  type CalendarSession,
  type ClassSummary,
  type School,
  type Slot,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, cx, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from "../components/ui";

type Tab = "week" | "slots";
const keys = [["timetable"], ["slots"], ["dashboard"], ["reports"], ["school"], ["staff"], ["classes"]];

/** Monday of the week containing d (local). */
const mondayOf = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const addDaysLocal = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export default function TimetablePage() {
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "week";
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  return (
    <>
      <PageHeader
        title={isAdmin ? "Timetable" : "My timetable"}
        subtitle={isAdmin ? "Weekly slots generate each dated session for the term. Instructors get email reminders." : "Your sessions. You'll get an email reminder before each one."}
      />
      {isAdmin && (
        <Tabs<Tab>
          value={tab}
          onChange={(t) => set("tab", t === "week" ? "" : t)}
          tabs={[
            { id: "week", label: "Week view" },
            { id: "slots", label: "Weekly slots" },
          ]}
        />
      )}
      {tab === "week" || !isAdmin ? <WeekView params={params} set={set} /> : <SlotsView params={params} set={set} />}
    </>
  );
}

function Filters({ params, set }: { params: URLSearchParams; set: (k: string, v: string) => void }) {
  const schools = useApi<School[]>(["schools"], "/schools");
  const staff = useApi<{ id: string; name: string }[]>(["instructors"], "/instructors");
  return (
    <>
      <Select className="w-48" value={params.get("school") ?? ""} onChange={(e) => set("school", e.target.value)} aria-label="School">
        <option value="">All schools</option>
        {(schools.data ?? []).filter((s) => s.active).map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
      <Select className="w-48" value={params.get("instructor") ?? ""} onChange={(e) => set("instructor", e.target.value)} aria-label="Instructor">
        <option value="">All instructors</option>
        {(staff.data ?? []).map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </Select>
    </>
  );
}

// ====================== Week view ======================

function WeekView({ params, set }: { params: URLSearchParams; set: (k: string, v: string) => void }) {
  const { isAdmin } = useAuth();
  const start = useMemo(() => mondayOf(params.get("week") ? new Date(params.get("week") + "T00:00") : new Date()), [params]);
  const days = Array.from({ length: 7 }, (_, i) => addDaysLocal(start, i));
  const from = ymdLocal(days[0]), to = ymdLocal(days[6]);
  const qs = new URLSearchParams({ from, to });
  if (params.get("school")) qs.set("schoolId", params.get("school")!);
  if (params.get("instructor")) qs.set("instructorId", params.get("instructor")!);
  const { data, isLoading, error } = useApi<CalendarSession[]>(["timetable", qs.toString()], `/timetable/sessions?${qs}`);
  const [open, setOpen] = useState<CalendarSession | null>(null);
  const [adding, setAdding] = useState(false);
  const todayStr = ymdLocal(new Date());

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => set("week", ymdLocal(addDaysLocal(start, -7)))} aria-label="Previous week">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="secondary" size="sm" onClick={() => set("week", "")}>
          This week
        </Button>
        <Button variant="secondary" size="sm" onClick={() => set("week", ymdLocal(addDaysLocal(start, 7)))} aria-label="Next week">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <span className="ml-1 font-medium text-slate-800">
          {days[0].toLocaleDateString(LOCALE, { day: "numeric", month: "short" })} – {days[6].toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" })}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {isAdmin && <Filters params={params} set={set} />}
          {isAdmin && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <CalendarPlus className="h-4 w-4" /> One-off session
            </Button>
          )}
        </div>
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <div className="grid gap-3 md:grid-cols-7">
          {days.map((d) => {
            const ds = ymdLocal(d);
            const items = data!.filter((s) => s.date.slice(0, 10) === ds);
            return (
              <div key={ds} className={cx("min-h-[6rem] rounded-lg border bg-white p-2", ds === todayStr ? "border-brand-500 ring-1 ring-brand-200" : "border-slate-200")}>
                <div className={cx("mb-2 text-xs font-semibold uppercase", ds === todayStr ? "text-brand-700" : "text-slate-500")}>
                  {DAYS_SHORT[d.getDay()]} {d.getDate()}
                </div>
                <div className="space-y-1.5">
                  {items.length === 0 && <p className="text-xs text-slate-300">—</p>}
                  {items.map((s) => (
                    <SessionChip key={s.id} s={s} onClick={() => setOpen(s)} showInstructor={isAdmin} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        <span className="mr-3 inline-block h-2 w-2 rounded-full bg-brand-500" />Scheduled
        <span className="mx-3 inline-block h-2 w-2 rounded-full bg-emerald-500" />Reported
        <span className="mx-3 inline-block h-2 w-2 rounded-full bg-amber-400" />Report due
        <span className="mx-3 inline-block h-2 w-2 rounded-full bg-slate-300" />Cancelled
      </p>
      {open && <SessionModal session={open} onClose={() => setOpen(null)} />}
      {adding && <OneOffModal onClose={() => setAdding(false)} />}
    </>
  );
}

function sessionState(s: CalendarSession) {
  if (s.status === "CANCELLED") return "cancelled";
  if (s.report) return "reported";
  if (s.date.slice(0, 10) <= ymdLocal(new Date())) return "due";
  return "scheduled";
}

function SessionChip({ s, onClick, showInstructor }: { s: CalendarSession; onClick: () => void; showInstructor: boolean }) {
  const st = sessionState(s);
  const tone = {
    cancelled: "border-slate-200 bg-slate-50 text-slate-400 line-through",
    reported: "border-emerald-200 bg-emerald-50",
    due: "border-amber-300 bg-amber-50",
    scheduled: "border-brand-200 bg-brand-50",
  }[st];
  return (
    <button onClick={onClick} className={cx("block w-full rounded-md border px-2 py-1.5 text-left text-xs hover:shadow-sm", tone)}>
      <div className="font-semibold text-slate-800">{timeRange(s) || "No time"}</div>
      <div className="truncate text-slate-700">{s.class.name}</div>
      <div className="truncate text-slate-500">{s.class.school?.name ?? ""}</div>
      {showInstructor && <div className="truncate text-slate-500">{s.instructor?.name ?? "Unassigned"}</div>}
    </button>
  );
}

function SessionModal({ session: s, onClose }: { session: CalendarSession; onClose: () => void }) {
  const { isAdmin, user } = useAuth();
  const [mode, setMode] = useState<"view" | "move" | "cancel">("view");
  const staff = useApi<{ id: string; name: string }[]>(["instructors"], isAdmin ? "/instructors" : null);
  const [f, setF] = useState({ date: s.date.slice(0, 10), startTime: s.startTime ?? "", endTime: s.endTime ?? "", instructorId: s.instructorId ?? "" });
  const [reason, setReason] = useState("");
  const [clash, setClash] = useState<string | null>(null);
  const update = useMut((body: Record<string, unknown>) => api(`/timetable/sessions/${s.id}`, { method: "PATCH", body }), keys, onClose);
  const remove = useMut(() => api(`/timetable/sessions/${s.id}`, { method: "DELETE" }), keys, onClose);
  const remind = useMut(() => api<{ result: string }>(`/timetable/sessions/${s.id}/remind`, { body: {} }), [["email-log"]]);
  const st = sessionState(s);
  const mine = s.instructorId === user?.id;

  const save = (force = false) =>
    update.mutate(
      { date: f.date, startTime: f.startTime || undefined, endTime: f.endTime || undefined, instructorId: f.instructorId || null, force },
      { onError: (e) => e instanceof ApiError && e.code === "CLASH" && setClash(e.message) },
    );

  return (
    <Modal open onClose={onClose} title={s.class.name}>
      <div className="space-y-4 text-sm">
        <div className="space-y-1.5 text-slate-700">
          <p className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-400" /> {fmtDay(s.date, { weekday: "long", day: "numeric", month: "long" })} · {timeRange(s) || "time not set"}
          </p>
          <p className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-slate-400" /> {s.class.school?.name ?? "No school"} {s.class.location && `· ${s.class.location}`}
          </p>
          <p className="flex items-center gap-2">
            <User className="h-4 w-4 text-slate-400" /> {s.instructor?.name ?? "No instructor assigned"}
          </p>
          <p className="flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-slate-400" />
            {s.status === "CANCELLED" ? (
              <span>Cancelled{s.cancelReason && `: ${s.cancelReason}`}</span>
            ) : s.report ? (
              <Badge tone={reportStatusTone[s.report.status]}>Report: {reportStatusLabel[s.report.status]}</Badge>
            ) : st === "due" ? (
              <Badge tone="amber">Report due</Badge>
            ) : (
              <span className="text-slate-500">Report after the session</span>
            )}
            {s.lesson && <span className="text-slate-500">· {s.lesson.title}</span>}
          </p>
          {!s.slotId && <p className="text-xs text-slate-400">One-off session</p>}
        </div>

        <ErrorBox error={clash ? null : update.error ?? remove.error ?? remind.error} />
        {remind.data && <p className={`text-sm ${remind.data.result === "SENT" ? "text-emerald-700" : "text-red-700"}`}>{remind.data.result === "SENT" ? "Reminder sent." : remind.data.result === "LOGGED" ? "Not sent: email isn't set up yet." : "Not sent: the email failed."}</p>}

        {mode === "move" && (
          <div className="space-y-3 rounded-md border border-slate-200 p-3">
            <div className="grid grid-cols-3 gap-2">
              <Field label="Date" className="col-span-3 sm:col-span-1">
                <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
              </Field>
              <Field label="Start">
                <Input type="time" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
              </Field>
              <Field label="End">
                <Input type="time" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
              </Field>
            </div>
            <Field label="Instructor" hint="Change for a cover teacher on this date only.">
              <Select value={f.instructorId} onChange={(e) => setF({ ...f, instructorId: e.target.value })}>
                <option value="">Unassigned</option>
                {(staff.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </Field>
            {clash && <ClashWarning message={clash} onForce={() => save(true)} loading={update.isPending} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setMode("view")}>
                Back
              </Button>
              <Button size="sm" loading={update.isPending} onClick={() => save()}>
                Save changes
              </Button>
            </div>
          </div>
        )}
        {mode === "cancel" && (
          <div className="space-y-3 rounded-md border border-slate-200 p-3">
            <Field label="Reason" hint="Shown on the timetable, e.g. “School closed for sports day”.">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setMode("view")}>
                Back
              </Button>
              <Button variant="danger" size="sm" loading={update.isPending} onClick={() => update.mutate({ status: "CANCELLED", cancelReason: reason })}>
                Cancel this session
              </Button>
            </div>
          </div>
        )}

        {mode === "view" && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            {(mine || isAdmin) && s.status !== "CANCELLED" && st !== "scheduled" && (
              <Link to={`/reports/session/${s.id}`}>
                <Button size="sm">
                  <FileText className="h-3.5 w-3.5" /> {s.report ? "View report" : "Write report"}
                </Button>
              </Link>
            )}
            {isAdmin && s.status !== "CANCELLED" && (
              <>
                <Button variant="secondary" size="sm" loading={remind.isPending} onClick={() => remind.mutate()} disabled={!s.instructorId}>
                  <Bell className="h-3.5 w-3.5" /> Send reminder
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setMode("move")}>
                  <Pencil className="h-3.5 w-3.5" /> Reschedule / cover
                </Button>
                {!s.report && (
                  <Button variant="danger" size="sm" onClick={() => setMode("cancel")}>
                    Cancel session
                  </Button>
                )}
              </>
            )}
            {isAdmin && s.status === "CANCELLED" && (
              <Button variant="secondary" size="sm" loading={update.isPending} onClick={() => update.mutate({ status: "SCHEDULED" })}>
                Reinstate
              </Button>
            )}
            {isAdmin && !s.report && s._count.attendance === 0 && <ConfirmDelete onConfirm={() => remove.mutate()} loading={remove.isPending} />}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ClashWarning({ message, onForce, loading }: { message: string; onForce: () => void; loading?: boolean }) {
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p>{message}</p>
      <Button variant="secondary" size="sm" className="mt-2" loading={loading} onClick={onForce}>
        Schedule anyway
      </Button>
    </div>
  );
}

function ClassPicker({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const classes = useApi<ClassSummary[]>(["classes", "all"], "/classes");
  const bySchool = (classes.data ?? [])
    .filter((c) => c.term?.status !== "CLOSED")
    .reduce<Record<string, ClassSummary[]>>((acc, c) => {
      (acc[c.school?.name ?? "No school"] ??= []).push(c);
      return acc;
    }, {});
  return (
    <Select required disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a class…</option>
      {Object.entries(bySchool).map(([school, cs]) => (
        <optgroup key={school} label={school}>
          {cs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {termLabel(c.term)}
              {c.instructor ? ` · ${c.instructor.name}` : ""}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

function OneOffModal({ onClose }: { onClose: () => void }) {
  const staff = useApi<{ id: string; name: string }[]>(["instructors"], "/instructors");
  const [f, setF] = useState({ classId: "", date: ymdLocal(new Date()), startTime: "", endTime: "", instructorId: "" });
  const [clash, setClash] = useState<string | null>(null);
  const save = useMut((force: boolean) => api("/timetable/sessions", { body: { ...f, instructorId: f.instructorId || undefined, force } }), keys, onClose);
  const submit = (e: FormEvent, force = false) => {
    e.preventDefault();
    save.mutate(force, { onError: (err) => err instanceof ApiError && err.code === "CLASH" && setClash(err.message) });
  };
  return (
    <Modal open onClose={onClose} title="One-off session">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">For an extra, make-up or holiday session that isn't part of a weekly slot.</p>
        {!clash && <ErrorBox error={save.error} />}
        <Field label="Class">
          <ClassPicker value={f.classId} onChange={(classId) => setF({ ...f, classId })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Date">
            <Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Start">
            <Input type="time" required value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
          </Field>
          <Field label="End">
            <Input type="time" required value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
          </Field>
        </div>
        <Field label="Instructor" hint="Leave as the class's instructor unless someone is covering.">
          <Select value={f.instructorId} onChange={(e) => setF({ ...f, instructorId: e.target.value })}>
            <option value="">Class's instructor</option>
            {(staff.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        {clash && <ClashWarning message={clash} onForce={() => save.mutate(true)} loading={save.isPending} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Add session
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ====================== Weekly slots ======================

function SlotsView({ params, set }: { params: URLSearchParams; set: (k: string, v: string) => void }) {
  const qs = new URLSearchParams({ current: "true" });
  if (params.get("school")) qs.set("schoolId", params.get("school")!);
  if (params.get("instructor")) qs.set("instructorId", params.get("instructor")!);
  const { data, isLoading, error } = useApi<Slot[]>(["slots", qs.toString()], `/timetable/slots?${qs}`);
  const [editing, setEditing] = useState<Slot | "new" | null>(null);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Filters params={params} set={set} />
        <Button className="ml-auto" onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" /> Add weekly slot
        </Button>
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No weekly slots">Add a slot such as “Mondays 10:00–11:30” for a class. The app creates each session for the rest of the term.</Empty>
      ) : (
        <div className="space-y-4">
          {DAYS.map((day, i) => {
            const items = data!.filter((s) => s.dayOfWeek === i);
            if (!items.length) return null;
            return (
              <section key={day}>
                <h3 className="mb-2 text-sm font-semibold text-slate-700">{day}</h3>
                <Card className="divide-y divide-slate-100">
                  {items.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">
                          {s.startTime}–{s.endTime} ·{" "}
                          <Link to={`/classes/${s.class.id}?tab=timetable`} className="text-brand-700 hover:underline">
                            {s.class.name}
                          </Link>
                        </div>
                        <div className="text-slate-500">
                          {s.class.school?.name ?? "No school"}
                          {s.location && ` · ${s.location}`} · {(s.instructor ?? s.class.instructor)?.name ?? "No instructor"} · {fmtDay(s.startDate, { day: "numeric", month: "short" })} –{" "}
                          {fmtDay(s.endDate, { day: "numeric", month: "short", year: "numeric" })}
                        </div>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => setEditing(s)}>
                        Edit
                      </Button>
                    </div>
                  ))}
                </Card>
              </section>
            );
          })}
        </div>
      )}
      {editing && <SlotFormModal slot={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

export function SlotFormModal({ slot, classId, onClose }: { slot?: Slot; classId?: string; onClose: () => void }) {
  const staff = useApi<{ id: string; name: string }[]>(["instructors"], "/instructors");
  const [f, setF] = useState({
    classId: slot?.classId ?? classId ?? "",
    instructorId: slot?.instructorId ?? "",
    dayOfWeek: String(slot?.dayOfWeek ?? 1),
    startTime: slot?.startTime ?? "",
    endTime: slot?.endTime ?? "",
    startDate: toDateInput(slot?.startDate),
    endDate: toDateInput(slot?.endDate),
    location: slot?.location ?? "",
  });
  const [clash, setClash] = useState<string | null>(null);
  const [result, setResult] = useState<number | null>(null);
  const save = useMut(
    (force: boolean) => {
      const body = {
        ...f,
        dayOfWeek: Number(f.dayOfWeek),
        instructorId: f.instructorId || (slot ? null : undefined),
        startDate: f.startDate || undefined,
        endDate: f.endDate || undefined,
        force,
      };
      return slot ? api<{ sessionsCreated: number }>(`/timetable/slots/${slot.id}`, { method: "PATCH", body }) : api<{ sessionsCreated: number }>("/timetable/slots", { body });
    },
    keys,
    (r) => setResult(r.sessionsCreated),
  );
  const remove = useMut(() => api(`/timetable/slots/${slot!.id}`, { method: "DELETE" }), keys, onClose);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setClash(null);
    save.mutate(false, { onError: (err) => err instanceof ApiError && err.code === "CLASH" && setClash(err.message) });
  };

  if (result !== null) {
    return (
      <Modal open onClose={onClose} title="Timetable updated">
        <p className="text-sm text-slate-700">
          {result} session{result === 1 ? "" : "s"} {slot ? "re-created" : "created"} up to the end date. Sessions that already happened, were edited, or have
          attendance or a report were left as they are.
        </p>
        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={slot ? "Edit weekly slot" : "Add weekly slot"}>
      <form onSubmit={submit} className="space-y-4">
        {!clash && <ErrorBox error={save.error ?? remove.error} />}
        <Field label="Class">
          <ClassPicker value={f.classId} onChange={(id) => setF({ ...f, classId: id })} disabled={!!slot || !!classId} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Day">
            <Select value={f.dayOfWeek} onChange={(e) => setF({ ...f, dayOfWeek: e.target.value })}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start">
            <Input type="time" required value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
          </Field>
          <Field label="End">
            <Input type="time" required value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
          </Field>
        </div>
        <Field label="Instructor" hint="Leave as the class's instructor unless a different person takes this slot.">
          <Select value={f.instructorId} onChange={(e) => setF({ ...f, instructorId: e.target.value })}>
            <option value="">Class's instructor</option>
            {(staff.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Room / location">
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Science lab 2" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeat from" hint="Default: start of the class's term">
            <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
          </Field>
          <Field label="Repeat until" hint="Default: end of the term">
            <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
          </Field>
        </div>
        {clash && (
          <ClashWarning
            message={clash}
            loading={save.isPending}
            onForce={() => save.mutate(true)}
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <div>{slot && <ConfirmDelete label="Delete slot" onConfirm={() => remove.mutate()} loading={remove.isPending} />}</div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
          </div>
        </div>
        {slot && <p className="text-xs text-slate-500">Deleting a slot removes its future sessions; past and reported sessions are kept.</p>}
      </form>
    </Modal>
  );
}
