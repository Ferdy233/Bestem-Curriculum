import { ArrowLeft, Lock, MessageSquare } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LessonFiles } from "../components/LessonFiles";
import {
  api,
  fmtDate,
  fmtDay,
  reportStatusLabel,
  reportStatusTone,
  timeRange,
  type AttendanceStatus,
  type ReportSession,
  type SessionReport,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { useUnsaved } from "../lib/unsaved";
import { Badge, Button, Card, cx, ErrorBox, Field, Loading, PageHeader, Select, Textarea } from "../components/ui";
import { ReviewModal } from "./ReportsPage";

type Data = ReportSession & {
  cancelReason: string;
  attendance: { studentId: string; status: AttendanceStatus }[];
  report: (Omit<SessionReport, "session" | "author"> & { author: { name: string } | null }) | null;
  class: ReportSession["class"] & {
    enrollments: { studentId: string; student: { id: string; firstName: string; lastName: string; admissionNo: string | null } }[];
    level: { id: string; name: string; modules: { id: string; name: string; lessons: { id: string; title: string }[] }[] };
  };
  coveredLessonIds: string[];
  attendanceLock: string | null;
  isFuture: boolean;
};

const STATUSES: { id: AttendanceStatus; label: string; tone: string }[] = [
  { id: "PRESENT", label: "Present", tone: "bg-emerald-600 text-white" },
  { id: "LATE", label: "Late", tone: "bg-amber-500 text-white" },
  { id: "ABSENT", label: "Absent", tone: "bg-red-600 text-white" },
  { id: "EXCUSED", label: "Excused", tone: "bg-slate-500 text-white" },
];

export default function SessionReportPage() {
  const { id } = useParams();
  const { data, isLoading, error } = useApi<Data>(["report", id], `/sessions/${id}/report`);
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return <ReportForm key={data!.id} data={data!} />;
}

function ReportForm({ data: s }: { data: Data }) {
  const { isAdmin } = useAuth();
  const nav = useNavigate();
  const [reviewing, setReviewing] = useState(false);

  const allLessons = s.class.level.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m.name })));
  const suggested = allLessons.find((l) => !s.coveredLessonIds.includes(l.id));
  const [lessonId, setLessonId] = useState(s.lessonId ?? (s.report ? "" : suggested?.id ?? ""));
  const [summary, setSummary] = useState(s.report?.summary ?? "");
  const [challenges, setChallenges] = useState(s.report?.challenges ?? "");
  const [nextSteps, setNextSteps] = useState(s.report?.nextSteps ?? "");
  const [att, setAtt] = useState<Record<string, AttendanceStatus>>(() => Object.fromEntries(s.attendance.map((a) => [a.studentId, a.status])));
  const [touchedAtt, setTouchedAtt] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [summary, challenges, nextSteps, lessonId, att]);

  const cancelled = s.status === "CANCELLED";
  const approvedLocked = s.report?.status === "APPROVED" && !isAdmin;
  const readOnly = cancelled || s.isFuture || approvedLocked;
  const save = useMut(
    () =>
      api(`/sessions/${s.id}/report`, {
        method: "PUT",
        body: {
          lessonId: lessonId || null,
          summary,
          challenges,
          nextSteps,
          ...(touchedAtt && !s.attendanceLock ? { attendance: Object.entries(att).map(([studentId, status]) => ({ studentId, status })) } : {}),
        },
      }),
    [["report"], ["reports"], ["dashboard"], ["timetable"], ["class"], ["staff"]],
    () => setSaved(true),
  );
  const dirty =
    !readOnly &&
    !saved &&
    !save.isPending &&
    (touchedAtt || summary !== (s.report?.summary ?? "") || challenges !== (s.report?.challenges ?? "") || nextSteps !== (s.report?.nextSteps ?? "") || (!!s.report && lessonId !== (s.lessonId ?? "")));
  useUnsaved(dirty);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const markAll = (st: AttendanceStatus) => {
    setTouchedAtt(true);
    setAtt(Object.fromEntries(s.class.enrollments.map((e) => [e.studentId, st])));
  };
  const unmarked = s.class.enrollments.filter((e) => !att[e.studentId]).length;

  return (
    <>
      <button onClick={() => nav(-1)} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Session report{" "}
            {s.report ? <Badge tone={reportStatusTone[s.report.status]}>{reportStatusLabel[s.report.status]}</Badge> : cancelled ? <Badge>Cancelled</Badge> : <Badge tone="amber">Not written yet</Badge>}
          </span>
        }
        subtitle={
          <>
            <Link to={`/classes/${s.class.id}`} className="text-brand-700 hover:underline">
              {s.class.name}
            </Link>{" "}
            · {s.class.level.name} · {fmtDay(s.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            {timeRange(s) && ` · ${timeRange(s)}`}
            {s.class.school && ` · ${s.class.school.name}`}
            {s.instructor && ` · ${s.instructor.name}`}
          </>
        }
        actions={
          isAdmin && s.report && s.report.status !== "APPROVED" ? <Button onClick={() => setReviewing(true)}>Review report</Button> : undefined
        }
      />

      {s.report?.reviewComment && (
        <div className={cx("mb-4 rounded-md border p-3 text-sm", s.report.status === "CHANGES_REQUESTED" ? "border-red-200 bg-red-50 text-red-900" : "border-slate-200 bg-slate-50 text-slate-700")}>
          <MessageSquare className="mr-1 inline h-4 w-4" />
          <span className="font-medium">{s.report.reviewedBy?.name ?? "Admin"}</span> ({fmtDate(s.report.reviewedAt)}): {s.report.reviewComment}
        </div>
      )}
      {cancelled && <Notice>This session was cancelled{s.cancelReason && `: ${s.cancelReason}`}. No report is needed.</Notice>}
      {s.isFuture && !cancelled && <Notice>This session hasn't happened yet. You can write the report on the day or afterwards.</Notice>}
      {approvedLocked && <Notice>This report was approved, so it can no longer be changed.</Notice>}

      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card className="space-y-4 p-5">
          <Field label="Lesson taught" hint={suggested && !s.report ? `Suggested: the next lesson not yet covered (${suggested.title}).` : undefined}>
            <Select value={lessonId} onChange={(e) => setLessonId(e.target.value)} disabled={readOnly}>
              <option value="">Not from the curriculum / other</option>
              {s.class.level.modules.map((m) => (
                <optgroup key={m.id} label={m.name}>
                  {m.lessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                      {s.coveredLessonIds.includes(l.id) ? " ✓" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          {lessonId && (
            <div className="rounded-lg bg-slate-50/80 p-3 ring-1 ring-inset ring-slate-200">
              <LessonFiles key={lessonId} lessonId={lessonId} canEdit={false} />
            </div>
          )}
          <Field label="What did you teach and how did it go?">
            <Textarea
              rows={6}
              required
              minLength={10}
              disabled={readOnly}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Topics covered, activities, what the students built or practised…"
            />
          </Field>
          <Field label="Challenges (optional)">
            <Textarea rows={3} disabled={readOnly} value={challenges} onChange={(e) => setChallenges(e.target.value)} placeholder="Missing equipment, students who struggled, interruptions…" />
          </Field>
          <Field label="Next steps (optional)">
            <Textarea rows={3} disabled={readOnly} value={nextSteps} onChange={(e) => setNextSteps(e.target.value)} placeholder="What you plan for the next session, follow-ups needed…" />
          </Field>
          {s.report && (
            <p className="text-xs text-slate-400">
              {s.report.author ? `Written by ${s.report.author.name}` : "Submitted"} · {fmtDate(s.report.submittedAt)}
            </p>
          )}
          <ErrorBox error={save.error} />
          {!readOnly && (
            <div className="flex items-center justify-end gap-3">
              {saved && <span className="text-sm text-emerald-700">Report submitted ✓</span>}
              {unmarked > 0 && s.class.enrollments.length > 0 && !s.attendanceLock && <span className="text-xs text-slate-500">{unmarked} student(s) without attendance</span>}
              <Button type="submit" loading={save.isPending}>
                {s.report ? "Resubmit report" : "Submit report"}
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Attendance</h3>
            {!readOnly && !s.attendanceLock && s.class.enrollments.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => markAll("PRESENT")}>
                All present
              </Button>
            )}
          </div>
          {s.attendanceLock && (
            <p className="mb-2 flex items-center gap-1 text-xs text-slate-500">
              <Lock className="h-3 w-3" /> {s.attendanceLock}
            </p>
          )}
          {s.class.enrollments.length === 0 ? (
            <p className="text-sm text-slate-500">No students enrolled in this class.</p>
          ) : (
            <ul className="space-y-2">
              {s.class.enrollments.map((e) => (
                <li key={e.studentId} className="text-sm">
                  <div className="mb-1 text-slate-800">
                    {e.student.firstName} {e.student.lastName}
                    {e.student.admissionNo && <span className="ml-1 text-xs text-slate-400">{e.student.admissionNo}</span>}
                  </div>
                  <div className="flex gap-1">
                    {STATUSES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        disabled={readOnly || !!s.attendanceLock}
                        onClick={() => {
                          setTouchedAtt(true);
                          setAtt({ ...att, [e.studentId]: st.id });
                        }}
                        className={cx(
                          "rounded px-2 py-0.5 text-xs font-medium disabled:cursor-not-allowed",
                          att[e.studentId] === st.id ? st.tone : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </form>
      {reviewing && s.report && (
        <ReviewModal
          report={{ id: s.report.id, summary: s.report.summary, challenges: s.report.challenges, nextSteps: s.report.nextSteps, title: `${s.class.name} · ${fmtDay(s.date)}` }}
          onClose={() => setReviewing(false)}
        />
      )}
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{children}</div>;
}
