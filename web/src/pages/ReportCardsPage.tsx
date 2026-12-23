import { Printer } from "lucide-react";
import { useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { fmtDate, fullName, ordinal, pct, score, termLabel, type ClassResults, type ResultRow, type Settings } from "../lib/api";
import { useApi } from "../lib/hooks";
import { SchoolLogo } from "../components/SchoolLogo";
import { Button, ErrorBox, Loading } from "../components/ui";

/** Printable report cards: one A4 page per student. ?student=<id> prints just one. */
export default function ReportCardsPage() {
  const { classId } = useParams();
  const [params] = useSearchParams();
  const only = params.get("student");
  const results = useApi<ClassResults>(["results", classId], `/classes/${classId}/results`);
  const settings = useApi<Settings>(["settings"], "/settings");

  const className = results.data?.classInfo.name;
  // Also the suggested file name when saving as PDF.
  useEffect(() => {
    if (className) document.title = `${className} report cards`;
  }, [className]);

  if (results.isLoading || settings.isLoading) return <Loading />;
  if (results.error || settings.error || !results.data || !settings.data) return <ErrorBox error={results.error ?? settings.error} />;

  const r = results.data;
  const rows = only ? r.rows.filter((x) => x.student.id === only) : r.rows;
  const draft = r.classInfo.resultsStatus !== "PUBLISHED";

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3 print:hidden">
        <div className="text-sm text-slate-600">
          {rows.length} report card{rows.length === 1 ? "" : "s"} · {r.classInfo.name}
          {draft && <span className="ml-2 font-medium text-amber-700">Draft — results not yet published</span>}
        </div>
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print / save as PDF
        </Button>
      </div>
      <div className="mx-auto max-w-[210mm] space-y-6 py-6 print:space-y-0 print:py-0">
        {rows.map((row) => (
          <ReportCard key={row.student.id} row={row} r={r} s={settings.data!} draft={draft} />
        ))}
      </div>
      <style>{`@media print { @page { size: A4; margin: 12mm; } .report-card { break-after: page; box-shadow: none !important; } }`}</style>
    </div>
  );
}

function ReportCard({ row, r, s, draft }: { row: ResultRow; r: ClassResults; s: Settings; draft: boolean }) {
  const info = r.classInfo;
  const cell = "border border-slate-300 px-2 py-1";
  return (
    <section className="report-card relative bg-white p-8 text-[13px] leading-snug text-slate-900 shadow print:p-0">
      {draft && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rotate-[-30deg] text-7xl font-bold text-slate-200/80">DRAFT</span>
        </div>
      )}
      <header className="flex items-center gap-4 border-b-2 border-brand-500 pb-3">
        {info.school && <SchoolLogo id={info.school.id} className="h-20 w-20" />}
        <div className="flex-1">
          <h1 className="text-xl font-bold">{info.school?.name ?? s.settings.schoolName}</h1>
          <p className="text-slate-600">{info.school ? `Programme delivered by ${s.settings.schoolName}` : s.settings.schoolAddress}</p>
        </div>
        <div className="text-right">
          <div className="text-lg font-semibold text-brand-700">Student Report</div>
          <div className="text-slate-600">{termLabel(info.term)}</div>
        </div>
        <img src="/logo-mark.webp" alt="" className="h-14 w-14 object-contain" />
      </header>

      <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-1">
        <Info k="Student" v={fullName(row.student)} />
        <Info k="Admission no." v={row.student.admissionNo ?? "—"} />
        <Info k="Programme" v={`${info.level.program.name} — ${info.level.name}`} />
        <Info k="Class" v={info.name} />
        <Info k="Instructor" v={info.instructor?.name ?? "—"} />
        <Info k="Attendance" v={pct(row.attendanceRate)} />
      </div>

      <h2 className="mb-1 mt-5 font-semibold">Assessments</h2>
      <table className="w-full border-collapse">
        <thead className="bg-slate-50 text-left">
          <tr>
            <th className={cell}>Assessment</th>
            <th className={cell}>Category</th>
            <th className={`${cell} text-right`}>Score</th>
            <th className={`${cell} text-right`}>%</th>
            <th className={cell}>Comment</th>
          </tr>
        </thead>
        <tbody>
          {row.assessments.map((a) => (
            <tr key={a.id}>
              <td className={cell}>{a.title}</td>
              <td className={cell}>{a.category ?? "—"}</td>
              <td className={`${cell} text-right tabular-nums`}>{a.score === null ? "—" : `${a.score} / ${a.maxScore}`}</td>
              <td className={`${cell} text-right tabular-nums`}>{a.percent === null ? "—" : score(Math.round(a.percent * 10) / 10)}</td>
              <td className={cell}>{a.comment}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-5 grid grid-cols-[1fr_auto] gap-6">
        <div>
          <h2 className="mb-1 font-semibold">Summary</h2>
          <table className="w-full border-collapse">
            <tbody>
              {row.categories.map((c) => (
                <tr key={c.id}>
                  <td className={cell}>
                    {c.name} <span className="text-slate-500">({c.weight}%)</span>
                  </td>
                  <td className={`${cell} w-24 text-right tabular-nums`}>{score(c.score)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className={cell}>Final score</td>
                <td className={`${cell} text-right tabular-nums`}>{score(row.finalScore)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="flex min-w-[9rem] flex-col items-center justify-center rounded-lg border-2 border-brand-500 px-6 py-3 text-center">
          <div className="text-xs uppercase tracking-wide text-slate-500">Grade</div>
          {row.incomplete ? (
            <>
              <div className="text-xl font-bold text-slate-700">Incomplete</div>
              <div className="max-w-[9rem] text-xs text-slate-600">Some assessments have not been marked yet</div>
            </>
          ) : (
            <>
              <div className="text-4xl font-bold text-brand-700">{row.grade ?? "—"}</div>
              <div className="text-slate-600">{row.gradeRemark}</div>
            </>
          )}
          {s.settings.showPositions && row.position && (
            <div className="mt-1 text-xs text-slate-500">
              Position {ordinal(row.position)} of {row.classSize}
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 space-y-3">
        <Remark title="Instructor's remark" text={row.instructorRemark} />
        <Remark title="Head of centre's remark" text={row.adminRemark} />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-8 text-slate-600">
        <div className="border-t border-slate-400 pt-1">Instructor's signature</div>
        <div className="border-t border-slate-400 pt-1">Head of centre's signature</div>
      </div>

      <footer className="mt-5 border-t border-slate-200 pt-2 text-xs text-slate-500">
        <div>
          Grading:{" "}
          {s.bands
            .slice()
            .sort((a, b) => b.minScore - a.minScore)
            .map((b) => `${b.grade} ${b.minScore}%+${b.remark ? ` (${b.remark})` : ""}`)
            .join(" · ")}
        </div>
        {s.settings.reportFootnote && <div className="mt-1 whitespace-pre-wrap">{s.settings.reportFootnote}</div>}
        <div className="mt-1">
          {info.publishedAt ? `Published ${fmtDate(info.publishedAt)}` : `Printed ${fmtDate(new Date().toISOString())} (draft)`}
        </div>
      </footer>
    </section>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <span className="w-28 shrink-0 text-slate-500">{k}</span>
      <span className="font-medium">{v}</span>
    </div>
  );
}

function Remark({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <div className="font-semibold">{title}</div>
      <div className="min-h-[2.5rem] rounded border border-slate-300 px-2 py-1">{text}</div>
    </div>
  );
}
