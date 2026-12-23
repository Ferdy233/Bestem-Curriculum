import { Lock, LockOpen } from "lucide-react";
import { api, type ClassDetail } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useMut } from "../lib/hooks";
import { ConfirmDelete, ErrorBox } from "./ui";

/** Says why a class's records are locked, and lets an admin unlock them on the spot. */
export function LockNote({ cls, reason }: { cls: ClassDetail; reason: string }) {
  const { isAdmin } = useAuth();
  const closed = cls.term?.status === "CLOSED";
  const unlock = useMut(
    () => api(closed ? `/terms/${cls.term!.id}/reopen` : `/classes/${cls.id}/results/return`, { method: "POST" }),
    [["class"], ["classes"], ["results"], ["terms"], ["dashboard"], ["term-results"], ["student"]],
  );
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <span className="flex min-w-0 flex-1 basis-64 items-start gap-2">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          {!isAdmin ? reason : closed ? "This term is closed. Reopening it unlocks every class in the term." : "These results are published. Unlock them to edit, then publish again."}
        </span>
        {isAdmin && <ConfirmDelete variant="secondary" icon={<LockOpen className="h-3.5 w-3.5" />} label={closed ? "Reopen term" : "Unlock to edit"} onConfirm={() => unlock.mutate()} loading={unlock.isPending} />}
      </div>
      <ErrorBox error={unlock.error} />
    </div>
  );
}
