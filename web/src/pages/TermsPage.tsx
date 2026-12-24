import { Flag, Play, Plus, Star, Unlock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, fmtDate, TERM_NAMES, termLabel, toDateInput, type Term } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select } from "../components/ui";

const keys = [["terms"], ["dashboard"], ["classes"], ["class"], ["schools"], ["school"], ["term-results"]];
type Started = { name: string; academicYear: string; classes: number; students: number; finished: number; newYear: boolean };

export default function TermsPage() {
  const { data, isLoading, error } = useApi<Term[]>(["terms"], "/terms");
  const [editing, setEditing] = useState<Term | "new" | null>(null);
  const [reason, setReason] = useState("");
  const makeCurrent = useMut((id: string) => api(`/terms/${id}/make-current`, { body: { override: !!reason, reason } }), [...keys, ["open-issues"]]);
  const close = useMut((v: { id: string; override?: boolean; reason?: string }) => api(`/terms/${v.id}/close`, { body: v }), [...keys, ["open-issues"]]);
  const reopen = useMut((id: string) => api(`/terms/${id}/reopen`, { body: {} }), keys);
  const start = useMut(() => api<Started>("/terms/start-next", { body: { override: !!reason, reason } }), [...keys, ["open-issues"]]);
  const { data: open } = useApi<{ issues: { text: string; link: string }[] }>(["open-issues"], "/open-issues");
  const blocked = !!open?.issues.length;
  const current = data?.find((t) => t.isCurrent);
  const next = current && TERM_NAMES[(TERM_NAMES.indexOf(current.name) + 1) % 3];
  const remove = useMut((id: string) => api(`/terms/${id}`, { method: "DELETE" }), keys);

  return (
    <>
      <PageHeader
        title="Terms"
        subtitle="Every class belongs to a term. Ending a term locks its classes' attendance, grades and results."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> New term
          </Button>
        }
      />
      <ErrorBox error={start.error ?? makeCurrent.error ?? close.error ?? reopen.error ?? remove.error} />
      {start.data && (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {start.data.name} {start.data.academicYear} has started. {start.data.students} students in {start.data.classes} classes {start.data.newYear ? "moved up a class" : "were carried over"}.
          {start.data.finished > 0 && ` ${start.data.finished} students finished the last class.`} Check the term dates, then set each class's timetable.
        </p>
      )}
      {current && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <h2 className="font-semibold text-slate-900">{current.status === "OPEN" ? `${termLabel(current)} is running` : `${termLabel(current)} has ended`}</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              {current.status === "OPEN"
                ? `Settle every dispute, penalty, report and result, then end the term. Results are due by ${fmtDate(new Date(+new Date(current.endDate) - 7 * 864e5).toISOString())}.`
                : current.name === TERM_NAMES[2]
                  ? "Starting First Term begins a new school year. Every student moves up a class: Class 1 goes to Class 2, and so on."
                  : `Starting ${next} carries every class and its students over.`}
            </p>
          </div>
          {current.status === "OPEN" ? (
            <ConfirmDelete key="end" variant="primary" icon={<Flag className="h-3.5 w-3.5" />} label={`End ${current.name}`} loading={close.isPending} onConfirm={() => close.mutate({ id: current.id, override: blocked && !!reason, reason })} />
          ) : (
            <ConfirmDelete key="start" variant="primary" icon={<Play className="h-3.5 w-3.5" />} label={`Start ${next}`} loading={start.isPending} onConfirm={() => start.mutate()} />
          )}
        </Card>
      )}
      {current && blocked && (current.status === "OPEN" || !current.overrideReason) && (
        <Card className="mb-6 p-5">
          <h2 className="font-semibold text-slate-900">
            {open!.issues.length} open item(s) are holding {current.status === "OPEN" ? "the end of this term" : "the next term"}
          </h2>
          <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-sm">
            {open!.issues.map((i, n) => (
              <li key={n}>
                <Link className="text-brand-700 hover:underline" to={i.link}>
                  {i.text}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4">
            <Field label="Override: write why, then use the button above">
              <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
        </Card>
      )}
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No terms yet">Create your first term, e.g. “First Term · 2026/2027”.</Empty>
      ) : (
        <Card className="mt-2 divide-y divide-slate-100">
          {data!.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{t.name}</span>
                  <span className="text-slate-500">· {t.academicYear}</span>
                  {t.isCurrent && <Badge tone="blue">Current</Badge>}
                  {t.status === "CLOSED" ? <Badge tone="red">Ended</Badge> : <Badge tone="green">Open</Badge>}
                  {t.overrideReason && <span className="text-xs text-slate-500">Overridden by {t.overrideBy}: {t.overrideReason}</span>}
                </div>
                <div className="text-sm text-slate-500">
                  {fmtDate(t.startDate)} – {fmtDate(t.endDate)} ·{" "}
                  <Link className="text-brand-700 hover:underline" to={`/results?term=${t.id}`}>
                    {t._count?.classes ?? 0} classes
                  </Link>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!t.isCurrent && (
                  <ConfirmDelete variant="secondary" icon={<Star className="h-3.5 w-3.5" />} label="Make current" loading={makeCurrent.isPending && makeCurrent.variables === t.id} onConfirm={() => makeCurrent.mutate(t.id)} />
                )}
                {t.status === "CLOSED" && (
                  <ConfirmDelete variant="secondary" icon={<Unlock className="h-3.5 w-3.5" />} label="Reopen" loading={reopen.isPending && reopen.variables === t.id} onConfirm={() => reopen.mutate(t.id)} />
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                  Edit
                </Button>
                {!t._count?.classes && <ConfirmDelete onConfirm={() => remove.mutate(t.id)} />}
              </div>
            </div>
          ))}
        </Card>
      )}
      {editing && <TermFormModal term={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function TermFormModal({ term, onClose }: { term?: Term; onClose: () => void }) {
  const y = new Date().getFullYear();
  const [f, setF] = useState({
    name: term?.name ?? "",
    academicYear: term?.academicYear ?? `${y}/${y + 1}`,
    startDate: toDateInput(term?.startDate),
    endDate: toDateInput(term?.endDate),
  });
  const save = useMut(() => (term ? api(`/terms/${term.id}`, { method: "PATCH", body: f }) : api("/terms", { body: f })), keys, onClose);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal open onClose={onClose} title={term ? "Edit term" : "New term"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name">
            <Select required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })}>
              <option value="">Choose a term…</option>
              {[...new Set([...TERM_NAMES, ...(term ? [term.name] : [])])].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
          <Field label="Academic year">
            <Input required value={f.academicYear} onChange={(e) => setF({ ...f, academicYear: e.target.value })} />
          </Field>
          <Field label="Starts">
            <Input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
          </Field>
          <Field label="Ends">
            <Input type="date" required value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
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
    </Modal>
  );
}
