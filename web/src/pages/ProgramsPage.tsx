import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type Program, type ProgramSummary } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Textarea } from "../components/ui";

export default function ProgramsPage() {
  const { isAdmin } = useAuth();
  const { data, isLoading, error } = useApi<ProgramSummary[]>(["programs"], "/programs");
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Curriculum"
        subtitle="Programs are split into levels, levels into modules, and modules into lessons."
        actions={
          isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> New program
            </Button>
          )
        }
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty title="No programs yet">{isAdmin && "Create your first program to start building the curriculum."}</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data!.map((p) => (
            <Link key={p.id} to={`/curriculum/${p.id}`}>
              <Card className="h-full p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold text-slate-900">{p.name}</h2>
                  {p.published ? <Badge tone="green">On website</Badge> : <Badge>Draft</Badge>}
                </div>
                {p.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{p.description}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  {p.levels.map((l) => (
                    <Badge key={l.id} tone="blue">
                      {l.name} · {l._count.modules} modules
                    </Badge>
                  ))}
                  {p.levels.length === 0 && <span className="text-sm text-slate-400">No levels yet</span>}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
      {creating && <ProgramFormModal open onClose={() => setCreating(false)} />}
    </>
  );
}

export function ProgramFormModal({ open, onClose, program }: { open: boolean; onClose: () => void; program?: Program }) {
  const navigate = useNavigate();
  const [name, setName] = useState(program?.name ?? "");
  const [description, setDescription] = useState(program?.description ?? "");
  const [published, setPublished] = useState(program?.published ?? false);

  const save = useMut(
    () =>
      program
        ? api<Program>(`/programs/${program.id}`, { method: "PATCH", body: { name, description, published } })
        : api<Program>("/programs", { body: { name, description, published } }),
    [["programs"], ["program"]],
    (p) => {
      onClose();
      if (!program) navigate(`/curriculum/${p.id}`);
    },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal open={open} onClose={onClose} title={program ? "Edit program" : "New program"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. STEM Learning Pathway" />
        </Field>
        <Field label="Description">
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          <span>
            <span className="font-medium text-slate-800">Show on the public website</span>
            <span className="block text-slate-500">Its levels and modules appear in the website's curriculum section.</span>
          </span>
        </label>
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
