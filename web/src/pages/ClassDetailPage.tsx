import { ArrowLeft, CalendarClock, Pencil, Plus, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, classTypeLabel, classTypeTone, DAYS, fmtDate, fmtDay, fullName, resultsStatusLabel, resultsStatusTone, termLabel, type ClassDetail, type EnrollmentStatus, type Slot } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from "../components/ui";
import { AssessmentsTab, ProgressTab, SessionsTab } from "../components/ClassTabs";
import { LockNote } from "../components/LockNote";
import { ResultsTab } from "../components/ResultsTab";
import { SchoolLogo } from "../components/SchoolLogo";
import { ClassFormModal } from "./ClassesPage";
import { statusTone } from "./StudentDetailPage";
import { SlotFormModal } from "./TimetablePage";

type Tab = "roster" | "timetable" | "sessions" | "grades" | "results" | "progress";

export default function ClassDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "roster";
  const { data: cls, isLoading, error } = useApi<ClassDetail>(["class", id], `/classes/${id}`);
  const [editing, setEditing] = useState(false);
  const remove = useMut(() => api(`/classes/${id}`, { method: "DELETE" }), [["classes"], ["dashboard"]], () => navigate("/classes"));

  const slots = useApi<Slot[]>(["slots", "class", id], `/timetable/slots?classId=${id}`);

  if (isLoading) return <Loading />;
  if (error || !cls) return <ErrorBox error={error} />;
  // Admins and the lead instructor change the class itself; assistants work in it (roster, attendance, grades).
  const canManage = cls.myRole === "admin" || cls.myRole === "lead";
  // The timetable is the truth; the free-text note only fills in for classes that have no weekly slot.
  const times = slots.data?.length ? slots.data.map((s) => `${DAYS[s.dayOfWeek]}s ${s.startTime}–${s.endTime}`).join(", ") : slots.data && cls.schedule;
  const canWork = canManage || cls.myRole === "assistant";

  return (
    <>
      <Link to="/classes" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Classes
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {cls.school && <SchoolLogo id={cls.school.id} />}
            {cls.name}
            {cls.type !== "REGULAR" && <Badge tone={classTypeTone[cls.type]}>{classTypeLabel[cls.type]}</Badge>}
            <Badge tone={resultsStatusTone[cls.resultsStatus]}>Results: {resultsStatusLabel[cls.resultsStatus]}</Badge>
            {cls.myRole === "assistant" && <Badge tone="blue">You're an assistant</Badge>}
          </span>
        }
        subtitle={
          <>
            {cls.school ? (
              <Link className="font-medium text-slate-700 hover:underline" to={`/schools/${cls.school.id}`}>
                {cls.school.name}
              </Link>
            ) : (
              "No school"
            )}
            {" · "}
            {termLabel(cls.term)}
            {" · "}
            <Link className="text-brand-700 hover:underline" to={`/curriculum/${cls.level.program.id}`}>
              {cls.level.program.name} · {cls.level.name}
            </Link>
            {" · "}
            {cls.instructor?.name ?? "No instructor"}
            {cls.assistants.length > 0 && ` (with ${cls.assistants.map((a) => a.name).join(", ")})`} · {fmtDate(cls.startDate)} – {cls.endDate ? fmtDate(cls.endDate) : "ongoing"}
            {times && ` · ${times}`}
            {cls.location && ` · ${cls.location}`}
          </>
        }
        actions={
          canManage && (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <ConfirmDelete label="Delete class" onConfirm={() => remove.mutate()} loading={remove.isPending} />
            </>
          )
        }
      />
      <ErrorBox error={remove.error} />
      <Tabs<Tab>
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { id: "roster", label: `Roster (${cls.enrollments.filter((e) => e.status === "ACTIVE").length})` },
          { id: "timetable", label: "Timetable" },
          { id: "sessions", label: "Sessions & attendance" },
          { id: "grades", label: "Assessments & grades" },
          { id: "results", label: "Results & report cards" },
          { id: "progress", label: "Progress" },
        ]}
      />
      {cls.lockReason && (tab === "sessions" || tab === "grades" || tab === "roster") && (
        <LockNote cls={cls} reason={cls.lockReason} />
      )}
      {tab === "roster" && <RosterTab cls={cls} canEdit={canWork} />}
      {tab === "timetable" && <TimetableTab cls={cls} />}
      {tab === "sessions" && <SessionsTab cls={cls} />}
      {tab === "grades" && <AssessmentsTab cls={cls} />}
      {tab === "results" && <ResultsTab cls={cls} />}
      {tab === "progress" && <ProgressTab cls={cls} />}
      {editing && <ClassFormModal cls={cls} onClose={() => setEditing(false)} />}
    </>
  );
}

function TimetableTab({ cls }: { cls: ClassDetail }) {
  const { isAdmin } = useAuth();
  const { data, isLoading, error } = useApi<Slot[]>(["slots", "class", cls.id], `/timetable/slots?classId=${cls.id}`);
  const [editing, setEditing] = useState<Slot | "new" | null>(null);
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          Weekly slots create a dated session for every week until the end date. Instructors are emailed before each session and reminded to report after.
        </p>
        <div className="flex gap-2">
          <Link to="/timetable">
            <Button variant="secondary">
              <CalendarClock className="h-4 w-4" /> Full timetable
            </Button>
          </Link>
          {isAdmin && (
            <Button onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" /> Add weekly slot
            </Button>
          )}
        </div>
      </div>
      {data!.length === 0 ? (
        <Empty title="No weekly times yet">
          {isAdmin ? "Add a slot, e.g. Wednesdays 14:00–15:30." : "An admin sets the weekly times for this class. Ask them to add it to the timetable."}
        </Empty>
      ) : (
        <Card className="divide-y divide-slate-100">
          {data!.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div>
                <div className="font-medium text-slate-900">
                  {DAYS[s.dayOfWeek]}s · {s.startTime}–{s.endTime}
                  {s.location && <span className="font-normal text-slate-500"> · {s.location}</span>}
                </div>
                <div className="text-slate-500">
                  {(s.instructor ?? cls.instructor)?.name ?? "No instructor"} · {fmtDay(s.startDate, { day: "numeric", month: "short" })} –{" "}
                  {fmtDay(s.endDate, { day: "numeric", month: "short", year: "numeric" })}
                </div>
              </div>
              {isAdmin && (
                <Button variant="secondary" size="sm" onClick={() => setEditing(s)}>
                  Edit
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
      {editing && <SlotFormModal slot={editing === "new" ? undefined : editing} classId={cls.id} onClose={() => setEditing(null)} />}
    </>
  );
}

function RosterTab({ cls, canEdit }: { cls: ClassDetail; canEdit: boolean }) {
  const { isAdmin } = useAuth();
  const [enrolling, setEnrolling] = useState(false);
  const keys = [["class", cls.id], ["classes"], ["students"], ["student"], ["progress", cls.id]];
  const setStatus = useMut((v: { id: string; status: EnrollmentStatus }) => api(`/enrollments/${v.id}`, { method: "PATCH", body: { status: v.status } }), keys);
  const unenrol = useMut((enrollmentId: string) => api(`/enrollments/${enrollmentId}`, { method: "DELETE" }), keys);

  return (
    <>
      {canEdit && (
        <div className="mb-4">
          <Button disabled={!!cls.lockReason} onClick={() => setEnrolling(true)}>
            <UserPlus className="h-4 w-4" /> Enrol students
          </Button>
        </div>
      )}
      <ErrorBox error={setStatus.error ?? unenrol.error} />
      {cls.enrollments.length === 0 ? (
        <Empty title="No students enrolled yet" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Student</th>
                <th className="px-4 py-2 font-medium">Guardian</th>
                <th className="px-4 py-2 font-medium">Enrolled</th>
                <th className="px-4 py-2 font-medium">Status</th>
                {canEdit && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cls.enrollments.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5">
                    <Link to={`/students/${e.student.id}`} className="font-medium text-brand-700 hover:underline">
                      {fullName(e.student)}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {e.student.guardianName || "—"} {e.student.guardianPhone && <span className="text-slate-400">· {e.student.guardianPhone}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{fmtDate(e.enrolledAt)}</td>
                  <td className="px-4 py-2.5">
                    {canEdit ? (
                      <Select
                        className="w-36 py-1"
                        disabled={!!cls.lockReason}
                        value={e.status}
                        onChange={(ev) => setStatus.mutate({ id: e.id, status: ev.target.value as EnrollmentStatus })}
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="WITHDRAWN">Withdrawn</option>
                      </Select>
                    ) : (
                      <Badge tone={statusTone[e.status]}>{e.status.toLowerCase()}</Badge>
                    )}
                  </td>
                  {canEdit && (
                    <td className="px-4 py-2.5 text-right">
                      {!cls.lockReason && <ConfirmDelete label="Remove" onConfirm={() => unenrol.mutate(e.id)} />}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
            {isAdmin
              ? "Removing a student also deletes their attendance and grades for this class. To keep their record, set the status to Withdrawn."
              : "You can remove a student added by mistake. Once they have attendance or grades, set them to Withdrawn instead."}
          </p>
        </Card>
      )}
      {enrolling && <EnrolModal cls={cls} onClose={() => setEnrolling(false)} />}
    </>
  );
}

type LookupStudent = { id: string; firstName: string; lastName: string; admissionNo: string | null; school: string };

function EnrolModal({ cls, onClose }: { cls: ClassDetail; onClose: () => void }) {
  const [q, setQ] = useState("");
  const { data, isLoading } = useApi<LookupStudent[]>(["students", "lookup", q], `/students/lookup?q=${encodeURIComponent(q.trim())}`);
  const [picked, setPicked] = useState<Map<string, LookupStudent>>(new Map());
  const [registering, setRegistering] = useState(false);
  const enrolledActive = new Set(cls.enrollments.filter((e) => e.status !== "WITHDRAWN").map((e) => e.studentId));
  const available = (data ?? []).filter((s) => !enrolledActive.has(s.id));
  const keys = [["class", cls.id], ["classes"], ["students"], ["student"], ["dashboard"], ["report"]];
  const save = useMut(() => api(`/classes/${cls.id}/enrollments`, { body: { studentIds: [...picked.keys()] } }), keys, onClose);
  const toggle = (s: LookupStudent) =>
    setPicked((p) => {
      const n = new Map(p);
      n.has(s.id) ? n.delete(s.id) : n.set(s.id, s);
      return n;
    });

  if (registering) return <QuickRegister cls={cls} onBack={() => setRegistering(false)} onDone={onClose} />;

  return (
    <Modal open onClose={onClose} title="Enrol students">
      <div className="space-y-3">
        <ErrorBox error={save.error} />
        <Input placeholder="Search by name or admission number" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="max-h-80 overflow-y-auto rounded-md border border-slate-200">
          {isLoading ? (
            <Loading />
          ) : available.length === 0 ? (
            <p className="p-4 text-center text-sm text-slate-500">No matching students who aren't already in this class.</p>
          ) : (
            available.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-sm last:border-0 hover:bg-slate-50">
                <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s)} />
                <span className="font-medium text-slate-800">{fullName(s)}</span>
                {s.admissionNo && <span className="text-xs text-slate-400">{s.admissionNo}</span>}
                {s.school && <span className="text-slate-500">{s.school}</span>}
              </label>
            ))
          )}
        </div>
        {picked.size > 0 && <p className="text-xs text-slate-500">Selected: {[...picked.values()].map(fullName).join(", ")}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => setRegistering(true)}>
            <UserPlus className="h-4 w-4" /> Register a new student
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={picked.size === 0} loading={save.isPending} onClick={() => save.mutate()}>
              Enrol {picked.size || ""}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Register a student who isn't in the system yet, and enrol them in this class straight away. */
function QuickRegister({ cls, onBack, onDone }: { cls: ClassDetail; onBack: () => void; onDone: () => void }) {
  const [f, setF] = useState({ firstName: "", lastName: "", gender: "UNSPECIFIED", guardianName: "", guardianPhone: "" });
  const [another, setAnother] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useMut(
    async () => {
      const st = await api<{ id: string; firstName: string; lastName: string }>("/students", { body: { ...f, school: cls.school?.name ?? "" } });
      await api(`/classes/${cls.id}/enrollments`, { body: { studentIds: [st.id] } });
      return st;
    },
    [["class", cls.id], ["classes"], ["students"], ["dashboard"], ["report"]],
    (st) => {
      if (!another) return onDone();
      setAdded((a) => [...a, fullName(st)]);
      setF({ firstName: "", lastName: "", gender: "UNSPECIFIED", guardianName: "", guardianPhone: "" });
    },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal open onClose={onDone} title="Register a new student">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">
          They'll get an admission number and be enrolled in <span className="font-medium">{cls.name}</span>.
        </p>
        {added.length > 0 && <p className="text-sm text-emerald-700">Added: {added.join(", ")}</p>}
        <ErrorBox error={save.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name">
            <Input required value={f.firstName} onChange={set("firstName")} autoFocus />
          </Field>
          <Field label="Last name">
            <Input required value={f.lastName} onChange={set("lastName")} />
          </Field>
          <Field label="Gender">
            <Select value={f.gender} onChange={set("gender")}>
              <option value="UNSPECIFIED">Not given</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
            </Select>
          </Field>
          <div />
          <Field label="Guardian name">
            <Input value={f.guardianName} onChange={set("guardianName")} />
          </Field>
          <Field label="Guardian phone">
            <Input value={f.guardianPhone} onChange={set("guardianPhone")} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} /> Add another after this one
        </label>
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" onClick={onBack}>
            ← Search existing
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onDone}>
              {added.length ? "Done" : "Cancel"}
            </Button>
            <Button type="submit" loading={save.isPending}>
              Register & enrol
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
