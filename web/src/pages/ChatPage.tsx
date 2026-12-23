import { ArrowLeft, Bell, BellOff, MessageCircle, Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api, fmtWhen, type ChatMessage, type ChatPerson } from "../lib/api";
import { alertsOn, alertsSupported, needsHomeScreen, turnAlertsOff, turnAlertsOn } from "../lib/alerts";
import { useApi, useMut } from "../lib/hooks";
import { Report } from "../components/Report";
import { Avatar, Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, cx } from "../components/ui";

export default function ChatPage() {
  const [params, setParams] = useSearchParams();
  const [find, setFind] = useState("");
  const people = useApi<ChatPerson[]>(["chat"], "/chat", 15_000);
  const other = people.data?.find((p) => p.id === params.get("with"));
  const shown = people.data?.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()));

  if (people.isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Chat" subtitle="Message anyone on the team. Only the two of you can read it, unless one of you reports a message." actions={<Alerts />} />
      <ErrorBox error={people.error} />
      <Card className="flex h-[70dvh] min-h-[26rem] overflow-hidden">
        <div className={cx("w-full flex-col border-r border-slate-200 sm:flex sm:w-72 sm:shrink-0", other ? "hidden" : "flex")}>
          <div className="p-3">
            <Input aria-label="Find a person" placeholder="Find a person" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          <ul className="scrollbar-thin flex-1 overflow-y-auto">
            {shown?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={p.id === other?.id}
                  onClick={() => setParams({ with: p.id })}
                  className={cx("flex w-full items-center gap-3 px-3 py-3 text-left text-sm transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500", p.id === other?.id && "bg-brand-50")}
                >
                  <Avatar name={p.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{p.name}</span>
                    <span className={cx("block truncate text-xs", p.unread ? "font-semibold text-slate-900" : "text-slate-500")}>
                      {p.last ? `${p.last.mine ? "You: " : ""}${p.last.body}` : p.role === "ADMIN" ? "Administrator" : "Instructor"}
                    </span>
                  </span>
                  {p.unread > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{p.unread}</span>}
                </button>
              </li>
            ))}
            {!shown?.length && <li className="p-4 text-sm text-slate-500">Nobody found.</li>}
          </ul>
        </div>
        {other ? (
          <Thread key={other.id} other={other} onBack={() => setParams({})} />
        ) : (
          <div className="hidden flex-1 items-center justify-center p-6 sm:flex">
            <Empty title="Choose someone to chat with" icon={<MessageCircle className="h-5 w-5" />} />
          </div>
        )}
      </Card>
    </>
  );
}

/** Turns alerts for new messages on or off for this phone or computer. */
function Alerts() {
  const { data } = useApi<{ key: string | null }>(["alerts-key"], "/alerts");
  const on = useQuery({ queryKey: ["alerts-on"], queryFn: alertsOn, enabled: alertsSupported && !!data?.key });
  const toggle = useMut(() => (on.data ? turnAlertsOff() : turnAlertsOn(data!.key!)), [["alerts-on"]]);
  if (!data?.key) return null;
  if (needsHomeScreen) return <p className="max-w-xs text-sm text-slate-600">For alerts on an iPhone, tap Share, then Add to Home Screen, and open BeSTEM from there.</p>;
  if (!alertsSupported) return null;
  return (
    <div className="max-w-xs space-y-2">
      <Button variant="secondary" loading={toggle.isPending || on.isLoading} onClick={() => toggle.mutate()}>
        {on.data ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />} {on.data ? "Turn alerts off" : "Alert me about new messages"}
      </Button>
      <ErrorBox error={toggle.error} />
    </div>
  );
}

function Thread({ other, onBack }: { other: ChatPerson; onBack: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  // shortcut: checks every 4 seconds; move to a push service if many people chat at once (Vercel functions can't hold a live connection).
  const { data, isLoading, error } = useApi<ChatMessage[]>(["chat", other.id], `/chat/${other.id}`, 4_000);
  const send = useMut(() => api(`/chat/${other.id}`, { body: { body: text } }), [["chat"]], () => setText(""));
  const end = useRef<HTMLDivElement>(null);
  const count = data?.length;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
    // Opening a chat marks it read, so the badges are out of date now.
    qc.invalidateQueries({ queryKey: ["community-me"] });
    qc.invalidateQueries({ queryKey: ["chat"], exact: true });
  }, [count, qc]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) send.mutate();
  };
  return (
    <section className="flex min-w-0 flex-1 flex-col" aria-label={`Chat with ${other.name}`}>
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button type="button" onClick={onBack} aria-label="Back to everyone" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 sm:hidden">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Avatar name={other.name} />
        <div className="text-sm">
          <h2 className="font-semibold text-slate-900">{other.name}</h2>
          <p className="text-xs text-slate-500">{other.role === "ADMIN" ? "Administrator" : "Instructor"}</p>
        </div>
      </header>
      <div className="scrollbar-thin flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4" role="log">
        {isLoading ? (
          <Loading />
        ) : error ? (
          <ErrorBox error={error} />
        ) : !count ? (
          <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello.</p>
        ) : (
          data!.map((m) => {
            const mine = m.toId === other.id;
            return (
              <div key={m.id} className={cx("flex items-end gap-1", mine && "justify-end")}>
                <div className={cx("max-w-[80%] rounded-2xl px-4 py-2.5 text-sm", mine ? "bg-brand-700 text-white" : "bg-white text-slate-900 ring-1 ring-slate-200")}>
                  <p className="whitespace-pre-line break-words">{m.body}</p>
                  <p className={cx("mt-1 text-xs", mine ? "text-brand-100" : "text-slate-500")}>{fmtWhen(m.createdAt)}</p>
                </div>
                {!mine && <Report target="MESSAGE" id={m.id} />}
              </div>
            );
          })
        )}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="space-y-2 border-t border-slate-200 p-3">
        <ErrorBox error={send.error} />
        <div className="flex gap-2">
          <Input aria-label="Write a message" placeholder="Write a message" autoComplete="off" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" aria-label="Send message" disabled={!text.trim()} loading={send.isPending}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </section>
  );
}
