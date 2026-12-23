import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, classTypeLabel, classTypeTone, DAYS_SHORT, fmtDate, resultsStatusLabel, resultsStatusTone, termLabel, toDateInput, type ClassSummary, type ClassType, type School, type Term } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { SchoolLogo } from "../components/SchoolLogo";
import { SchoolFormModal } from "./SchoolsPage";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select } from "../components/ui";

const isRunning = (c: { startDate: string; endDate: string | null }) => {
  const now = Date.now();
  return new Date(c.startDate).getTime() <= now && (!c.endDate || new Date(c.endDate).getTime() >= now - 86400000);
};

export default function ClassesPage() {
  const { isAdmin } = useAuth();
  const terms = useApi<Term[]>(["terms"], "/terms");
  const [params, setParams] = useSearchParams();
  // Every term by default, so a class made for next term doesn't seem to vanish.
  const termId = params.get("term") ?? "all";
  const schoolId = params.get("school") ?? "";
  const type = params.get("type") ?? "";
  const schools = useApi<School[]>(["schools"], "/schools");
  const qs = new URLSearchParams();
  if (termId !== "all") qs.set("termId", termId);
  if (schoolId) qs.set("schoolId", schoolId);
  if (type) qs.set("type", type);
  const { data, isLoading, error } = useApi<ClassSummary[]>(["classes", qs.toString()], `/classes?${qs}`);
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title={isAdmin ? "Classes" : "My classes"}
        subtitle="A class is a group of students taking one level, led by an instructor. Saturday classes, summer programs and holiday camps are classes too."
        actions={
          <>
            <Select value={type} onChange={(e) => setParam("type", e.target.value)} className="w-44" aria-label="Type">
              <option value="">All types</option>
              {(Object.keys(classTypeLabel) as ClassType[]).map((t) => (
                <option key={t} value={t}>
                  {classTypeLabel[t]}
                </option>
              ))}
            </Select>
            <Select value={schoolId} onChange={(e) => setParam("school", e.target.value)} className="w-48" aria-label="School">
              <option value="">All schools</option>
              {(schools.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select value={termId} onChange={(e) => setParam("term", e.target.value)} className="w-auto min-w-[14rem]" aria-label="Term">
              <option value="all">All terms</option>
              {(terms.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {termLabel(t)}
                  {t.isCurrent ? " (current)" : ""}
                </option>
              ))}
            </Select>
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> {isAdmin ? "New class" : "Add a class I teach"}
            </Button>
          </>
        }
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 && qs.toString() ? (
        <Empty title="No classes match these filters">Choose another term, school or type above.</Empty>
      ) : data!.length === 0 ? (
        <Empty title="No classes yet">{isAdmin ? "Create a class, then enrol students into it." : "Add each class you teach: pick the school, the curriculum level and the term."}</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data!.map((c) => (
            <Link key={c.id} to={`/classes/${c.id}`}>
              <Card className="h-full p-5 transition-shadow hover:shadow-md">
                <div className="flex items-center gap-3">
                  <SchoolLogo id={c.school?.id} className="h-11 w-11" />
                  <h2 className="min-w-0 flex-1 font-semibold text-slate-900">{c.name}</h2>
                  {isRunning(c) ? <Badge tone="green">Running</Badge> : new Date(c.startDate) > new Date() ? <Badge tone="amber">Upcoming</Badge> : <Badge>Ended</Badge>}
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  <span className="font-medium text-slate-700">{c.school?.name ?? "No school"}</span> · {termLabel(c.term)} · {c.level.program.name} · {c.level.name}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.type !== "REGULAR" && <Badge tone={classTypeTone[c.type]}>{classTypeLabel[c.type]}</Badge>}
                  <Badge tone={resultsStatusTone[c.resultsStatus]}>Results: {resultsStatusLabel[c.resultsStatus]}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-slate-500">Instructor</dt>
                  <dd className="text-slate-800">{c.instructor?.name ?? "Unassigned"}</dd>
                  {c.assistants.length > 0 && (
                    <>
                      <dt className="text-slate-500">Assistants</dt>
                      <dd className="text-slate-800">{c.assistants.map((a) => a.name).join(", ")}</dd>
                    </>
                  )}
                  <dt className="text-slate-500">Dates</dt>
                  <dd className="text-slate-800">
                    {fmtDate(c.startDate)} – {c.endDate ? fmtDate(c.endDate) : "ongoing"}
                  </dd>
                  {(c.slots?.length || c.schedule) && (
                    <>
                      <dt className="text-slate-500">Timetable</dt>
                      <dd className="text-slate-800">
                        {c.slots?.length ? c.slots.map((s) => `${DAYS_SHORT[s.dayOfWeek]} ${s.startTime}–${s.endTime}`).join(", ") : c.schedule}
                      </dd>
                    </>
                  )}
                  <dt className="text-slate-500">Students</dt>
                  <dd className="text-slate-800">
                    {c._count.enrollments} · {c._count.sessions} sessions held
                  </dd>
                </dl>
              </Card>
            </Link>
          ))}
        </div>
      )}
      {creating && <ClassFormModal onClose={() => setCreating(false)} />}
    </>
  );
}

type LevelOption = { id: string; name: string; program: { id: string; name: string } };

export function ClassFormModal({ onClose, cls }: { onClose: () => void; cls?: ClassSummary | (Omit<ClassSummary, "_count"> & { _count?: unknown }) }) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const schools = useApi<School[]>(["schools"], "/schools");
  const [addingSchool, setAddingSchool] = useState(false);
  const levels = useApi<LevelOption[]>(["levels"], "/levels");
  const instructors = useApi<{ id: string; name: string; role: string }[]>(["instructors"], "/instructors");
  const terms = useApi<Term[]>(["terms"], "/terms");
  const [f, setF] = useState({
    name: cls?.name ?? "",
    schoolId: cls?.schoolId ?? "",
    termId: cls?.termId ?? "",
    levelId: cls?.levelId ?? "",
    instructorId: cls?.instructorId ?? "",
    type: (cls?.type ?? "REGULAR") as ClassType,
    startDate: toDateInput(cls?.startDate) || new Date().toISOString().slice(0, 10),
    endDate: toDateInput(cls?.endDate),
    schedule: cls?.schedule ?? "",
    location: cls?.location ?? "",
  });
  const [assistantIds, setAssistantIds] = useState<string[]>(cls?.assistants?.map((a) => a.id) ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMut(
    () => {
      const termId = f.termId || (!cls ? terms.data?.find((t) => t.isCurrent)?.id ?? "" : "");
      const { instructorId, ...rest } = f;
      const body = {
        ...rest,
        termId,
        // Only admins choose the instructors; the lead is never also an assistant.
        ...(isAdmin ? { instructorId: instructorId || null, assistantIds: assistantIds.filter((a) => a !== instructorId) } : {}),
      };
      return cls ? api<{ id: string }>(`/classes/${cls.id}`, { method: "PATCH", body }) : api<{ id: string }>("/classes", { body });
    },
    [["classes"], ["class"], ["dashboard"], ["terms"], ["term-results"], ["schools"], ["school"]],
    (c) => {
      onClose();
      if (!cls) navigate(`/classes/${c.id}`);
    },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  const byProgram = (levels.data ?? []).reduce<Record<string, LevelOption[]>>((acc, l) => {
    (acc[l.program.name] ??= []).push(l);
    return acc;
  }, {});

  return (
    <Modal open onClose={onClose} title={cls ? "Edit class" : "New class"} wide>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error ?? levels.error} />
        <Field label="Class name">
          <Input required value={f.name} onChange={set("name")} placeholder="e.g. Foundation — Saturday Morning, Jan 2027" />
        </Field>
        <Field label="Type of class" hint="Summer programs and holiday camps show on the dashboard while they run, even outside the current term.">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(classTypeLabel) as ClassType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setF((s) => ({ ...s, type: t }))}
                aria-pressed={f.type === t}
                className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset transition ${
                  f.type === t ? "bg-brand-50 text-brand-700 ring-brand-300" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                }`}
              >
                {classTypeLabel[t]}
              </button>
            ))}
          </div>
        </Field>
        <Field label="School" hint={isAdmin ? undefined : "Can't find the school? Ask an admin to add it."}>
          <div className="flex gap-2">
            <Select required value={f.schoolId} onChange={set("schoolId")}>
              <option value="">Choose a school…</option>
              {(schools.data ?? [])
                .filter((s) => s.active || s.id === cls?.schoolId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.area ? ` (${s.area})` : ""}
                  </option>
                ))}
            </Select>
            {isAdmin && (
              <Button type="button" variant="secondary" onClick={() => setAddingSchool(true)}>
                New
              </Button>
            )}
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Term" className="sm:col-span-2">
            <Select required value={f.termId || (!cls ? terms.data?.find((t) => t.isCurrent)?.id ?? "" : "")} onChange={set("termId")}>
              <option value="">Choose a term…</option>
              {(terms.data ?? [])
                .filter((t) => t.status === "OPEN" || t.id === cls?.termId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {termLabel(t)}
                    {t.isCurrent ? " (current)" : ""}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Curriculum level">
            <Select required value={f.levelId} onChange={set("levelId")}>
              <option value="">Choose a level…</option>
              {Object.entries(byProgram).map(([program, ls]) => (
                <optgroup key={program} label={program}>
                  {ls.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Lead instructor">
            <Select value={f.instructorId} onChange={set("instructorId")} disabled={!isAdmin}>
              <option value="">{isAdmin ? "Unassigned" : "Me"}</option>
              {(instructors.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.role === "ADMIN" ? " (admin)" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start date">
            <Input type="date" required value={f.startDate} onChange={set("startDate")} />
          </Field>
          <Field label="End date" hint="Leave empty if ongoing.">
            <Input type="date" value={f.endDate} onChange={set("endDate")} />
          </Field>
          <Field label="Schedule note" hint="The weekly times are set in the timetable.">
            <Input value={f.schedule} onChange={set("schedule")} placeholder="e.g. Saturdays 10:00–12:00" />
          </Field>
          <Field label="Location">
            <Input value={f.location} onChange={set("location")} placeholder="e.g. Robotics Lab" />
          </Field>
        </div>
        {isAdmin && (
          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700">
              Assistant instructors <span className="font-normal text-slate-400">({assistantIds.filter((a) => a !== f.instructorId).length} selected)</span>
            </span>
            <div className="scrollbar-thin max-h-48 overflow-y-auto rounded-lg ring-1 ring-inset ring-slate-200">
              {(instructors.data ?? []).filter((u) => u.id !== f.instructorId).length === 0 ? (
                <p className="p-3 text-sm text-slate-400">No other staff to add yet.</p>
              ) : (
                (instructors.data ?? [])
                  .filter((u) => u.id !== f.instructorId)
                  .map((u) => (
                    <label key={u.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-sm last:border-0 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={assistantIds.includes(u.id)}
                        onChange={() => setAssistantIds((ids) => (ids.includes(u.id) ? ids.filter((x) => x !== u.id) : [...ids, u.id]))}
                      />
                      <span className="text-slate-800">{u.name}</span>
                      {u.role === "ADMIN" && <span className="text-xs text-slate-400">admin</span>}
                    </label>
                  ))
              )}
            </div>
            <span className="mt-1.5 block text-xs leading-relaxed text-slate-500">
              Assistants can open this class, take attendance, enter grades and write session reports. Only the lead instructor or an admin can change the class
              details or submit results.
            </span>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </div>
      </form>
      {addingSchool && <SchoolFormModal onClose={() => setAddingSchool(false)} />}
    </Modal>
  );
}
