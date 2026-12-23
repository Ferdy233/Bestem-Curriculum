import { Lock, Plus, Star, Unlock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, fmtDate, toDateInput, type Term } from "../lib/api";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader } from "../components/ui";

const keys = [["terms"], ["dashboard"], ["classes"], ["class"]];

export default function TermsPage() {
  const { data, isLoading, error } = useApi<Term[]>(["terms"], "/terms");
  const [editing, setEditing] = useState<Term | "new" | null>(null);
  const makeCurrent = useMut((id: string) => api(`/terms/${id}/make-current`, { body: {} }), keys);
  const close = useMut((id: string) => api(`/terms/${id}/close`, { body: {} }), keys);
  const reopen = useMut((id: string) => api(`/terms/${id}/reopen`, { body: {} }), keys);
  const remove = useMut((id: string) => api(`/terms/${id}`, { method: "DELETE" }), keys);

  return (
    <>
      <PageHeader
        title="Terms"
        subtitle="Every class belongs to a term. Closing a term locks its classes' attendance, grades and results."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> New term
          </Button>
        }
      />
      <ErrorBox error={makeCurrent.error ?? close.error ?? reopen.error ?? remove.error} />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No terms yet">Create your first term, e.g. “Term 1 · 2026/2027”.</Empty>
      ) : (
        <Card className="mt-2 divide-y divide-slate-100">
          {data!.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{t.name}</span>
                  <span className="text-slate-500">· {t.academicYear}</span>
                  {t.isCurrent && <Badge tone="blue">Current</Badge>}
                  {t.status === "CLOSED" ? <Badge tone="red">Closed</Badge> : <Badge tone="green">Open</Badge>}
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
                {t.status === "OPEN" ? (
                  <ConfirmDelete variant="secondary" icon={<Lock className="h-3.5 w-3.5" />} label="Close term" loading={close.isPending && close.variables === t.id} onConfirm={() => close.mutate(t.id)} />
                ) : (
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
            <Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Term 1" />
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
