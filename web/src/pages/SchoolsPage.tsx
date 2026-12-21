import { MapPin, Phone, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type School } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Textarea } from "../components/ui";

export default function SchoolsPage() {
  const { isAdmin } = useAuth();
  const { data, isLoading, error } = useApi<School[]>(["schools"], "/schools");
  const [creating, setCreating] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const list = (data ?? []).filter((s) => showInactive || s.active);

  return (
    <>
      <PageHeader
        title="Schools"
        subtitle={isAdmin ? "Partner schools and centres where BeSTEM classes run." : "Schools where you teach, and all partner schools."}
        actions={
          isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> Add school
            </Button>
          )
        }
      />
      <label className="mb-4 flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive schools
      </label>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : list.length === 0 ? (
        <Empty title="No schools yet">{isAdmin && "Add the schools where BeSTEM runs classes."}</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => (
            <Link key={s.id} to={`/schools/${s.id}`}>
              <Card className="h-full p-5 transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">{s.name}</h2>
                  {!s.active && <Badge>Inactive</Badge>}
                </div>
                {s.area && (
                  <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
                    <MapPin className="h-3.5 w-3.5" /> {s.area}
                  </p>
                )}
                {s.contactName && (
                  <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
                    <Phone className="h-3.5 w-3.5" /> {s.contactName}
                    {s.contactPhone && ` · ${s.contactPhone}`}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  <Badge tone="blue">{s.currentClasses ?? 0} classes this term</Badge>
                  <Badge>{s.currentStudents ?? 0} students</Badge>
                  {isAdmin && <Badge>{s.instructorCount ?? 0} instructors</Badge>}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
      {creating && <SchoolFormModal onClose={() => setCreating(false)} />}
    </>
  );
}

export function SchoolFormModal({ school, onClose }: { school?: School; onClose: () => void }) {
  const [f, setF] = useState({
    name: school?.name ?? "",
    area: school?.area ?? "",
    address: school?.address ?? "",
    contactName: school?.contactName ?? "",
    contactPhone: school?.contactPhone ?? "",
    contactEmail: school?.contactEmail ?? "",
    notes: school?.notes ?? "",
    active: school?.active ?? true,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useMut(
    () => (school ? api(`/schools/${school.id}`, { method: "PATCH", body: f }) : api("/schools", { body: f })),
    [["schools"], ["school"]],
    onClose,
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal open onClose={onClose} title={school ? "Edit school" : "Add school"} wide>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="School name" className="sm:col-span-2">
            <Input required value={f.name} onChange={set("name")} placeholder="e.g. Achimota School" />
          </Field>
          <Field label="Area / town">
            <Input value={f.area} onChange={set("area")} placeholder="e.g. East Legon" />
          </Field>
          <Field label="Address">
            <Input value={f.address} onChange={set("address")} />
          </Field>
          <Field label="Contact person">
            <Input value={f.contactName} onChange={set("contactName")} placeholder="e.g. Head of Science" />
          </Field>
          <Field label="Contact phone">
            <Input type="tel" value={f.contactPhone} onChange={set("contactPhone")} />
          </Field>
          <Field label="Contact email" className="sm:col-span-2">
            <Input type="email" value={f.contactEmail} onChange={set("contactEmail")} />
          </Field>
        </div>
        <Field label="Notes" hint="Gate access, parking, lab availability, term dates…">
          <Textarea value={f.notes} onChange={set("notes")} />
        </Field>
        {school && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            Active partner school
          </label>
        )}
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
