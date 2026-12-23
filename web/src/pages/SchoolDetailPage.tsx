import { ArrowLeft, Mail, MapPin, Pencil, Phone, User } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, DAYS_SHORT, termLabel, type School } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";
import { SchoolLogo } from "../components/SchoolLogo";
import { SchoolFormModal } from "./SchoolsPage";

type SchoolDetail = School & {
  classes: {
    id: string;
    name: string;
    term: { id: string; name: string; academicYear: string; isCurrent: boolean } | null;
    level: { name: string; program: { name: string } };
    instructor: { id: string; name: string; email: string; phone: string } | null;
    slots: { id: string; dayOfWeek: number; startTime: string; endTime: string; location: string; instructor: { id: string; name: string } | null }[];
    _count: { enrollments: number };
  }[];
};

export default function SchoolDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { data: s, isLoading, error } = useApi<SchoolDetail>(["school", id], `/schools/${id}`);
  const [editing, setEditing] = useState(false);
  const remove = useMut(() => api(`/schools/${id}`, { method: "DELETE" }), [["schools"]], () => navigate("/schools"));

  if (isLoading) return <Loading />;
  if (error || !s) return <ErrorBox error={error} />;

  const current = s.classes.filter((c) => c.term?.isCurrent);
  const past = s.classes.filter((c) => !c.term?.isCurrent);
  const instructors = [...new Map(s.classes.filter((c) => c.instructor).map((c) => [c.instructor!.id, c.instructor!])).values()];
  const weekly = current
    .flatMap((c) => c.slots.map((sl) => ({ ...sl, className: c.name, classId: c.id, who: sl.instructor?.name ?? c.instructor?.name ?? "—" })))
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));

  return (
    <>
      <Link to="/schools" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Schools
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <SchoolLogo id={s.id} className="h-16 w-16" /> {s.name} {!s.active && <Badge>Inactive</Badge>}
          </span>
        }
        subtitle={[s.area, s.address].filter(Boolean).join(" · ")}
        actions={
          isAdmin && (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              {s.classes.length === 0 && <ConfirmDelete onConfirm={() => remove.mutate()} loading={remove.isPending} />}
            </>
          )
        }
      />
      <ErrorBox error={remove.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card className="space-y-2 p-5 text-sm">
            <h2 className="mb-1 font-semibold text-slate-900">Contact</h2>
            {s.contactName || s.contactPhone || s.contactEmail ? (
              <>
                {s.contactName && (
                  <p className="flex items-center gap-2">
                    <User className="h-4 w-4 text-slate-400" /> {s.contactName}
                  </p>
                )}
                {s.contactPhone && (
                  <p className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-slate-400" /> <a href={`tel:${s.contactPhone}`} className="text-brand-700">{s.contactPhone}</a>
                  </p>
                )}
                {s.contactEmail && (
                  <p className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-slate-400" /> <a href={`mailto:${s.contactEmail}`} className="text-brand-700">{s.contactEmail}</a>
                  </p>
                )}
              </>
            ) : (
              <p className="text-slate-400">No contact recorded.</p>
            )}
            {s.address && (
              <p className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-slate-400" /> {s.address}
              </p>
            )}
            {s.lat != null && s.lng != null ? (
              <a href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noreferrer" className="inline-block text-brand-700 hover:underline">
                Open in Google Maps
              </a>
            ) : (
              isAdmin && <p className="text-amber-800">No map location saved, so clock-ins here can't be checked. Add it under Edit.</p>
            )}
            {s.notes && <p className="whitespace-pre-wrap border-t border-slate-100 pt-2 text-slate-600">{s.notes}</p>}
          </Card>
          {isAdmin && (
            <Card className="p-5 text-sm">
              <h2 className="mb-2 font-semibold text-slate-900">Instructors</h2>
              {instructors.length === 0 ? (
                <p className="text-slate-400">No instructors yet.</p>
              ) : (
                <ul className="space-y-1">
                  {instructors.map((i) => (
                    <li key={i.id}>
                      <Link to={`/staff/${i.id}`} className="font-medium text-brand-700 hover:underline">
                        {i.name}
                      </Link>
                      {i.phone && <span className="text-slate-500"> · {i.phone}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6 lg:col-span-2">
          <section>
            <h2 className="mb-3 font-semibold text-slate-800">Weekly timetable this term</h2>
            {weekly.length === 0 ? (
              <Empty title="Nothing timetabled this term">{isAdmin && <Link to="/timetable?tab=slots" className="text-brand-700 underline">Add weekly slots</Link>}</Empty>
            ) : (
              <Card className="divide-y divide-slate-100">
                {weekly.map((w) => (
                  <div key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                    <span className="w-24 font-medium text-slate-900">
                      {DAYS_SHORT[w.dayOfWeek]} {w.startTime}
                    </span>
                    <Link to={`/classes/${w.classId}`} className="text-brand-700 hover:underline">
                      {w.className}
                    </Link>
                    <span className="text-slate-500">
                      until {w.endTime} · {w.who}
                      {w.location && ` · ${w.location}`}
                    </span>
                  </div>
                ))}
              </Card>
            )}
          </section>
          <ClassList title="Classes this term" classes={current} />
          {past.length > 0 && <ClassList title="Classes in other terms" classes={past} />}
        </div>
      </div>
      {editing && <SchoolFormModal school={s} onClose={() => setEditing(false)} />}
    </>
  );
}

function ClassList({ title, classes }: { title: string; classes: SchoolDetail["classes"] }) {
  return (
    <section>
      <h2 className="mb-3 font-semibold text-slate-800">{title}</h2>
      {classes.length === 0 ? (
        <Empty title="No classes" />
      ) : (
        <Card className="divide-y divide-slate-100">
          {classes.map((c) => (
            <Link key={c.id} to={`/classes/${c.id}`} className="block px-4 py-3 hover:bg-slate-50">
              <div className="font-medium text-slate-900">{c.name}</div>
              <div className="text-sm text-slate-500">
                {termLabel(c.term)} · {c.level.program.name} · {c.level.name} · {c.instructor?.name ?? "No instructor"} · {c._count.enrollments} students
              </div>
            </Link>
          ))}
        </Card>
      )}
    </section>
  );
}
