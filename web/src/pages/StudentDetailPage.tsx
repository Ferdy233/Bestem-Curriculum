import { ArrowLeft, FileText, Pencil } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, fmtDate, fullName, ordinal, pct, score, termLabel, type EnrollmentStatus, type Student } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { genderLabel, StudentFormModal, studentStatusTone } from "./StudentsPage";

type StudentDetail = Student & {
  enrollments: {
    id: string;
    classId: string;
    status: EnrollmentStatus;
    enrolledAt: string;
    class: {
      id: string;
      name: string;
      term: { id: string; name: string; academicYear: string } | null;
      level: { name: string; program: { name: string } };
    };
  }[];
  results: {
    classId: string;
    finalScore: number | null;
    grade: string | null;
    position: number | null;
    classSize: number | null;
    attendanceRate: number | null;
    publishedAt: string;
    class: { name: string; term: { name: string; academicYear: string } | null; level: { name: string } };
  }[];
  summaries: { classId: string; attendanceRate: number | null; sessionsRecorded: number; averageGrade: number | null }[];
};

export const statusTone = { ACTIVE: "green", COMPLETED: "blue", WITHDRAWN: "slate" } as const;

export default function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { data: s, isLoading, error } = useApi<StudentDetail>(["student", id], `/students/${id}`);
  const [editing, setEditing] = useState(false);
  const remove = useMut(() => api(`/students/${id}`, { method: "DELETE" }), [["students"]], () => navigate("/students"));

  if (isLoading) return <Loading />;
  if (error || !s) return <ErrorBox error={error} />;

  const info: [string, string][] = [
    ["Admission no.", s.admissionNo ?? "—"],
    ["Gender", genderLabel[s.gender]],
    ["Date of birth", fmtDate(s.dateOfBirth)],
    ["School", s.school || "—"],
    ["Guardian", s.guardianName || "—"],
    ["Phone", s.guardianPhone || "—"],
    ["Email", s.guardianEmail || "—"],
  ];

  return (
    <>
      <Link to="/students" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> All students
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {fullName(s)} <Badge tone={studentStatusTone[s.status]}>{s.status.toLowerCase()}</Badge>
          </span>
        }
        actions={
          isAdmin && (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <ConfirmDelete onConfirm={() => remove.mutate()} loading={remove.isPending} />
            </>
          )
        }
      />
      <ErrorBox error={remove.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5">
          <dl className="space-y-3 text-sm">
            {info.map(([k, v]) => (
              <div key={k}>
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-800">{v}</dd>
              </div>
            ))}
            {s.notes && (
              <div>
                <dt className="text-slate-500">Notes</dt>
                <dd className="whitespace-pre-wrap text-slate-800">{s.notes}</dd>
              </div>
            )}
          </dl>
        </Card>
        <div className="lg:col-span-2">
          <h2 className="mb-3 font-semibold text-slate-800">Classes</h2>
          {s.enrollments.length === 0 ? (
            <Empty title="Not enrolled in any class">{isAdmin && "Open a class and use “Enrol students”."}</Empty>
          ) : (
            <Card className="divide-y divide-slate-100">
              {s.enrollments.map((e) => {
                const sum = s.summaries.find((x) => x.classId === e.classId);
                return (
                  <Link key={e.id} to={`/classes/${e.classId}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                    <div>
                      <div className="font-medium text-slate-900">{e.class.name}</div>
                      <div className="text-sm text-slate-500">
                        {termLabel(e.class.term)} · {e.class.level.program.name} · {e.class.level.name}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span title={`${sum?.sessionsRecorded ?? 0} sessions recorded`}>
                        <span className="text-slate-500">Attendance </span>
                        <span className="font-semibold">{pct(sum?.attendanceRate)}</span>
                      </span>
                      <span>
                        <span className="text-slate-500">Average </span>
                        <span className="font-semibold">{pct(sum?.averageGrade)}</span>
                      </span>
                      <Badge tone={statusTone[e.status]}>{e.status.toLowerCase()}</Badge>
                    </div>
                  </Link>
                );
              })}
            </Card>
          )}

          <h2 className="mb-3 mt-8 font-semibold text-slate-800">Published results</h2>
          {s.results.length === 0 ? (
            <Empty title="No published results yet" />
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">Term</th>
                    <th className="px-4 py-2 font-medium">Class</th>
                    <th className="px-4 py-2 text-right font-medium">Final</th>
                    <th className="px-4 py-2 font-medium">Grade</th>
                    <th className="px-4 py-2 font-medium">Position</th>
                    <th className="px-4 py-2 text-right font-medium">Attendance</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {s.results.map((r) => (
                    <tr key={r.classId}>
                      <td className="px-4 py-2.5">{termLabel(r.class.term)}</td>
                      <td className="px-4 py-2.5">
                        <Link className="text-brand-700 hover:underline" to={`/classes/${r.classId}?tab=results`}>
                          {r.class.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{score(r.finalScore)}</td>
                      <td className="px-4 py-2.5 font-semibold">{r.grade ?? "—"}</td>
                      <td className="px-4 py-2.5">{r.position ? `${ordinal(r.position)} of ${r.classSize}` : "—"}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{pct(r.attendanceRate)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <a
                          href={`/report-cards/${r.classId}?student=${s.id}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Report card"
                          className="inline-flex text-brand-700"
                        >
                          <FileText className="h-4 w-4" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
      {editing && <StudentFormModal student={s} onClose={() => setEditing(false)} />}
    </>
  );
}
