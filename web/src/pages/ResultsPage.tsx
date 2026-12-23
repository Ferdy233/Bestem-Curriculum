import { CheckCircle2, Clock, FileText, PencilLine } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { fmtDate, resultsStatusLabel, resultsStatusTone, score, termLabel, type ResultsStatus, type Term } from "../lib/api";
import { useApi } from "../lib/hooks";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Select, Stat } from "../components/ui";

type Overview = {
  id: string;
  name: string;
  resultsStatus: ResultsStatus;
  submittedAt: string | null;
  publishedAt: string | null;
  instructor: { name: string } | null;
  level: { name: string; program: { name: string } };
  students: number;
  assessments: number;
  classAverage: number | null;
  missingGrades: number;
  remarksWritten: number;
};

export default function ResultsPage() {
  const terms = useApi<Term[]>(["terms"], "/terms");
  const [params, setParams] = useSearchParams();
  const termId = params.get("term") ?? terms.data?.find((t) => t.isCurrent)?.id ?? terms.data?.[0]?.id ?? null;
  const term = terms.data?.find((t) => t.id === termId);
  const { data, isLoading, error } = useApi<Overview[]>(["term-results", termId], termId ? `/terms/${termId}/results` : null);

  if (terms.isLoading) return <Loading />;
  if (terms.data?.length === 0) return <Empty title="No terms yet">Create a term under Terms first.</Empty>;

  const count = (s: ResultsStatus) => data?.filter((c) => c.resultsStatus === s).length ?? 0;

  return (
    <>
      <PageHeader
        title="Results"
        subtitle="Approve and publish each class's results, then close the term."
        actions={
          <Select value={termId ?? ""} onChange={(e) => setParams({ term: e.target.value })} className="w-auto min-w-[14rem]">
            {terms.data!.map((t) => (
              <option key={t.id} value={t.id}>
                {termLabel(t)}
                {t.isCurrent ? " (current)" : ""}
              </option>
            ))}
          </Select>
        }
      />
      {term?.status === "CLOSED" && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-700">This term is closed. All its results are final.</div>
      )}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Draft" value={data ? count("DRAFT") : "…"} icon={<PencilLine />} />
        <Stat label="Awaiting approval" value={data ? count("SUBMITTED") : "…"} icon={<Clock />} highlight={count("SUBMITTED") > 0} />
        <Stat label="Published" value={data ? count("PUBLISHED") : "…"} icon={<CheckCircle2 />} />
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No classes in this term" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Class</th>
                <th className="px-4 py-2 font-medium">Instructor</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Students</th>
                <th className="px-4 py-2 text-right font-medium">Assessments</th>
                <th className="px-4 py-2 font-medium">Readiness</th>
                <th className="px-4 py-2 text-right font-medium">Average</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data!.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5">
                    <Link to={`/classes/${c.id}?tab=results`} className="font-medium text-brand-700 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {c.level.program.name} · {c.level.name}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{c.instructor?.name ?? "—"}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={resultsStatusTone[c.resultsStatus]}>{resultsStatusLabel[c.resultsStatus]}</Badge>
                    {c.resultsStatus === "SUBMITTED" && c.submittedAt && <div className="text-xs text-slate-400">{fmtDate(c.submittedAt)}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.students}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.assessments}</td>
                  <td className="px-4 py-2.5 text-xs">
                    {c.assessments === 0 ? (
                      <span className="text-slate-400">No assessments</span>
                    ) : (
                      <>
                        <div className={c.missingGrades ? "text-amber-700" : "text-emerald-700"}>
                          {c.missingGrades ? `${c.missingGrades} grades missing` : "All graded"}
                        </div>
                        <div className="text-slate-500">
                          {c.remarksWritten}/{c.students} remarks
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{score(c.classAverage)}</td>
                  <td className="px-4 py-2.5 text-right">
                    {c.students > 0 && (
                      <a href={`/report-cards/${c.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline" title="Report cards">
                        <FileText className="h-4 w-4" />
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
