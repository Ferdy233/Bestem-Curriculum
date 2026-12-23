import { useState } from "react";
import { api, fmtDay, type Sanction } from "../lib/api";
import { useMut } from "../lib/hooks";
import { Button, Card, ErrorBox, Field, Textarea } from "./ui";

/** A penalty the signed-in person has, and their one chance to appeal it. */
export function MySanction({ s }: { s: Sanction }) {
  const [text, setText] = useState("");
  const send = useMut(() => api(`/community/sanctions/${s.id}/appeal`, { body: { appeal: text } }), [["community-me"]]);
  return (
    <Card className="border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
      <h2 className="text-base font-semibold">
        {s.kind === "OFFICE" ? "You are invited to the head office" : s.kind === "WARNING" ? "You have a warning" : s.until ? `You can't post or chat until ${fmtDay(s.until, { day: "numeric", month: "long", year: "numeric" })}` : "You can't post or chat for now"}
      </h2>
      <p className="mt-1 whitespace-pre-line">
        {s.reason} ({s.givenBy})
      </p>
      {s.verdict ? (
        <p className="mt-3 whitespace-pre-line font-medium">Your appeal was turned down: {s.verdict}</p>
      ) : s.appeal ? (
        <p className="mt-3 font-medium">Your appeal has been sent. An administrator will decide.</p>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <ErrorBox error={send.error} />
          <Field label="Appeal" hint="You can appeal once, so explain fully what happened.">
            <Textarea required maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button type="submit" size="sm" loading={send.isPending}>
            Send appeal
          </Button>
        </form>
      )}
    </Card>
  );
}
