import { CalendarPlus, Check, FileText, Plus, Printer } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, fmtDate, fmtDay, fullName, pct, reportStatusLabel, reportStatusTone, timeRange, toDateInput, ymdLocal, type Assessment, type AttendanceStatus, type ClassDetail, type Progress, type Session, type Settings } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { okToLeave, useUnsaved } from "../lib/unsaved";
import { Badge, Button, Card, ConfirmDelete, cx, Empty, ErrorBox, Field, Input, Loading, Modal, ProgressBar, Select, Textarea } from "./ui";

export const STATUSES: { id: AttendanceStatus; label: string; cls: string }[] = [
  { id: "PRESENT", label: "Present", cls: "bg-emerald-500 text-white border-emerald-500" },
  { id: "LATE", label: "Late", cls: "bg-amber-400 text-white border-amber-400" },
  { id: "ABSENT", label: "Absent", cls: "bg-red-500 text-white border-red-500" },
  { id: "EXCUSED", label: "Excused", cls: "bg-slate-500 text-white border-slate-500" },
];

/** Students who should appear on registers: not withdrawn, or already have data recorded. */
const registerStudents = (cls: ClassDetail, hasData: (studentId: string) => boolean) =>
  cls.enrollments.filter((e) => e.status !== "WITHDRAWN" || hasData(e.studentId));

// ====================== Sessions & attendance ======================

export function SessionsTab({ cls }: { cls: ClassDetail }) {
  const { data: sessions, isLoading, error } = useApi<Session[]>(["sessions", cls.id], `/classes/${cls.id}/sessions`);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Session | null>(null);
  const [showUpcoming, setShowUpcoming] = useState(false);
  const today = ymdLocal(new Date());
  const past = (sessions ?? []).filter((s) => s.date.slice(0, 10) <= today);
  const upcoming = (sessions ?? []).filter((s) => s.date.slice(0, 10) > today).reverse();

  useEffect(() => {
    if (!openId && past.length) setOpenId(past[0].id);
  }, [past, openId]);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const covered = new Set((sessions ?? []).map((s) => s.lessonId).filter(Boolean) as string[]);
  const open = sessions?.find((s) => s.id === openId);
  const listed = showUpcoming ? [...upcoming.slice(0, 8).reverse(), ...past] : past;

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div>
        <Button className="mb-3 w-full" disabled={!!cls.lockReason} onClick={() => setAdding(true)}>
          <CalendarPlus className="h-4 w-4" /> Record a session
        </Button>
        {sessions!.length === 0 ? (
          <Empty title="No sessions yet">Record each class meeting to take attendance and track which lessons were taught.</Empty>
        ) : (
          <>
            {upcoming.length > 0 && (
              <button onClick={() => setShowUpcoming((v) => !v)} className="mb-2 text-xs text-brand-700 hover:underline">
                {showUpcoming ? "Hide upcoming sessions" : `Show upcoming sessions (${upcoming.length})`}
              </button>
            )}
            <Card className="divide-y divide-slate-100">
              {listed.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">No sessions have happened yet.</p>}
              {listed.map((s) => {
                const future = s.date.slice(0, 10) > today;
                return (
                  <button
                    key={s.id}
                    onClick={() => s.id !== openId && okToLeave() && setOpenId(s.id)}
                    className={cx("block w-full px-4 py-3 text-left hover:bg-slate-50", s.id === openId && "bg-brand-50", s.status === "CANCELLED" && "opacity-60")}
                  >
                    <div className="flex justify-between gap-2 text-sm">
                      <span className={cx("font-medium text-slate-900", s.status === "CANCELLED" && "line-through")}>
                        {fmtDay(s.date)} {timeRange(s) && <span className="font-normal text-slate-500">{timeRange(s)}</span>}
                      </span>
                      {s.status === "CANCELLED" ? (
                        <span className="text-xs text-slate-500">Cancelled</span>
                      ) : future ? (
                        <span className="text-xs text-slate-400">Upcoming</span>
                      ) : s.report ? (
                        <Badge tone={reportStatusTone[s.report.status]}>{s.report.status === "APPROVED" ? "Approved" : "Reported"}</Badge>
                      ) : (
                        <Badge tone="amber">No report</Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {s.lesson?.title ?? "No lesson linked"} · {s.attendance.length} marked
                    </div>
                  </button>
                );
              })}
            </Card>
          </>
        )}
      </div>
      <div>
        {open ? (
          <AttendanceEditor key={open.id} cls={cls} session={open} onEdit={() => setEditing(open)} onDeleted={() => setOpenId(null)} />
        ) : (
          sessions!.length > 0 && <Empty title="Choose a session to take attendance" />
        )}
      </div>
      {(adding || editing) && (
        <SessionFormModal
          cls={cls}
          session={editing ?? undefined}
          covered={covered}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onCreated={(id) => setOpenId(id)}
        />
      )}
    </div>
  );
}

function AttendanceEditor({ cls, session, onEdit, onDeleted }: { cls: ClassDetail; session: Session; onEdit: () => void; onDeleted: () => void }) {
  const initial = Object.fromEntries(session.attendance.map((a) => [a.studentId, a.status])) as Record<string, AttendanceStatus | undefined>;
  const [marks, setMarks] = useState(initial);
  const [saved, setSaved] = useState(false);
  const students = registerStudents(cls, (id) => !!initial[id]);
  const keys = [["sessions", cls.id], ["progress", cls.id], ["results", cls.id], ["dashboard"], ["student"]];
  const save = useMut(
    () => api(`/sessions/${session.id}/attendance`, { method: "PUT", body: { records: students.map((e) => ({ studentId: e.studentId, status: marks[e.studentId] ?? null })) } }),
    keys,
    () => setSaved(true),
  );
  const remove = useMut(() => api(`/sessions/${session.id}`, { method: "DELETE" }), keys, onDeleted);
  const dirty = students.some((e) => marks[e.studentId] !== initial[e.studentId]);
  const locked = !!cls.lockReason;
  useUnsaved(dirty && !locked);

  const mark = (studentId: string, status: AttendanceStatus) => {
    setSaved(false);
    setMarks((m) => ({ ...m, [studentId]: m[studentId] === status ? undefined : status }));
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="font-semibold text-slate-900">
            {fmtDay(session.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {timeRange(session) && <span className="font-normal text-slate-500"> · {timeRange(session)}</span>}
          </h3>
          {session.instructor && <p className="text-sm text-slate-500">{session.instructor.name}</p>}
          {session.status === "CANCELLED" && <p className="text-sm text-red-700">Cancelled{session.cancelReason && `: ${session.cancelReason}`}</p>}
          <p className="text-sm text-slate-500">
            {session.lesson ? `${session.lesson.module.name} → ${session.lesson.title}` : "No lesson linked"}
          </p>
          {session.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{session.notes}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {session.status !== "CANCELLED" && session.date.slice(0, 10) <= ymdLocal(new Date()) && (
            <Link to={`/reports/session/${session.id}`}>
              <Button size="sm" variant={session.report ? "secondary" : "primary"}>
                <FileText className="h-3.5 w-3.5" /> {session.report ? `Report: ${reportStatusLabel[session.report.status]}` : "Write report"}
              </Button>
            </Link>
          )}
          {!locked && (
            <>
              <Button variant="secondary" size="sm" onClick={onEdit}>
                Edit details
              </Button>
              <ConfirmDelete onConfirm={() => remove.mutate()} loading={remove.isPending} />
            </>
          )}
        </div>
      </div>
      <div className="p-5">
        <ErrorBox error={save.error ?? remove.error} />
        {students.length === 0 ? (
          <Empty title="No students enrolled" />
        ) : (
          <>
            <div className={cx("mb-3 flex justify-end", locked && "hidden")}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSaved(false);
                  setMarks((m) => Object.fromEntries(students.map((e) => [e.studentId, m[e.studentId] ?? "PRESENT"])));
                }}
              >
                Mark everyone else present
              </Button>
            </div>
            <ul className="divide-y divide-slate-100">
              {students.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm font-medium text-slate-800">
                    {fullName(e.student)} {e.status === "WITHDRAWN" && <Badge>withdrawn</Badge>}
                  </span>
                  <div className="flex gap-1" role="radiogroup" aria-label={`Attendance for ${fullName(e.student)}`}>
                    {STATUSES.map((s) => (
                      <button
                        key={s.id}
                        role="radio"
                        disabled={locked}
                        aria-checked={marks[e.studentId] === s.id}
                        onClick={() => mark(e.studentId, s.id)}
                        className={cx(
                          "rounded-md border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed",
                          marks[e.studentId] === s.id ? s.cls : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex items-center justify-end gap-3">
              {saved && !dirty && (
                <span className="flex items-center gap-1 text-sm text-emerald-600">
                  <Check className="h-4 w-4" /> Saved
                </span>
              )}
              <Button disabled={!dirty || locked} loading={save.isPending} onClick={() => save.mutate()}>
                Save attendance
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function SessionFormModal({
  cls,
  session,
  covered,
  onClose,
  onCreated,
}: {
  cls: ClassDetail;
  session?: Session;
  covered: Set<string>;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const allLessons = cls.level.modules.flatMap((m) => m.lessons);
  const nextLesson = allLessons.find((l) => !covered.has(l.id));
  const [date, setDate] = useState(toDateInput(session?.date) || new Date().toISOString().slice(0, 10));
  const [lessonId, setLessonId] = useState(session ? session.lessonId ?? "" : nextLesson?.id ?? "");
  const [notes, setNotes] = useState(session?.notes ?? "");

  const save = useMut(
    () => {
      const body = { date, lessonId: lessonId || null, notes };
      return session
        ? api<Session>(`/sessions/${session.id}`, { method: "PATCH", body })
        : api<Session>(`/classes/${cls.id}/sessions`, { body });
    },
    [["sessions", cls.id], ["progress", cls.id], ["dashboard"]],
    (s) => {
      if (!session) onCreated(s.id);
      onClose();
    },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal open onClose={onClose} title={session ? "Edit session" : "Record a session"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <Field label="Date">
          <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Lesson taught" hint="✓ marks lessons this class has already covered.">
          <Select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
            <option value="">— None / other activity —</option>
            {cls.level.modules.map((m) => (
              <optgroup key={m.id} label={m.name}>
                {m.lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {covered.has(l.id) ? "✓ " : ""}
                    {l.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What went well, what to revisit…" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ====================== Assessments & grades ======================

export function AssessmentsTab({ cls }: { cls: ClassDetail }) {
  const { data, isLoading, error } = useApi<Assessment[]>(["assessments", cls.id], `/classes/${cls.id}/assessments`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Assessment | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const open = data!.find((a) => a.id === openId) ?? data![0];

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div>
        <Button className="mb-3 w-full" disabled={!!cls.lockReason} onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" /> New assessment
        </Button>
        {data!.length === 0 ? (
          <Empty title="No assessments yet">Add a quiz, project or presentation to start recording grades.</Empty>
        ) : (
          <Card className="divide-y divide-slate-100">
            {data!.map((a) => (
              <button
                key={a.id}
                onClick={() => a.id !== open?.id && okToLeave() && setOpenId(a.id)}
                className={cx("block w-full px-4 py-3 text-left hover:bg-slate-50", a.id === open?.id && "bg-brand-50")}
              >
                <div className="text-sm font-medium text-slate-900">{a.title}</div>
                <div className="text-xs text-slate-500">
                  {a.category?.name ?? <span className="text-amber-700">No category</span>} · out of {a.maxScore} · {a.grades.length} graded
                </div>
              </button>
            ))}
          </Card>
        )}
      </div>
      <div>{open && <GradeEditor key={open.id} cls={cls} assessment={open} onEdit={() => setEditing(open)} />}</div>
      {(adding || editing) && (
        <AssessmentFormModal
          cls={cls}
          assessment={editing ?? undefined}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onCreated={setOpenId}
        />
      )}
    </div>
  );
}

/** Accepts 7,5 as well as 7.5. */
const toNumber = (v: string) => Number(v.trim().replace(",", "."));

function GradeEditor({ cls, assessment, onEdit }: { cls: ClassDetail; assessment: Assessment; onEdit: () => void }) {
  const initial = Object.fromEntries(assessment.grades.map((g) => [g.studentId, { score: String(g.score), comment: g.comment }]));
  const [rows, setRows] = useState<Record<string, { score: string; comment: string }>>(initial);
  const [saved, setSaved] = useState(false);
  const students = registerStudents(cls, (id) => !!initial[id]);
  const keys = [["assessments", cls.id], ["progress", cls.id], ["results", cls.id], ["student"]];
  const save = useMut(
    () =>
      api(`/assessments/${assessment.id}/grades`, {
        method: "PUT",
        body: {
          grades: students.map((e) => {
            const r = rows[e.studentId];
            return { studentId: e.studentId, score: r && r.score.trim() !== "" ? toNumber(r.score) : null, comment: r?.comment ?? "" };
          }),
        },
      }),
    keys,
    () => setSaved(true),
  );
  const remove = useMut(() => api(`/assessments/${assessment.id}`, { method: "DELETE" }), keys);
  const set = (studentId: string, k: "score" | "comment", v: string) => {
    setSaved(false);
    setRows((r) => ({ ...r, [studentId]: { score: r[studentId]?.score ?? "", comment: r[studentId]?.comment ?? "", [k]: v } }));
  };
  const locked = !!cls.lockReason;
  const outOfRange = (v: string | undefined) => !!v?.trim() && !(toNumber(v) >= 0 && toNumber(v) <= assessment.maxScore);
  const invalid = students.some((e) => outOfRange(rows[e.studentId]?.score));
  const commentOnly = students.find((e) => rows[e.studentId]?.comment.trim() && !rows[e.studentId].score.trim());
  const dirty = students.some((e) => {
    const now = rows[e.studentId];
    const was = initial[e.studentId];
    return (now?.score.trim() ? String(toNumber(now.score)) : "") !== (was?.score ?? "") || (now?.comment ?? "") !== (was?.comment ?? "");
  });
  useUnsaved(dirty && !locked);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="font-semibold text-slate-900">{assessment.title}</h3>
          <p className="text-sm text-slate-500">
            {assessment.category?.name ?? "No category"}
            {assessment.module && ` · ${assessment.module.name}`} · out of {assessment.maxScore}
            {assessment.date && ` · ${fmtDate(assessment.date)}`}
          </p>
        </div>
        {!locked && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onEdit}>
              Edit details
            </Button>
            <ConfirmDelete onConfirm={() => remove.mutate()} loading={remove.isPending} />
          </div>
        )}
      </div>
      <div className="p-5">
        <ErrorBox error={save.error ?? remove.error} />
        {students.length === 0 ? (
          <Empty title="No students enrolled" />
        ) : (
          <>
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="pb-2 font-medium">Student</th>
                  <th className="w-28 pb-2 font-medium">Score</th>
                  <th className="pb-2 font-medium">Comment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((e) => {
                  const r = rows[e.studentId];
                  const bad = outOfRange(r?.score);
                  return (
                    <tr key={e.id}>
                      <td className="py-2 pr-3 font-medium text-slate-800">{fullName(e.student)}</td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-1">
                          <Input
                            disabled={locked}
                            inputMode="decimal"
                            className={cx("w-20 py-1", bad && "ring-red-400 focus:ring-red-500")}
                            value={r?.score ?? ""}
                            onChange={(ev) => set(e.studentId, "score", ev.target.value)}
                            aria-label={`Score for ${fullName(e.student)}`}
                          />
                          <span className="text-xs text-slate-400">/{assessment.maxScore}</span>
                        </div>
                      </td>
                      <td className="py-2">
                        <Input
                          disabled={locked}
                          className="py-1"
                          value={r?.comment ?? ""}
                          onChange={(ev) => set(e.studentId, "comment", ev.target.value)}
                          aria-label={`Comment for ${fullName(e.student)}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-4 flex items-center justify-end gap-3">
              {invalid ? (
                <span className="text-sm text-red-600">Scores must be numbers from 0 to {assessment.maxScore}.</span>
              ) : commentOnly ? (
                <span className="text-sm text-red-600">Add a score for {fullName(commentOnly.student)}: a comment can't be saved without one.</span>
              ) : (
                dirty && <span className="text-sm text-amber-700">Not saved yet</span>
              )}
              {saved && !dirty && (
                <span className="flex items-center gap-1 text-sm text-emerald-600">
                  <Check className="h-4 w-4" /> Saved
                </span>
              )}
              <Button disabled={!dirty || invalid || !!commentOnly || locked} loading={save.isPending} onClick={() => save.mutate()}>
                Save grades
              </Button>
            </div>
            <p className="mt-2 text-right text-xs text-slate-400">Leave a score empty to clear it.</p>
          </>
        )}
      </div>
    </Card>
  );
}

function AssessmentFormModal({
  cls,
  assessment,
  onClose,
  onCreated,
}: {
  cls: ClassDetail;
  assessment?: Assessment;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const settings = useApi<Settings>(["settings"], "/settings");
  const [f, setF] = useState({
    title: assessment?.title ?? "",
    categoryId: assessment?.categoryId ?? "",
    moduleId: assessment?.moduleId ?? "",
    maxScore: String(assessment?.maxScore ?? 100),
    date: toDateInput(assessment?.date) || new Date().toISOString().slice(0, 10),
  });
  const save = useMut(
    () => {
      const body = { ...f, moduleId: f.moduleId || null, categoryId: f.categoryId || null, maxScore: Number(f.maxScore) };
      return assessment
        ? api<Assessment>(`/assessments/${assessment.id}`, { method: "PATCH", body })
        : api<Assessment>(`/classes/${cls.id}/assessments`, { body });
    },
    [["assessments", cls.id], ["progress", cls.id], ["results", cls.id]],
    (a) => {
      if (!assessment) onCreated(a.id);
      onClose();
    },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal open onClose={onClose} title={assessment ? "Edit assessment" : "New assessment"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <Field label="Title">
          <Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Circuits quiz, Robot build project" />
        </Field>
        <Field label="Category" hint="Decides how much this assessment counts towards the final result.">
          <Select required value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            <option value="">Choose a category…</option>
            {(settings.data?.categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.weight}%)
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Module (optional)">
          <Select value={f.moduleId} onChange={(e) => setF({ ...f, moduleId: e.target.value })}>
            <option value="">General (not tied to a module)</option>
            {cls.level.modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Maximum score">
            <Input type="number" min={1} step="any" required value={f.maxScore} onChange={(e) => setF({ ...f, maxScore: e.target.value })} />
          </Field>
          <Field label="Date">
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ====================== Progress report ======================

export function ProgressTab({ cls }: { cls: ClassDetail }) {
  const { data, isLoading, error } = useApi<Progress>(["progress", cls.id], `/classes/${cls.id}/progress`);
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;

  const rateTone = (r: number | null) => (r === null ? "slate" : r >= 0.8 ? "green" : r >= 0.6 ? "amber" : "red");

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {data.sessions} sessions · {data.assessments} assessments · generated {fmtDate(new Date().toISOString())}
        </p>
        <Button variant="secondary" size="sm" onClick={() => window.print()} className="print:hidden">
          <Printer className="h-4 w-4" /> Print
        </Button>
      </div>

      <Card className="p-5">
        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="font-semibold text-slate-900">Curriculum coverage</h3>
          <span className="text-sm text-slate-600">
            {data.coverage.covered} of {data.coverage.total} lessons taught
          </span>
        </div>
        <ProgressBar value={data.coverage.total ? data.coverage.covered / data.coverage.total : 0} />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {data.coverage.modules.map((m) => (
            <div key={m.id}>
              <div className="mb-1 flex justify-between text-sm">
                <span className="text-slate-700">{m.name}</span>
                <span className="text-slate-500">
                  {m.coveredLessons}/{m.totalLessons}
                </span>
              </div>
              <ProgressBar value={m.totalLessons ? m.coveredLessons / m.totalLessons : 0} />
            </div>
          ))}
        </div>
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Student</th>
              <th className="px-4 py-2 font-medium">Attendance</th>
              <th className="px-4 py-2 font-medium">Present / Late / Absent / Excused</th>
              <th className="px-4 py-2 font-medium">Average grade</th>
              <th className="px-4 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.students.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No students enrolled.
                </td>
              </tr>
            )}
            {data.students.map((s) => (
              <tr key={s.enrollmentId}>
                <td className="px-4 py-2.5">
                  <Link to={`/students/${s.student.id}`} className="font-medium text-brand-700 hover:underline">
                    {fullName(s.student)}
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <Badge tone={rateTone(s.attendance.rate)}>{pct(s.attendance.rate)}</Badge>
                </td>
                <td className="px-4 py-2.5 text-slate-600">
                  {s.attendance.PRESENT} / {s.attendance.LATE} / {s.attendance.ABSENT} / {s.attendance.EXCUSED}
                </td>
                <td className="px-4 py-2.5">
                  <span className="font-medium">{pct(s.averageGrade)}</span>
                  {s.assessmentsGraded > 0 && <span className="text-xs text-slate-400"> · {s.assessmentsGraded} graded</span>}
                </td>
                <td className="px-4 py-2.5 text-slate-600">{s.status.toLowerCase()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Attendance counts Present and Late as attended. Average grade is the mean of each assessment's percentage score.
        </p>
      </Card>
    </div>
  );
}
