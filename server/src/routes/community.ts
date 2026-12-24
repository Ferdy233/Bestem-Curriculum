import type { Request } from "express";
import { Router } from "express";
import { z } from "zod";
import { activeSanctions, assertCanPost, h, HttpError, isAdmin, parse, prisma, requireAdmin, zId } from "../lib.js";
import { alertUser, isPushService, PUSH_KEY } from "../push.js";
import { removeStored } from "./files.js";
import { attachPictures, pictureOrder } from "./pictures.js";

/** News feed, comments, private chat between staff, and the admin tools that keep them in order. */
export const communityRouter = Router();

const text = z.string().trim().min(1, "Write something first").max(5000);
const who = { select: { id: true, name: true, role: true } } as const;

// ---------------------------------------------------------------- News feed

communityRouter.get(
  "/posts",
  h(async (req, res) => {
    const before = z.string().datetime().optional().parse(req.query.before);
    const me = req.user!.id;
    const posts = await prisma.post.findMany({
      where: before ? { createdAt: { lt: new Date(before) } } : {},
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { author: who, pictures: pictureOrder, comments: { include: { author: who }, orderBy: { createdAt: "asc" } } },
    });
    const counted = posts.filter((p) => p.author.role === "ADMIN");
    const unseen = counted.filter((p) => p.authorId !== me && !p.seenBy.includes(me)).map((p) => p.id);
    if (unseen.length) await prisma.post.updateMany({ where: { id: { in: unseen } }, data: { seenBy: { push: me } } });
    // Everyone sees how many; only admins see who.
    const names = isAdmin(req) && counted.length ? await prisma.user.findMany({ where: { id: { in: counted.flatMap((p) => p.seenBy) } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
    res.json(
      posts.map(({ seenBy, ...p }) => {
        if (p.author.role !== "ADMIN") return p;
        const ids = new Set([...seenBy, ...(unseen.includes(p.id) ? [me] : [])]);
        return { ...p, seen: ids.size, seenNames: isAdmin(req) ? names.filter((n) => ids.has(n.id)).map((n) => n.name) : undefined };
      }),
    );
  }),
);

communityRouter.post(
  "/posts",
  h(async (req, res) => {
    const d = parse(z.object({ body: z.string().trim().max(5000).default(""), pictureIds: z.array(zId).max(10, "at most 10 pictures").default([]) }), req.body);
    if (!d.body && !d.pictureIds.length) throw new HttpError(400, "Write something or add a picture first.");
    await assertCanPost(req);
    const post = await prisma.post.create({ data: { body: d.body, authorId: req.user!.id } });
    try {
      await attachPictures(req, { postId: post.id }, d.pictureIds);
    } catch (e) {
      await prisma.post.delete({ where: { id: post.id } });
      throw e;
    }
    const others = await prisma.user.findMany({ where: { active: true, id: { not: req.user!.id }, devices: { some: {} } }, select: { id: true } });
    await Promise.all(others.map((u) => alertUser(u.id, { title: `New post from ${req.user!.name}`, url: "/feed" })));
    res.status(201).json({ id: post.id });
  }),
);

communityRouter.patch(
  "/posts/:id",
  h(async (req, res) => {
    const d = parse(z.object({ body: z.string().trim().max(5000), pictureIds: z.array(zId).max(10, "at most 10 pictures") }), req.body);
    if (!d.body && !d.pictureIds.length) throw new HttpError(400, "Write something or add a picture first.");
    const post = await prisma.post.findUnique({ where: { id: req.params.id } });
    if (!post) throw new HttpError(404, "Post not found");
    if (post.authorId !== req.user!.id && !isAdmin(req)) throw new HttpError(403, "Only the author or an admin can edit this");
    await assertCanPost(req);
    await attachPictures(req, { postId: post.id }, d.pictureIds);
    await prisma.post.update({ where: { id: post.id }, data: { body: d.body, editedBy: req.user!.name } });
    res.status(204).end();
  }),
);

async function deletePost(id: string) {
  const pictures = await prisma.picture.findMany({ where: { postId: id }, select: { storedName: true } });
  await prisma.post.delete({ where: { id } });
  await removeStored(pictures.map((p) => p.storedName));
}

communityRouter.delete(
  "/posts/:id",
  h(async (req, res) => {
    const post = await prisma.post.findUnique({ where: { id: req.params.id } });
    if (!post) throw new HttpError(404, "Post not found");
    if (post.authorId !== req.user!.id && !isAdmin(req)) throw new HttpError(403, "Only the author or an admin can delete this");
    await deletePost(post.id);
    res.status(204).end();
  }),
);

communityRouter.post(
  "/posts/:id/comments",
  h(async (req, res) => {
    const { body } = parse(z.object({ body: text.pipe(z.string().max(2000)) }), req.body);
    await assertCanPost(req);
    if (!(await prisma.post.findUnique({ where: { id: req.params.id }, select: { id: true } }))) throw new HttpError(404, "This post was deleted");
    res.status(201).json(await prisma.comment.create({ data: { postId: req.params.id, authorId: req.user!.id, body }, include: { author: who } }));
  }),
);

communityRouter.patch(
  "/comments/:id",
  h(async (req, res) => {
    const { body } = parse(z.object({ body: text.pipe(z.string().max(2000)) }), req.body);
    const c = await prisma.comment.findUnique({ where: { id: req.params.id } });
    if (!c) throw new HttpError(404, "Comment not found");
    if (c.authorId !== req.user!.id && !isAdmin(req)) throw new HttpError(403, "Only the author or an admin can edit this");
    await assertCanPost(req);
    await prisma.comment.update({ where: { id: c.id }, data: { body, editedBy: req.user!.name } });
    res.status(204).end();
  }),
);

communityRouter.delete(
  "/comments/:id",
  h(async (req, res) => {
    const c = await prisma.comment.findUnique({ where: { id: req.params.id } });
    if (!c) throw new HttpError(404, "Comment not found");
    if (c.authorId !== req.user!.id && !isAdmin(req)) throw new HttpError(403, "Only the author or an admin can delete this");
    await prisma.comment.delete({ where: { id: c.id } });
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- Chat

/** Numbers for the menu badges, and this person's own penalties. */
communityRouter.get(
  "/community/me",
  h(async (req, res) => {
    const id = req.user!.id;
    const [unread, reports, appeals, sanctions] = await Promise.all([
      prisma.message.count({ where: { toId: id, readAt: null } }),
      isAdmin(req) ? prisma.flag.count({ where: { open: true } }) : 0,
      isAdmin(req) ? prisma.sanction.count({ where: { lifted: false, appeal: { not: "" }, verdict: "" } }) : 0,
      activeSanctions(id),
    ]);
    res.json({ unread, waiting: reports + appeals, sanctions });
  }),
);

/** Everyone you can write to, with your latest message with each and how many are unread. */
communityRouter.get(
  "/chat",
  h(async (req, res) => {
    const me = req.user!.id;
    const [people, recent, unread] = await Promise.all([
      prisma.user.findMany({ where: { active: true, id: { not: me } }, ...who, orderBy: { name: "asc" } }),
      // shortcut: previews come from the latest 1000 messages; store a "last message" per pair if chats outgrow that.
      prisma.message.findMany({ where: { OR: [{ fromId: me }, { toId: me }] }, orderBy: { createdAt: "desc" }, take: 1000 }),
      prisma.message.groupBy({ by: ["fromId"], where: { toId: me, readAt: null }, _count: true }),
    ]);
    const list = people.map((p) => {
      const last = recent.find((m) => m.fromId === p.id || m.toId === p.id);
      return { ...p, last: last ? { body: last.body.slice(0, 120), mine: last.fromId === me, createdAt: last.createdAt } : null, unread: unread.find((u) => u.fromId === p.id)?._count ?? 0 };
    });
    res.json(list.sort((a, b) => (b.last?.createdAt.getTime() ?? 0) - (a.last?.createdAt.getTime() ?? 0)));
  }),
);

communityRouter.get(
  "/chat/:userId",
  h(async (req, res) => {
    const me = req.user!.id, other = req.params.userId;
    const messages = await prisma.message.findMany({
      where: { OR: [{ fromId: me, toId: other }, { fromId: other, toId: me }] },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    if (messages.some((m) => m.toId === me && !m.readAt)) await prisma.message.updateMany({ where: { fromId: other, toId: me, readAt: null }, data: { readAt: new Date() } });
    res.json(messages.reverse());
  }),
);

communityRouter.post(
  "/chat/:userId",
  h(async (req, res) => {
    const { body } = parse(z.object({ body: text }), req.body);
    if (req.params.userId === req.user!.id) throw new HttpError(400, "You can't message yourself");
    await assertCanPost(req);
    const to = await prisma.user.findFirst({ where: { id: req.params.userId, active: true }, select: { id: true } });
    if (!to) throw new HttpError(404, "This person can't receive messages");
    const message = await prisma.message.create({ data: { fromId: req.user!.id, toId: to.id, body, readAt: null } });
    // No message text: alerts show on a locked phone. Awaited because Vercel stops the function once it has replied.
    await alertUser(to.id, { title: `New message from ${req.user!.name}`, url: `/chat?with=${req.user!.id}` });
    res.status(201).json(message);
  }),
);

communityRouter.get("/alerts", (_req, res) => {
  res.json({ key: PUSH_KEY });
});

communityRouter.post(
  "/alerts",
  h(async (req, res) => {
    const d = parse(
      z.object({ endpoint: z.string().max(1000).refine(isPushService, "isn't a known alert service"), keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }) }),
      req.body,
    );
    // A shared phone alerts whoever turned it on last.
    const data = { userId: req.user!.id, ...d.keys };
    await prisma.device.upsert({ where: { endpoint: d.endpoint }, create: { endpoint: d.endpoint, ...data }, update: data });
    res.status(204).end();
  }),
);

communityRouter.post(
  "/alerts/off",
  h(async (req, res) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(1000) }), req.body);
    await prisma.device.deleteMany({ where: { endpoint, userId: req.user!.id } });
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- Reporting and penalties

communityRouter.post(
  "/community/flags",
  h(async (req, res) => {
    const d = parse(z.object({ target: z.enum(["POST", "COMMENT", "MESSAGE"]), targetId: zId, reason: z.string().trim().min(1, "say what is wrong").max(1000) }), req.body);
    const me = req.user!;
    const where = { id: d.targetId };
    const item =
      d.target === "POST" ? await prisma.post.findUnique({ where })
      : d.target === "COMMENT" ? await prisma.comment.findUnique({ where })
      : await prisma.message.findFirst({ where: { ...where, toId: me.id } }).then((m) => m && { ...m, authorId: m.fromId }); // only messages sent to you
    if (!item) throw new HttpError(404, "That was already deleted");
    if (item.authorId === me.id) throw new HttpError(400, "You can't report your own post. You can delete it instead.");
    if (await prisma.flag.findFirst({ where: { targetId: d.targetId, reporterId: me.id, open: true } })) throw new HttpError(409, "You already reported this. An administrator will look at it.");
    const author = await prisma.user.findUnique({ where: { id: item.authorId }, select: { name: true } });
    await prisma.flag.create({
      data: { ...d, text: item.body, authorId: item.authorId, authorName: author?.name ?? "Unknown", reporterId: me.id, reporterName: me.name },
    });
    res.status(201).end();
  }),
);

communityRouter.get(
  "/community/flags",
  requireAdmin,
  h(async (_req, res) => {
    res.json(await prisma.flag.findMany({ orderBy: [{ open: "desc" }, { createdAt: "desc" }], take: 100 }));
  }),
);

/** Closes every open report about the same item, deleting the item too if asked. */
communityRouter.post(
  "/community/flags/:id/close",
  requireAdmin,
  h(async (req, res) => {
    const { remove } = parse(z.object({ remove: z.boolean() }), req.body);
    const flag = await prisma.flag.findUnique({ where: { id: req.params.id } });
    if (!flag) throw new HttpError(404, "Report not found");
    if (remove) {
      const where = { id: flag.targetId };
      if (flag.target === "POST") {
        if (await prisma.post.findUnique({ where })) await deletePost(flag.targetId);
      } else if (flag.target === "COMMENT") await prisma.comment.deleteMany({ where });
      else await prisma.message.deleteMany({ where });
    }
    await prisma.flag.updateMany({ where: { targetId: flag.targetId, open: true }, data: { open: false, outcome: `${remove ? "Deleted" : "Kept"} by ${req.user!.name}` } });
    res.status(204).end();
  }),
);

communityRouter.get(
  "/community/sanctions",
  requireAdmin,
  h(async (_req, res) => {
    res.json(await prisma.sanction.findMany({ include: { user: who }, orderBy: { createdAt: "desc" }, take: 100 }));
  }),
);

communityRouter.post(
  "/community/sanctions",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(
      z.object({ userId: zId, kind: z.enum(["WARNING", "OFFICE", "PAUSE", "BLOCK"]), days: z.number().int().min(1).max(3650).nullable(), reason: z.string().trim().min(1, "required").max(1000) }),
      req.body,
    );
    const user = await prisma.user.findUnique({ where: { id: d.userId } });
    if (!user) throw new HttpError(404, "Staff member not found");
    if (user.role === "ADMIN") throw new HttpError(400, "Administrators can't be given a penalty.");
    const [made] = await prisma.$transaction([
      prisma.sanction.create({
        data: { userId: user.id, kind: d.kind, reason: d.reason, givenBy: req.user!.name, until: d.days && (d.kind === "PAUSE" || d.kind === "BLOCK") ? new Date(Date.now() + d.days * 864e5) : null },
      }),
      ...(d.kind === "BLOCK" ? [prisma.user.update({ where: { id: user.id }, data: { active: false } })] : []),
    ]);
    res.status(201).json(made);
  }),
);

/** Changes the reason, and the length counted from now. Leave `days` out to keep the end date. */
communityRouter.patch(
  "/community/sanctions/:id",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(z.object({ reason: z.string().trim().min(1, "required").max(1000), days: z.number().int().min(1).max(3650).nullable().optional() }), req.body);
    const s = await prisma.sanction.findUnique({ where: { id: req.params.id } });
    if (!s) throw new HttpError(404, "Penalty not found");
    if (s.lifted || (s.until && s.until < new Date())) throw new HttpError(409, "This penalty is already over. Give a new one instead.");
    const until = d.days === undefined || s.kind === "WARNING" || s.kind === "OFFICE" ? s.until : d.days && new Date(Date.now() + d.days * 864e5);
    res.json(await prisma.sanction.update({ where: { id: s.id }, data: { reason: d.reason, until: until || null } }));
  }),
);

async function lift(id: string) {
  const s = await prisma.sanction.update({ where: { id }, data: { lifted: true } });
  if (s.kind === "BLOCK" && !(await activeSanctions(s.userId)).some((x) => x.kind === "BLOCK")) await prisma.user.update({ where: { id: s.userId }, data: { active: true } });
}

communityRouter.post(
  "/community/sanctions/:id/lift",
  requireAdmin,
  h(async (req, res) => {
    await lift(req.params.id);
    res.status(204).end();
  }),
);

/** The person with the penalty explains themselves, once. Someone who is blocked does this while signing in (routes/auth.ts). */
communityRouter.post(
  "/community/sanctions/:id/appeal",
  h(async (req, res) => {
    const d = parse(z.object({ appeal: text }), req.body);
    const saved = await prisma.sanction.updateMany({ where: { id: req.params.id, userId: req.user!.id, lifted: false, appeal: "" }, data: d });
    if (!saved.count) throw new HttpError(400, "This penalty can't be appealed any more.");
    res.status(204).end();
  }),
);

communityRouter.post(
  "/community/sanctions/:id/verdict",
  requireAdmin,
  h(async (req, res) => {
    const d = parse(z.object({ accept: z.boolean(), verdict: text }), req.body);
    const saved = await prisma.sanction.updateMany({ where: { id: req.params.id, appeal: { not: "" }, verdict: "" }, data: { verdict: d.verdict, verdictBy: req.user!.name } });
    if (!saved.count) throw new HttpError(409, "This appeal already has a verdict.");
    if (d.accept) await lift(req.params.id);
    res.status(204).end();
  }),
);
