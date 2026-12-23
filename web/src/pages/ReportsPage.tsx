import { AlertTriangle, Bell, Check, FileText, MessageSquare } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  api,
  fmtDate,
  fmtDay,
  reportStatusLabel,
  reportStatusTone,
  timeRange,
  type ReportSession,
  type ReportStatus,
  type School,
  type SessionReport,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, Tabs, Textarea } from "../components/ui";

type Due = {
  missing: ReportSession[];
  sentBack: (Omit<SessionReport, "author" | "session"> & { session: ReportSession })[];
  today: string;
};
type AdminTab = "review" | "overdue" | "changes" | "approved";
const keys = [["reports"], ["report"], ["dashboard"], ["timetable"], ["staff"]];

const sessionLine = (s: ReportSession) =>
  [fmtDay(s.date, { weekday: "short", day: "numeric", month: "short" }), timeRange(s), s.class.school?.name].filter(Boolean).join(" · ");

export default function ReportsPage() {
  const { isAdmin } = useAuth();
  return isAdmin ? <AdminReports /> : <InstructorReports />;
}

// ====================== Instructor ======================

function InstructorReports() {
  const due = useApi<Due>(["reports", "due"], "/reports/due");
  const history = useApi<SessionReport[]>(["reports", "mine"], "/reports");
  return (
    <>
      <PageHeader title="My session reports" subtitle="Write one report after each session: what you taught, how it went, and attendance." />
      {due.isLoading ? (
        <Loading />
      ) : due.error ? (
        <ErrorBox error={due.error} />
      ) : (
        <div className="space-y-6">
          {due.data!.sentBack.length > 0 && (
            <section>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-red-700">
                <AlertTriangle className="h-4 w-4" /> Sent back for changes
              </h2>
              <Card className="divide-y divide-slate-100">
                {due.data!.sentBack.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{r.session.class.name}</div>
                      <div className="text-slate-500">{sessionLine(r.session)}</div>
                      <div className="mt-1 text-slate-700">
                        <MessageSquare className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                        {r.reviewedBy?.name ?? "Admin"}: {r.reviewComment}
                      </div>
                    </div>
                    <Link to={`/reports/session/${r.sessionId}`}>
                      <Button size="sm">Update report</Button>
                    </Link>
                  </div>
                ))}
              </Card>
            </section>
          )}
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Reports to write</h2>
            {due.data!.missing.length === 0 ? (
              <Empty title="You're all caught up">There are no sessions waiting for a report.</Empty>
            ) : (
              <Card className="divide-y divide-slate-100">
                {due.data!.missing.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-900">
                        {s.class.name} {s.date.slice(0, 10) === due.data!.today ? <Badge tone="blue">Today</Badge> : <Badge tone="amber">Overdue</Badge>}
                      </div>
                      <div className="text-slate-500">{sessionLine(s)}</div>
                    </div>
                    <Link to={`/reports/session/${s.id}`}>
                      <Button size="sm">
                        <FileText className="h-3.5 w-3.5" /> Write report
                      </Button>
                    </Link>
                  </div>
                ))}
              </Card>
            )}
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Submitted reports</h2>
            {history.isLoading ? <Loading /> : <ReportList reports={(history.data ?? []).filter((r) => r.status !== "CHANGES_REQUESTED")} />}
          </section>
        </div>
      )}
    </>
  );
}

// ====================== Admin ======================

function AdminReports() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as AdminTab) || "review";
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const schools = useApi<School[]>(["schools"], "/schools");
  const staff = useApi<{ id: string; name: string }[]>(["instructors"], "/instructors");
  const statusFor: Record<Exclude<AdminTab, "overdue">, ReportStatus> = { review: "SUBMITTED", changes: "CHANGES_REQUESTED", approved: "APPROVED" };

  const qs = new URLSearchParams();
  if (params.get("school")) qs.set("schoolId", params.get("school")!);
  if (params.get("instructor")) qs.set("instructorId", params.get("instructor")!);
  if (tab !== "overdue") qs.set("status", statusFor[tab]);
  const reports = useApi<SessionReport[]>(["reports", "list", qs.toString()], tab === "overdue" ? null : `/reports?${qs}`);
  const dueQs = params.get("instructor") ? `?instructorId=${params.get("instructor")}` : "";
  const due = useApi<Due>(["reports", "due", dueQs], `/reports/due${dueQs}`);
  const overdue = (due.data?.missing ?? []).filter((s) => !params.get("school") || s.class.school?.id === params.get("school"));

  return (
    <>
      <PageHeader title="Session reports" subtitle="Instructors report on every session. Review them here, and chase missing ones." />
      <Tabs<AdminTab>
        value={tab}
        onChange={(t) => set("tab", t === "review" ? "" : t)}
        tabs={[
          { id: "review", label: "To review" },
          { id: "overdue", label: `Missing${due.data ? ` (${overdue.length})` : ""}` },
          { id: "changes", label: "Sent back" },
          { id: "approved", label: "Approved" },
        ]}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select className="w-48" value={params.get("school") ?? ""} onChange={(e) => set("school", e.target.value)} aria-label="School">
          <option value="">All schools</option>
          {(schools.data ?? []).map((s) => (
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
      </div>
      {tab === "overdue" ? (
        due.isLoading ? <Loading /> : due.error ? <ErrorBox error={due.error} /> : <MissingList sessions={overdue} today={due.data!.today} />
      ) : reports.isLoading ? (
        <Loading />
      ) : reports.error ? (
        <ErrorBox error={reports.error} />
      ) : (
        <ReportList reports={reports.data!} reviewable={tab === "review"} />
      )}
    </>
  );
}

function MissingList({ sessions, today }: { sessions: ReportSession[]; today: string }) {
  if (!sessions.length) return <Empty title="Nothing missing">Every session up to today has a report.</Empty>;
  // Group by instructor so admins can send one reminder each.
  const groups = sessions.reduce<Record<string, { name: string; id: string | null; items: ReportSession[] }>>((acc, s) => {
    const k = s.instructor?.id ?? "none";
    (acc[k] ??= { name: s.instructor?.name ?? "No instructor assigned", id: s.instructor?.id ?? null, items: [] }).items.push(s);
    return acc;
  }, {});
  return (
    <div className="space-y-4">
      {Object.values(groups).map((g) => (
        <Card key={g.id ?? "none"}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="font-medium text-slate-900">
              {g.id ? (
                <Link to={`/staff/${g.id}`} className="hover:underline">
                  {g.name}
                </Link>
              ) : (
                g.name
              )}{" "}
              <span className="text-sm font-normal text-slate-500">
                · {g.items.length} report{g.items.length === 1 ? "" : "s"} missing
              </span>
            </div>
            {g.id && <RemindButton instructorId={g.id} />}
          </div>
          <div className="divide-y divide-slate-100">
            {g.items.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <div>
                  <span className="font-medium text-slate-800">{s.class.name}</span> <span className="text-slate-500">· {sessionLine(s)}</span>{" "}
                  {s.date.slice(0, 10) === today && <Badge tone="blue">Today</Badge>}
                </div>
                <Link to={`/reports/session/${s.id}`} className="text-sm text-brand-700 hover:underline">
                  Open
                </Link>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

export function RemindButton({ instructorId, label = "Send reminder" }: { instructorId: string; label?: string }) {
  const remind = useMut(() => api<{ result: "SENT" | "FAILED" | "LOGGED" | "DUPLICATE" | "SKIPPED"; outstanding: number }>(`/instructors/${instructorId}/remind`, { body: {} }), [["email-log"]]);
  if (remind.data?.result === "SENT") return <span className="text-sm text-emerald-700">Reminder sent ✓</span>;
  if (remind.data)
    return <span className="text-sm text-red-700">{remind.data.result === "LOGGED" ? "Not sent: email isn't set up yet" : "Not sent: the email failed"}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      {remind.error && <span className="text-xs text-red-600">{remind.error.message}</span>}
      <Button variant="secondary" size="sm" loading={remind.isPending} onClick={() => remind.mutate()}>
        <Bell className="h-3.5 w-3.5" /> {label}
      </Button>
    </span>
  );
}

function ReportList({ reports, reviewable }: { reports: SessionReport[]; reviewable?: boolean }) {
  const { isAdmin } = useAuth();
  const [reviewing, setReviewing] = useState<SessionReport | null>(null);
  if (!reports.length) return <Empty title="No reports here">{reviewable ? "New reports will appear here for you to review." : null}</Empty>;
  return (
    <>
      <div className="space-y-3">
        {reports.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/reports/session/${r.sessionId}`} className="font-semibold text-slate-900 hover:underline">
                    {r.session.class.name}
                  </Link>
                  <Badge tone={reportStatusTone[r.status]}>{reportStatusLabel[r.status]}</Badge>
                </div>
                <div className="text-sm text-slate-500">
                  {sessionLine(r.session)}
                  {isAdmin && ` · ${r.author?.name ?? r.session.instructor?.name ?? ""}`}
                  {r.session._count && ` · ${r.session._count.attendance} present`}
                </div>
              </div>
              {isAdmin && (
                <div className="flex gap-2">
                  {r.status !== "APPROVED" && (
                    <Button size="sm" onClick={() => setReviewing(r)}>
                      Review
                    </Button>
                  )}
                </div>
              )}
            </div>
            {r.session.lesson && (
              <p className="mt-2 text-sm text-slate-600">
                <span className="font-medium">Lesson:</span> {r.session.lesson.module.name} › {r.session.lesson.title}
              </p>
            )}
            <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-slate-800">{r.summary}</p>
            {r.reviewComment && (
              <p className="mt-2 text-sm text-slate-600">
                <MessageSquare className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                {r.reviewedBy?.name}: {r.reviewComment}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-400">
              Submitted {fmtDate(r.submittedAt)}
              {r.reviewedAt && ` · reviewed ${fmtDate(r.reviewedAt)}`}
            </p>
          </Card>
        ))}
      </div>
      {reviewing && <ReviewModal report={reviewing} onClose={() => setReviewing(null)} />}
    </>
  );
}

export function ReviewModal({ report: r, onClose }: { report: Pick<SessionReport, "id" | "summary" | "challenges" | "nextSteps"> & { title: string } | SessionReport; onClose: () => void }) {
  const [comment, setComment] = useState("");
  const review = useMut((action: "approve" | "request_changes") => api(`/reports/${r.id}/review`, { body: { action, comment } }), keys, onClose);
  const title = "title" in r ? r.title : `${r.session.class.name} · ${sessionLine(r.session)}`;
  return (
    <Modal open onClose={onClose} title="Review report">
      <div className="space-y-4 text-sm">
        <p className="font-medium text-slate-900">{title}</p>
        <div className="space-y-2 rounded-md bg-slate-50 p-3 text-slate-800">
          <p className="whitespace-pre-line">{r.summary}</p>
          {r.challenges && (
            <p className="whitespace-pre-line">
              <span className="font-medium">Challenges:</span> {r.challenges}
            </p>
          )}
          {r.nextSteps && (
            <p className="whitespace-pre-line">
              <span className="font-medium">Next steps:</span> {r.nextSteps}
            </p>
          )}
        </div>
        <ErrorBox error={review.error} />
        <Field label="Comment" hint="Needed when sending back. The instructor gets it by email.">
          <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" loading={review.isPending && review.variables === "request_changes"} onClick={() => review.mutate("request_changes")}>
            Send back for changes
          </Button>
          <Button loading={review.isPending && review.variables === "approve"} onClick={() => review.mutate("approve")}>
            <Check className="h-4 w-4" /> Approve
          </Button>
        </div>
      </div>
    </Modal>
  );
}
