import { CalendarDays, FileText, Mail, Phone, School as SchoolIcon } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { DAYS, termLabel, type User } from "../lib/api";
import { useApi } from "../lib/hooks";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Stat } from "../components/ui";
import { RemindButton } from "./ReportsPage";

type StaffDetail = {
  user: User;
  schools: { id: string; name: string }[];
  classes: {
    id: string;
    name: string;
    term: { id: string; name: string; academicYear: string; isCurrent: boolean } | null;
    school: { id: string; name: string } | null;
    level: { name: string };
    _count: { enrollments: number };
    role: "lead" | "assistant";
  }[];
  slots: { id: string; dayOfWeek: number; startTime: string; endTime: string; location: string; class: { id: string; name: string; school: { name: string } | null } }[];
  reports: Partial<Record<"SUBMITTED" | "APPROVED" | "CHANGES_REQUESTED", number>>;
  overdueReports: number;
  upcomingSessions: number;
};

export default function StaffDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error } = useApi<StaffDetail>(["staff", id], `/staff/${id}`);
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const d = data!;
  const current = d.classes.filter((c) => c.term?.isCurrent);
  const past = d.classes.filter((c) => !c.term?.isCurrent);
  const totalReports = (d.reports.SUBMITTED ?? 0) + (d.reports.APPROVED ?? 0) + (d.reports.CHANGES_REQUESTED ?? 0);

  return (
    <>
      <Link to="/users" className="mb-3 inline-block text-sm text-slate-500 hover:text-slate-700">
        ← Instructors & staff
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {d.user.name} {d.user.role === "ADMIN" && <Badge tone="blue">Admin</Badge>} {d.user.active === false && <Badge>Inactive</Badge>}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap gap-4">
            <a href={`mailto:${d.user.email}`} className="inline-flex items-center gap-1 hover:underline">
              <Mail className="h-3.5 w-3.5" /> {d.user.email}
            </a>
            {d.user.phone && (
              <a href={`tel:${d.user.phone}`} className="inline-flex items-center gap-1 hover:underline">
                <Phone className="h-3.5 w-3.5" /> {d.user.phone}
              </a>
            )}
            {d.user.emailReminders === false && <span className="text-amber-700">Email reminders turned off</span>}
          </span>
        }
        actions={d.user.active !== false && <RemindButton instructorId={d.user.id} label="Email reminder now" />}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Upcoming sessions" value={d.upcomingSessions} icon={<CalendarDays className="h-5 w-5" />} />
        <Stat label="Missing reports" value={<span className={d.overdueReports ? "text-red-600" : ""}>{d.overdueReports}</span>} icon={<FileText className="h-5 w-5" />} />
        <Stat label="Reports submitted" value={totalReports} />
        <Stat label="Awaiting review / sent back" value={`${d.reports.SUBMITTED ?? 0} / ${d.reports.CHANGES_REQUESTED ?? 0}`} />
      </div>
      {d.overdueReports > 0 && (
        <p className="mb-6 text-sm">
          <Link to={`/reports?tab=overdue&instructor=${d.user.id}`} className="text-brand-700 hover:underline">
            See the missing reports →
          </Link>
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 font-semibold text-slate-900">Weekly timetable</h2>
          {d.slots.length === 0 ? (
            <Empty title="No weekly slots">
              <Link to="/timetable?tab=slots" className="text-brand-700 hover:underline">
                Add slots in the timetable
              </Link>
            </Empty>
          ) : (
            <Card className="divide-y divide-slate-100">
              {d.slots.map((s) => (
                <div key={s.id} className="px-4 py-2.5 text-sm">
                  <span className="inline-block w-24 font-medium text-slate-800">{DAYS[s.dayOfWeek]}</span>
                  <span className="text-slate-600">
                    {s.startTime}–{s.endTime}
                  </span>{" "}
                  ·{" "}
                  <Link to={`/classes/${s.class.id}`} className="text-brand-700 hover:underline">
                    {s.class.name}
                  </Link>
                  <span className="text-slate-500">
                    {s.class.school && ` · ${s.class.school.name}`}
                    {s.location && ` · ${s.location}`}
                  </span>
                </div>
              ))}
            </Card>
          )}
          <h2 className="mb-2 mt-6 font-semibold text-slate-900">Schools</h2>
          {d.schools.length === 0 ? (
            <p className="text-sm text-slate-500">Not teaching at any school yet.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {d.schools.map((s) => (
                <Link key={s.id} to={`/schools/${s.id}`} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm hover:border-brand-300">
                  <SchoolIcon className="h-3.5 w-3.5 text-slate-400" /> {s.name}
                </Link>
              ))}
            </div>
          )}
        </section>
        <section>
          <h2 className="mb-2 font-semibold text-slate-900">Classes this term</h2>
          <ClassRows classes={current} empty="No classes in the current term." />
          {past.length > 0 && (
            <>
              <h2 className="mb-2 mt-6 font-semibold text-slate-900">Classes in other terms</h2>
              <ClassRows classes={past} empty="" />
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ClassRows({ classes, empty }: { classes: StaffDetail["classes"]; empty: string }) {
  if (!classes.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <Card className="divide-y divide-slate-100">
      {classes.map((c) => (
        <Link key={c.id} to={`/classes/${c.id}`} className="block px-4 py-2.5 text-sm hover:bg-slate-50">
          <div className="flex items-center gap-2 font-medium text-slate-900">
            {c.name} {c.role === "assistant" && <Badge tone="blue">Assistant</Badge>}
          </div>
          <div className="text-slate-500">
            {c.school?.name ?? "No school"} · {c.level.name} · {termLabel(c.term)} · {c._count.enrollments} students
          </div>
        </Link>
      ))}
    </Card>
  );
}
