import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, DAYS_SHORT, fmtDate, resultsStatusLabel, resultsStatusTone, termLabel, toDateInput, type ClassSummary, type School, type Term } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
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
  // Default to the current term; "all" shows every term.
  const termParam = params.get("term");
  const termId = termParam ?? terms.data?.find((t) => t.isCurrent)?.id ?? "all";
  const schoolId = params.get("school") ?? "";
  const schools = useApi<School[]>(["schools"], "/schools");
  const qs = new URLSearchParams();
  if (termId !== "all") qs.set("termId", termId);
  if (schoolId) qs.set("schoolId", schoolId);
  const { data, isLoading, error } = useApi<ClassSummary[]>(["classes", qs.toString()], terms.isLoading ? null : `/classes?${qs}`);
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.set("term", termId);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title={isAdmin ? "Classes" : "My classes"}
        subtitle="A class is a group of students taking one level, led by an instructor."
        actions={
          <>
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
      {isLoading || terms.isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No classes yet">{isAdmin ? "Create a class, then enrol students into it." : "Add each class you teach: pick the school, the curriculum level and the term."}</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data!.map((c) => (
            <Link key={c.id} to={`/classes/${c.id}`}>
              <Card className="h-full p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">{c.name}</h2>
                  {isRunning(c) ? <Badge tone="green">Running</Badge> : new Date(c.startDate) > new Date() ? <Badge tone="amber">Upcoming</Badge> : <Badge>Ended</Badge>}
                </div>
                <p className="mt-1 text-sm text-slate-500">
                  <span className="font-medium text-slate-700">{c.school?.name ?? "No school"}</span> · {termLabel(c.term)} · {c.level.program.name} · {c.level.name}
                </p>
                <div className="mt-2">
                  <Badge tone={resultsStatusTone[c.resultsStatus]}>Results: {resultsStatusLabel[c.resultsStatus]}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-slate-500">Instructor</dt>
                  <dd className="text-slate-800">{c.instructor?.name ?? "Unassigned"}</dd>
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
    startDate: toDateInput(cls?.startDate) || new Date().toISOString().slice(0, 10),
    endDate: toDateInput(cls?.endDate),
    schedule: cls?.schedule ?? "",
    location: cls?.location ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMut(
    () => {
      const termId = f.termId || (!cls ? terms.data?.find((t) => t.isCurrent)?.id ?? "" : "");
      const { instructorId, ...rest } = f;
      const body = { ...rest, termId, ...(isAdmin ? { instructorId: instructorId || null } : {}) };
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
          <Field label="Instructor">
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
