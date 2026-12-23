import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type Role, type User } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select } from "../components/ui";

export default function UsersPage() {
  const { user: me } = useAuth();
  const { data, isLoading, error } = useApi<User[]>(["users"], "/users");
  const [editing, setEditing] = useState<User | "new" | null>(null);

  return (
    <>
      <PageHeader
        title="Instructors & staff"
        subtitle="Admins manage everything. Instructors add the classes they teach, follow the timetable and report on each session."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Add staff member
          </Button>
        }
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 font-medium">Role</th>
                <th className="px-4 py-2 font-medium">Classes</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data!.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-50"}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">
                    <Link to={`/staff/${u.id}`} className="text-brand-700 hover:underline">
                      {u.name}
                    </Link>{" "}
                    {u.id === me?.id && <span className="text-xs text-slate-400">(you)</span>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {u.email}
                    {u.phone && <span className="text-slate-400"> · {u.phone}</span>}
                    {u.emailReminders === false && <span className="ml-1 text-xs text-amber-700">(no reminders)</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={u.role === "ADMIN" ? "blue" : "slate"}>{u.role === "ADMIN" ? "Admin" : "Instructor"}</Badge>
                    {!u.active && <Badge tone="red">Deactivated</Badge>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{u._count?.classes ?? 0}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(u)}>
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <UserFormModal user={editing === "new" ? undefined : editing} isSelf={editing !== "new" && editing.id === me?.id} onClose={() => setEditing(null)} />}
    </>
  );
}

function UserFormModal({ user, isSelf, onClose }: { user?: User; isSelf: boolean; onClose: () => void }) {
  const [f, setF] = useState({
    name: user?.name ?? "",
    email: user?.email ?? "",
    phone: user?.phone ?? "",
    role: (user?.role ?? "INSTRUCTOR") as Role,
    password: "",
    active: user?.active ?? true,
    emailReminders: user?.emailReminders ?? true,
  });
  const save = useMut(
    () => (user ? api(`/users/${user.id}`, { method: "PATCH", body: f }) : api("/users", { body: f })),
    [["users"], ["instructors"], ["staff"]],
    onClose,
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal open onClose={onClose} title={user ? "Edit staff member" : "Add staff member"}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBox error={save.error} />
        <Field label="Full name">
          <Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Email (used to sign in)">
          <Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Phone">
          <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="e.g. 024 123 4567" />
        </Field>
        <Field label="Role">
          <Select value={f.role} disabled={isSelf} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            <option value="INSTRUCTOR">Instructor</option>
            <option value="ADMIN">Admin</option>
          </Select>
        </Field>
        <Field
          label={user ? "New password" : "Temporary password"}
          hint={user ? "Leave empty to keep the current password." : "At least 8 characters. Share it privately; they can change it under their account."}
        >
          <Input type="password" autoComplete="new-password" required={!user} minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.emailReminders} onChange={(e) => setF({ ...f, emailReminders: e.target.checked })} />
          Send timetable and report reminders by email
        </label>
        {user && !isSelf && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            Account active (unticking blocks sign-in but keeps their history)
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
