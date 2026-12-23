import { AlertTriangle, Check, Download, FileText, Send, ShieldCheck, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError, api, fmtDate, fullName, ordinal, pct, resultsStatusLabel, resultsStatusTone, score, type ClassDetail, type ClassResults } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv } from "../lib/csv";
import { useApi, useMut } from "../lib/hooks";
import { useUnsaved } from "../lib/unsaved";
import { LockNote } from "./LockNote";
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, Modal } from "./ui";

export function ResultsTab({ cls }: { cls: ClassDetail }) {
  const { isAdmin } = useAuth();
  const { data, isLoading, error } = useApi<ClassResults>(["results", cls.id], `/classes/${cls.id}/results`);
  const keys = [["results", cls.id], ["class", cls.id], ["classes"], ["dashboard"], ["term-results"], ["student"]];

  const [confirm, setConfirm] = useState<{ action: "submit" | "publish"; message: string } | null>(null);
  const action = useMut(
    (v: { action: "submit" | "publish" | "return"; allowMissing?: boolean }) =>
      api(`/classes/${cls.id}/results/${v.action}`, { body: { allowMissing: v.allowMissing } }),
    keys,
    () => setConfirm(null),
  );
  const run = async (a: "submit" | "publish" | "return", allowMissing = false) => {
    // Remarks still being typed belong to these results: save them first, and stop if that fails.
    if (dirty && !data?.lockReason) {
      try {
        await saveRemarks.mutateAsync();
      } catch {
        return; // shown under the table
      }
    }
    action.mutate(
      { action: a, allowMissing },
      {
        onError: (e) => {
          if (e instanceof ApiError && e.code === "MISSING_GRADES" && a !== "return") setConfirm({ action: a, message: e.message });
        },
      },
    );
  };

  // Remarks are edited locally then saved together.
  const [remarks, setRemarks] = useState<Record<string, { instructorRemark: string; adminRemark: string }>>({});
  const [savedRemarks, setSavedRemarks] = useState(false);
  useEffect(() => {
    if (data) setRemarks(Object.fromEntries(data.rows.map((r) => [r.student.id, { instructorRemark: r.instructorRemark, adminRemark: r.adminRemark }])));
  }, [data]);
  const saveRemarks = useMut(
    () =>
      api(`/classes/${cls.id}/results/remarks`, {
        method: "PUT",
        body: { remarks: Object.entries(remarks).map(([studentId, r]) => ({ studentId, ...r })) },
      }),
    [["results", cls.id], ["term-results"]],
    () => setSavedRemarks(true),
  );

  const dirty = !!data?.rows.some(
    (r) =>
      remarks[r.student.id] && (remarks[r.student.id].instructorRemark !== r.instructorRemark || remarks[r.student.id].adminRemark !== r.adminRemark),
  );
  useUnsaved(dirty && !data?.lockReason);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorBox error={error} />;

  const status = data.classInfo.resultsStatus;
  const locked = !!data.lockReason;
  const termClosed = data.classInfo.term?.status === "CLOSED";
  const setRemark = (id: string, k: "instructorRemark" | "adminRemark", v: string) => {
    setSavedRemarks(false);
    setRemarks((r) => ({ ...r, [id]: { ...r[id], [k]: v } }));
  };

  const exportCsv = () =>
    downloadCsv(
      `${data.classInfo.name} results.csv`,
      [
        "Admission no",
        "Student",
        ...data.groups.map((g) => `${g.name} (${g.weight}%)`),
        "Final %",
        "Grade",
        "Position",
        "Attendance",
        "Instructor remark",
        "Head's remark",
      ],
      data.rows.map((r) => [
        r.student.admissionNo,
        fullName(r.student),
        ...r.categories.map((c) => c.score),
        r.finalScore,
        r.incomplete ? "Incomplete" : r.grade,
        r.position ? `${r.position} of ${r.classSize}` : "",
        r.attendanceRate === null ? "" : Math.round(r.attendanceRate * 100) + "%",
        r.instructorRemark,
        r.adminRemark,
      ]),
    );

  return (
    <div className="space-y-4">
      {/* Workflow status & actions */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={resultsStatusTone[status]}>{resultsStatusLabel[status]}</Badge>
          {status === "SUBMITTED" && data.classInfo.submittedAt && <span className="text-slate-500">Submitted {fmtDate(data.classInfo.submittedAt)}</span>}
          {status === "PUBLISHED" && data.classInfo.publishedAt && (
            <span className="text-slate-500">Published {fmtDate(data.classInfo.publishedAt)} · figures are frozen</span>
          )}
          {data.classAverage !== null && <span className="text-slate-500">Class average {score(data.classAverage)}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={exportCsv} disabled={data.rows.length === 0}>
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          <a href={`/report-cards/${cls.id}`} target="_blank" rel="noreferrer">
            <Button variant="secondary" size="sm" disabled={data.rows.length === 0}>
              <FileText className="h-3.5 w-3.5" /> Report cards
            </Button>
          </a>
          {status === "DRAFT" && !termClosed && cls.myRole !== "assistant" && (
            <Button size="sm" loading={action.isPending && action.variables?.action === "submit"} onClick={() => run("submit")}>
              <Send className="h-3.5 w-3.5" /> Submit for approval
            </Button>
          )}
          {isAdmin && status !== "PUBLISHED" && !termClosed && (
            <Button size="sm" loading={action.isPending && action.variables?.action === "publish"} onClick={() => run("publish")}>
              <ShieldCheck className="h-3.5 w-3.5" /> Approve & publish
            </Button>
          )}
          {isAdmin && status === "SUBMITTED" && !termClosed && (
            <Button variant="secondary" size="sm" loading={action.isPending && action.variables?.action === "return"} onClick={() => run("return")}>
              <Undo2 className="h-3.5 w-3.5" /> Return to draft
            </Button>
          )}
        </div>
      </Card>
      {!(action.error instanceof ApiError && action.error.code === "MISSING_GRADES") && <ErrorBox error={action.error} />}
      {data.lockReason && (
        <LockNote cls={cls} reason={data.lockReason} />
      )}
      {data.uncountedAssessments > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {data.uncountedAssessments} assessment(s) have no category and don't count towards results. Give them a category on the Assessments tab.
        </div>
      )}

      {data.rows.length === 0 ? (
        <Empty title="No students enrolled" />
      ) : data.assessmentCount === 0 ? (
        <Empty title="No assessments yet">Add assessments and enter grades on the “Assessments & grades” tab. Results are worked out from them.</Empty>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Student</th>
                {data.groups.map((g) => (
                  <th key={g.id} className="px-3 py-2 text-right font-medium">
                    {g.name}
                    <span className="block font-normal">{g.weight}%</span>
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Final</th>
                <th className="px-3 py-2 font-medium">Grade</th>
                <th className="px-3 py-2 font-medium">Position</th>
                <th className="px-3 py-2 text-right font-medium">Attendance</th>
                <th className="min-w-[14rem] px-3 py-2 font-medium">Instructor's remark</th>
                {isAdmin && <th className="min-w-[14rem] px-3 py-2 font-medium">Head's remark</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.student.id} className="align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-800">{fullName(r.student)}</div>
                    <div className="text-xs text-slate-400">{r.student.admissionNo}</div>
                    {r.missing > 0 && (
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-amber-700">
                        <AlertTriangle className="h-3 w-3" /> {r.missing} ungraded
                      </div>
                    )}
                  </td>
                  {r.categories.map((c) => (
                    <td key={c.id} className="px-3 py-2 text-right tabular-nums text-slate-700">
                      {score(c.score)}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{score(r.finalScore)}</td>
                  <td className="px-3 py-2">
                    {r.incomplete ? (
                      <Badge tone="amber">Incomplete</Badge>
                    ) : r.grade ? (
                      <span title={r.gradeRemark ?? ""} className="font-semibold">
                        {r.grade}
                      </span>
                    ) : (
                      "—"
                    )}
                    {r.gradeRemark && <div className="text-xs text-slate-500">{r.gradeRemark}</div>}
                  </td>
                  <td className="px-3 py-2 text-slate-700">{r.position ? `${ordinal(r.position)} of ${r.classSize}` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">{pct(r.attendanceRate)}</td>
                  <td className="px-3 py-2">
                    <Input
                      className="py-1"
                      disabled={locked}
                      value={remarks[r.student.id]?.instructorRemark ?? ""}
                      onChange={(e) => setRemark(r.student.id, "instructorRemark", e.target.value)}
                      placeholder={locked ? "" : "e.g. Shows great curiosity in experiments"}
                      aria-label={`Instructor's remark for ${fullName(r.student)}`}
                    />
                  </td>
                  {isAdmin && (
                    <td className="px-3 py-2">
                      <Input
                        className="py-1"
                        disabled={locked}
                        value={remarks[r.student.id]?.adminRemark ?? ""}
                        onChange={(e) => setRemark(r.student.id, "adminRemark", e.target.value)}
                        aria-label={`Head's remark for ${fullName(r.student)}`}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!locked && (
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-4 py-3">
              <ErrorBox error={saveRemarks.error} />
              {savedRemarks && !dirty && (
                <span className="flex items-center gap-1 text-sm text-emerald-600">
                  <Check className="h-4 w-4" /> Saved
                </span>
              )}
              <Button size="sm" disabled={!dirty} loading={saveRemarks.isPending} onClick={() => saveRemarks.mutate()}>
                Save remarks
              </Button>
            </div>
          )}
        </Card>
      )}

      <details className="text-sm text-slate-500">
        <summary className="cursor-pointer select-none font-medium text-slate-600">How results are calculated</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Each grade is turned into a percentage of that assessment's maximum.</li>
          <li>A category score is the average percentage across that category's assessments.</li>
          <li>The final score is the weighted average of category scores, using the weights in Grading & settings. Only categories this class used are counted.</li>
          <li>Ungraded assessments are left out and flagged; submitting or publishing asks you to confirm first.</li>
          <li>A student with nothing recorded in a whole category, such as a missed exam, is Incomplete: no final score, grade or position until it is marked. Enter 0 if a missed exam should count as zero.</li>
          <li>Students with equal final scores share a position. Attendance counts Present and Late as attended.</li>
          <li>Once published, the figures are frozen, so later changes to grades or settings don't alter them.</li>
        </ul>
      </details>

      {confirm && (
        <Modal open onClose={() => setConfirm(null)} title="Some grades are missing">
          <div className="space-y-4">
            <p className="text-sm text-slate-700">{confirm.message}</p>
            <p className="text-sm text-slate-500">You can go back and enter the missing grades, or continue anyway.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Go back
              </Button>
              <Button loading={action.isPending} onClick={() => run(confirm.action, true)}>
                {confirm.action === "submit" ? "Submit anyway" : "Publish anyway"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

