import { Flag } from "lucide-react";
import { useState } from "react";
import { api, type FlagTarget } from "../lib/api";
import { useMut } from "../lib/hooks";
import { Button, ErrorBox, Field, Modal, Textarea } from "./ui";

/** Tells the administrators about someone else's post, comment or message. */
export function Report({ target, id }: { target: FlagTarget; id: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const send = useMut(() => api("/community/flags", { body: { target, targetId: id, reason } }), [["community-me"], ["flags"]]);
  if (send.isSuccess) return <span role="status" className="text-xs text-slate-500">Reported</span>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Report this ${target.toLowerCase()}`} title="Report" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-700">
        <Flag className="h-4 w-4" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Report this ${target.toLowerCase()}`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <ErrorBox error={send.error} />
          <Field label="What is wrong with it?" hint="Only administrators see your report.">
            <Textarea required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={send.isPending}>
              Send report
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
