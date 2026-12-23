import { MessageCircle, Newspaper, Pencil, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, fmtWhen, type CommunityMe, type Person, type Pic, type Post, type PostComment } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi, useMut } from "../lib/hooks";
import { useUnsaved } from "../lib/unsaved";
import { Gallery, PictureEditor } from "../components/Pictures";
import { MySanction } from "../components/MySanction";
import { Report } from "../components/Report";
import { Avatar, Badge, Button, Card, ConfirmDelete, Empty, ErrorBox, Input, Loading, PageHeader, Textarea } from "../components/ui";

const keys = [["posts"]];

export default function FeedPage() {
  const me = useApi<CommunityMe>(["community-me"], "/community/me");
  const feed = useInfiniteQuery({
    queryKey: ["posts"],
    queryFn: ({ pageParam }) => api<Post[]>(`/posts${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ""}`),
    initialPageParam: "",
    getNextPageParam: (last) => (last.length === 20 ? last[19]!.createdAt : undefined),
    refetchInterval: 60_000,
  });
  const posts = feed.data?.pages.flat() ?? [];
  const paused = me.data?.sanctions.some((s) => s.kind === "PAUSE");

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="News feed" subtitle="Share what your classes are doing. Everyone on the team can see it and comment." />
      <div className="space-y-5">
        {me.data?.sanctions.map((s) => <MySanction key={s.id} s={s} />)}
        {!paused && <Composer />}
        {feed.isLoading ? (
          <Loading />
        ) : feed.error ? (
          <ErrorBox error={feed.error} />
        ) : !posts.length ? (
          <Empty title="No posts yet" icon={<Newspaper className="h-5 w-5" />}>
            Be the first to share a photo or some news.
          </Empty>
        ) : (
          posts.map((p) => <PostCard key={p.id} post={p} paused={paused} />)
        )}
        {feed.hasNextPage && (
          <Button variant="secondary" className="w-full" loading={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>
            Show older posts
          </Button>
        )}
      </div>
    </div>
  );
}

/** Writes a new post, or changes `old`. */
function Composer({ old, onDone }: { old?: Post; onDone?: () => void }) {
  const { user } = useAuth();
  const [body, setBody] = useState(old?.body ?? "");
  const [pictures, setPictures] = useState<Pic[]>(old?.pictures ?? []);
  const post = useMut(() => api(old ? `/posts/${old.id}` : "/posts", { method: old ? "PATCH" : "POST", body: { body, pictureIds: pictures.map((p) => p.id) } }), keys, () => {
    setBody("");
    setPictures([]);
    onDone?.();
  });
  const empty = !body.trim() && !pictures.length;
  useUnsaved(old ? body !== old.body || pictures !== old.pictures : !empty);
  return (
    <Card className="p-5">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          post.mutate();
        }}
      >
        <ErrorBox error={post.error} />
        <div className="flex gap-3">
          <Avatar name={(old?.author ?? user!).name} />
          <Textarea aria-label="Write a post" placeholder="What happened in class today?" maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PictureEditor pictures={pictures} onChange={setPictures} />
          <div className="flex gap-2">
            {old && (
              <Button type="button" variant="secondary" onClick={onDone}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={empty} loading={post.isPending}>
              {old ? "Save" : "Post"}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

const Name = ({ person }: { person: Person }) => (
  <span className="font-semibold text-slate-900">
    {person.name} {person.role === "ADMIN" && <Badge tone="blue">Admin</Badge>}
  </span>
);

/** People should be able to tell when words were changed, above all by someone other than the author. */
const Edited = ({ by, author }: { by?: string | null; author: Person }) => <>{by && (by === author.name ? " · Edited" : ` · Edited by ${by}`)}</>;

const EditButton = ({ what, onClick }: { what: string; onClick: () => void }) => (
  <button type="button" aria-label={`Edit ${what}`} title="Edit" onClick={onClick} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-brand-700">
    <Pencil className="h-4 w-4" />
  </button>
);

function CommentRow({ c, paused }: { c: PostComment; paused?: boolean }) {
  const { user, isAdmin } = useAuth();
  const [text, setText] = useState<string | null>(null);
  const del = useMut(() => api(`/comments/${c.id}`, { method: "DELETE" }), keys);
  const save = useMut(() => api(`/comments/${c.id}`, { method: "PATCH", body: { body: text } }), keys, () => setText(null));
  const mine = c.author.id === user!.id;
  return (
    <li className="flex items-start gap-3 text-sm">
      <Avatar name={c.author.name} />
      <div className="min-w-0 flex-1 rounded-xl bg-slate-100 px-3.5 py-2.5">
        <Name person={c.author} />{" "}
        <span className="text-xs text-slate-500">
          {fmtWhen(c.createdAt)}
          <Edited by={c.editedBy} author={c.author} />
        </span>
        {text === null ? (
          <p className="mt-0.5 whitespace-pre-line break-words text-slate-800">{c.body}</p>
        ) : (
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <Textarea aria-label="Edit comment" required maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={!text.trim()} loading={save.isPending}>
                Save
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setText(null)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
        <ErrorBox error={del.error || save.error} />
      </div>
      <span className="flex flex-col items-center">
        {!mine && <Report target="COMMENT" id={c.id} />}
        {(mine || isAdmin) && (
          <>
            {!paused && text === null && <EditButton what="comment" onClick={() => setText(c.body)} />}
            <ConfirmDelete onConfirm={() => del.mutate()} loading={del.isPending} />
          </>
        )}
      </span>
    </li>
  );
}

function PostCard({ post: p, paused }: { post: Post; paused?: boolean }) {
  const { user, isAdmin } = useAuth();
  const [text, setText] = useState("");
  const del = useMut(() => api(`/posts/${p.id}`, { method: "DELETE" }), keys);
  const comment = useMut(() => api(`/posts/${p.id}/comments`, { body: { body: text } }), keys, () => setText(""));
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) comment.mutate();
  };
  const mine = p.author.id === user!.id;
  const [editing, setEditing] = useState(false);
  if (editing) return <Composer old={p} onDone={() => setEditing(false)} />;
  return (
    <Card className="p-5">
      <article>
        <header className="flex items-center gap-3">
          <Avatar name={p.author.name} />
          <div className="min-w-0 flex-1 text-sm">
            <Name person={p.author} />
            <div className="text-xs text-slate-500">
              {fmtWhen(p.createdAt)}
              <Edited by={p.editedBy} author={p.author} />
            </div>
          </div>
          {!mine && (
            <Link to={`/chat?with=${p.author.id}`} aria-label={`Message ${p.author.name}`} title="Message" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-brand-700">
              <MessageCircle className="h-4 w-4" />
            </Link>
          )}
          {!mine && <Report target="POST" id={p.id} />}
          {(mine || isAdmin) && !paused && <EditButton what="post" onClick={() => setEditing(true)} />}
          {(mine || isAdmin) && <ConfirmDelete onConfirm={() => del.mutate()} loading={del.isPending} />}
        </header>
        {p.body && <p className="mt-3 whitespace-pre-line break-words leading-relaxed text-slate-800">{p.body}</p>}
        <div className="mt-3">
          <Gallery pictures={p.pictures} alt={`Picture from ${p.author.name}`} />
        </div>
      </article>
      {p.seen !== undefined && (
        <div className="mt-3 text-sm text-slate-600">
          {p.seenNames?.length ? (
            <details>
              <summary className="cursor-pointer">Seen by {p.seen}</summary>
              <p className="mt-1">{p.seenNames.join(", ")}</p>
            </details>
          ) : (
            `Seen by ${p.seen}`
          )}
        </div>
      )}
      <ErrorBox error={del.error || comment.error} />
      <ul className="mt-4 space-y-3 border-t border-slate-100 pt-4" aria-label="Comments">
        {p.comments.map((c) => (
          <CommentRow key={c.id} c={c} paused={paused} />
        ))}
        {!paused && (
          <li>
            <form onSubmit={send} className="flex gap-2">
              <Input aria-label="Write a comment" placeholder="Write a comment" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" aria-label="Send comment" disabled={!text.trim()} loading={comment.isPending}>
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </li>
        )}
      </ul>
    </Card>
  );
}
