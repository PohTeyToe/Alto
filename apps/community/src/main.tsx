// Community's page: one community, as Discord draws one. Its channels in the sidebar by category, the open channel's
// messages (stream.tsx) or a forum's posts (forum.tsx) in the middle, and the open thread or post in the right panel, or
// the members (⌘I). The state and the commands are the file's Statewire host's (backend/src/host.ts), over
// cloudTransport: the main state is every page's (each receives only its own read markers), and the open channel's and
// thread's messages are their documents, which view asks for (history.ts). Invite is Alto's Share sheet. The owner and
// admins make, change, order and delete channels and categories, pin messages, lock threads, delete anyone's messages and
// remove people; the owner makes admins and lets the removed back in. The owner and admins add agents from a channel's
// menu (agents.tsx). Drawn with the kit (alto-ui/kit, .claude/skills/alto-app/design.md), in Stickies' and Welcome's words.
import "./styles.css";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { Confirm, Toasts, Waiting, type Toast } from "alto-ui/kit";
import { copyText } from "alto-ui/clipboard";
import { shownInside } from "alto-ui/here";
import { errorText, refusedAs } from "alto-ui/error-text";
import { Panels } from "alto-ui/kit/panels";
import { useCanWrite } from "alto-ui/live";
import { useOnce } from "alto-ui/once";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { StatewireSendError, useStatewire, type Statewire, type StatewireClient } from "statewire";
import { channelName, LIMITS, moveChannel, place, suggestedTitle, type Agent, type Category, type Channel, type Member, type Message, type State, type Thread, type Unread } from "../shared/community";
import type { Commands } from "../backend/src/host";
import { AgentDialog, useAgents } from "./agents";
import { Bar, ChannelStart, ThreadHead, ThreadPanel, ThreadStart } from "./bar";
import { putBack, type Pending } from "./composer";
import { downloadCopy, importCopy } from "./copy";
import { CategoryDialog, ChannelDialog, CommunityDialog } from "./dialogs";
import { useFileDrop, useUploads } from "./files";
import { Stopped } from "./form";
import { ForumView, PostDialog, ThreadDialog } from "./forum";
import type { Documents } from "./history";
import { MemberList, rankOf } from "./members";
import type { Mentionable } from "./mentions";
import { EVERYONE } from "../shared/mentions";
import { CopyButton } from "alto-ui/kit/copy-button";
import { clock, drawn, saw, sawAll, sent as sentHere, version } from "./saw";
import { ChannelList, CommunityMenu } from "./sidebar";
import { StreamView } from "./stream";
import { keepDrafts, olderDrafts, onDrafts, openDrafts, unsent } from "./unsent";

export type Send = { [K in keyof Commands]: (...args: Parameters<Commands[K]>) => Promise<Awaited<ReturnType<Commands[K]>>> };
type Connection = Parameters<typeof Toasts>[0]["connection"];

/** The person this page is (the host's me), for optimistic: their own read marker moves at once. */
let self: string | undefined;

/** This page's changes the file hasn't answered yet: what it renames, makes or reads shows at once. */
function optimistic(draft: State, command: Statewire.Command<Commands>) {
  if (command.method === "seen") {
    const [stream, id] = command.params;
    const last = (draft.channels.find((c) => c.id === stream) ?? draft.threads.find((t) => t.id === stream))?.last;
    if (self && last?.id === id) {
      draft.reads[self] ??= {};
      draft.reads[self]![stream] = Math.max(draft.reads[self]![stream] ?? 0, last.n);
      if (draft.mentions[self]) draft.mentions[self] = draft.mentions[self].filter((m) => m.stream !== stream || m.n > last.n);
    }
  }
  if (command.method === "channelNew") {
    const [id, name, category, forum = false, settings] = command.params;
    if (!draft.channels.some((c) => c.id === id)) draft.channels.push({ id, name: channelName(name), topic: settings?.topic?.trim() ?? "", forum, tags: [], category, pos: draft.channels.filter((c) => c.category === category).length, adminsOnly: !!settings?.adminsOnly, slow: settings?.slow ?? 0, at: Date.now() });
  }
  if (command.method === "channelEdit") {
    const [id, changes] = command.params;
    const c = draft.channels.find((ch) => ch.id === id);
    if (c && changes.name !== undefined) c.name = channelName(changes.name) || c.name;
    if (c && changes.topic !== undefined) c.topic = changes.topic.trim();
    if (c && changes.adminsOnly !== undefined) c.adminsOnly = changes.adminsOnly;
    if (c && changes.slow !== undefined) c.slow = changes.slow;
  }
  if (command.method === "channelMove") {
    const [id, category, index] = command.params;
    const c = draft.channels.find((ch) => ch.id === id);
    if (c) moveChannel(draft.channels, c, category, index);
  }
  if (command.method === "categoryMove") {
    const [id, index] = command.params;
    const c = draft.categories.find((x) => x.id === id);
    if (c) place([...draft.categories].sort((a, b) => a.pos - b.pos), c, index);
  }
  if (command.method === "threadEdit") {
    const [id, changes] = command.params;
    const t = draft.threads.find((x) => x.id === id);
    if (t && changes.title !== undefined) t.title = changes.title.trim() || t.title;
    if (t && changes.tags !== undefined) t.tags = changes.tags;
    if (t && changes.solved !== undefined) t.solved = changes.solved;
    if (t && changes.locked !== undefined) t.locked = changes.locked;
  }
  if (command.method === "pin") {
    const [id, on] = command.params;
    if (!on) draft.pins = draft.pins.filter((p) => p.message !== id);
  }
  if (command.method === "categoryNew") {
    const [id, name] = command.params;
    if (!draft.categories.some((c) => c.id === id)) draft.categories.push({ id, name: name.trim(), pos: draft.categories.length });
  }
  if (command.method === "categoryRename") {
    const [id, name] = command.params;
    const c = draft.categories.find((x) => x.id === id);
    if (c) c.name = name.trim();
  }
  if (command.method === "communityEdit") {
    const [changes] = command.params;
    if (changes.name !== undefined) draft.community.name = changes.name.trim();
    if (changes.about !== undefined) draft.community.about = changes.about.trim();
  }
  if (command.method === "setAdmin") {
    const [user, on] = command.params;
    const m = draft.members.find((x) => x.id === user);
    if (m) m.admin = on;
  }
}

function LiveCommunity({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const { state, commands, connection, documents, outbox, setContext } = useStatewire<State | undefined, Commands>({ transport, optimistic });
  // Somebody is at this page, and reads what it shows; not where it is only shown inside another (a card in Library).
  useEffect(() => void (shownInside() || setContext("default", { here: true })), [setContext]);
  const canEdit = useCanWrite(worker);
  const [me, setMe] = useState<string>();
  const live = connection.status === "connected";
  useEffect(() => {
    const asked = Date.now();
    if (live) void commands.me().then(({ id, now }) => (clock(now, asked), (self = id), setMe(id)), () => {});
  }, [live, commands]);
  // Cut off, the page asks why: someone an admin removed is told so (the LiveWorker's door, index.ts), whatever they had open. Again after each Try again, as it may have happened since.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!connection.degraded) return;
    let on = true;
    void worker.fetch("/removed").then(
      async (r) => {
        const why = r.status === 403 ? ((await r.json().catch(() => ({}))) as { error?: string }).error : undefined;
        if (on && (why === "removed" || why === "not-member")) setGone(true);
      },
      () => {},
    );
    return () => void (on = false);
  }, [connection.degraded, connection.status, worker]);
  if (gone) return <Out />;
  if (!state) return <Waiting connection={connection} worker={worker} what="community" />;
  return <CommunityPage worker={worker} state={state} send={commands as unknown as Send} outbox={outbox} documents={documents} me={me} canEdit={canEdit} connection={connection} live={live} />;
}

/** The channel a page opens on: the last one this browser showed (a view setting), else the welcome channel. */
const LAST_KEY = "community:last-channel";
const lastShown = () => {
  try {
    return localStorage.getItem(LAST_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

/** The open dialog: a channel's or category's (making one, or changing one), the community's, a new post's, a thread's (starting one from `root`, or changing one), or an agent's (adding one to `channel`, or changing one). */
export type Editing = { what: "channel"; channel?: Channel; category: string | null } | { what: "category"; category?: Category } | { what: "community" } | { what: "post"; channel: Channel } | { what: "thread"; thread: Thread } | { what: "threadNew"; root: Message } | { what: "agent"; agent?: Agent; channel?: string };
type Deleting =
  | { kind: "channel"; channel: Channel }
  | { kind: "category"; category: Category }
  | { kind: "message"; message: Message }
  | { kind: "post"; post: Thread }
  | { kind: "member"; member: Member }
  | { kind: "agent"; agent: Agent };

function CommunityPage({ worker, state, send, outbox, documents, me, canEdit, connection, live }: { worker: LiveWorker; state: State; send: Send; outbox: StatewireClient.Outbox; documents?: Documents; me?: string; canEdit: boolean; connection: Connection; live: boolean }) {
  drawn(state);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [picked, setPicked] = useState(lastShown);
  const [editing, setEditing] = useState<Editing>();
  const [deleting, setDeleting] = useState<Deleting>();
  /** State's count as the open dialog showed what it changes: what somebody else changes after that isn't written over. */
  const base = useRef<{ of?: Editing; v?: number }>({});
  if (base.current.of !== editing) base.current = { of: editing, v: version() };
  /** The deletes the file held back: the next press doesn't ask about newer messages again. */
  const heldBack = useRef(new Set<string>()).current;
  /** The thread open in the right panel; a new object as it is opened again. */
  const [opened, setOpened] = useState<{ id: string; goTo?: { id: string } }>();
  /** A message to show in the open channel, as its view opens or in it. */
  const [goTo, setGoTo] = useState<{ id: string }>();
  const [pending, setPending] = useState<Pending[]>([]);
  /** Counts the messages put back in a composer, which then reads its draft again. */
  const [returned, setReturned] = useState(0);
  // Whose page it is comes a moment after it opens: their kept drafts then come into the composers.
  useLayoutEffect(() => {
    onDrafts(() => setReturned((n) => n + 1));
    return () => onDrafts(() => {});
  }, []);
  useLayoutEffect(() => {
    if (!me) return;
    olderDrafts(me);
    setReturned((n) => n + 1);
  }, [me]);

  const member = state.members.find((m) => m.id === me);
  const rank = me ? rankOf(member) : canEdit ? "member" : "guest";
  const isAdmin = rank === "owner" || rank === "admin";
  const categories = [...state.categories].sort((a, b) => a.pos - b.pos);
  const inCategory = (id: string | null) => state.channels.filter((c) => c.category === id).sort((a, b) => a.pos - b.pos);
  const ordered = [null, ...categories.map((c) => c.id)].flatMap(inCategory);
  const channel = state.channels.find((c) => c.id === picked) ?? state.channels.find((c) => c.id === state.community.welcome) ?? ordered[0];
  const thread = opened && state.threads.find((t) => t.id === opened.id && t.channel === channel?.id);
  // Only the person's own are here (the host's read filter), before me has answered too.
  const marks = (me ? state.reads[me] : Object.values(state.reads)[0]) ?? {};

  const problem = (e: unknown) => setToasts([{ id: Date.now(), text: errorText(e), problem: true }]);
  /** As `run`, for the open dialog. Refused as somebody changed it since, it stays with what was typed, and saves over that the next time. */
  const save = (work: Promise<unknown>) =>
    work.then(
      () => true,
      (e: unknown) => {
        if (refusedAs(e) === "changed") base.current.v = version();
        problem(e);
        return false;
      },
    );
  const run = (work: Promise<unknown>) =>
    work.then(
      () => true,
      (e: unknown) => (problem(e), false),
    );

  const mentions = (me ? state.mentions[me] : Object.values(state.mentions)[0]) ?? [];
  // The community's name is the file's, set at each open. Only the name: Alto keeps it as what the file is called.
  useEffect(() => void alto.setTitle(state.community.name).catch(() => {}), [state.community.name]);
  // The unread mentions, on Alto's tab; none once this view goes (removed from the community).
  useEffect(() => {
    alto.setBadge(mentions.length);
    return () => alto.setBadge(0);
  }, [mentions.length]);
  // Only the owner takes someone off the file (alto.liveWorkers.revoke), so their page does it for each person removed.
  const leaving = Object.entries(state.removed ?? {}).flatMap(([id, r]) => (r.onFile ? [id] : []));
  useEffect(() => {
    if (live && rank === "owner") for (const id of leaving) void alto.liveWorkers.revoke(worker.id, id).catch(() => {});
  }, [live, rank, leaving.join(" ")]);
  // The open channel's messages: its document, which this attach follows from view on (again after each reconnect).
  useEffect(() => {
    if (!channel) return;
    try {
      localStorage.setItem(LAST_KEY, channel.id);
    } catch {}
  }, [channel?.id]);
  // The open channel's and thread's messages: their documents, which this attach follows from view on (again after each reconnect).
  useEffect(() => {
    if (channel && live) void send.view(channel.id, thread?.id).catch(problem);
  }, [channel?.id, thread?.id, live]);

  /** What a dialog adds, by the dialog: once however often it is tried, and never later, when the dialog may be gone. */
  const sendOnce = useOnce(outbox);
  // What went wrong before is over once it is tried again.
  const once: typeof sendOnce = (key, send) => (setToasts([]), sendOnce(key, send));
  function post(p: Pending) {
    sentHere(p.id);
    setPending((all) => [...all.filter((x) => x.id !== p.id), { ...p, status: "sending" }]);
    // The file has it. Still waiting a moment later, it was deleted before this page saw it.
    const sent = () => {
      setPending((all) => all.map((x) => (x.id === p.id ? { ...x, status: "sent" } : x)));
      setTimeout(() => setPending((all) => all.filter((x) => x.id !== p.id)), 2000);
    };
    send.send(p.channel, p.id, p.text, p.replyTo, p.files?.map((f) => f.id), p.thread).then(sent, (e: unknown) => {
      if (p.files && e instanceof StatewireSendError && "code" in e.failure && e.failure.code === "no-file") {
        // Its files waited too long and were dropped, so no retry can send it: it goes back to be sent again, with the files uploaded anew.
        setPending((all) => all.filter((x) => x.id !== p.id));
        putBack(p);
        setReturned((n) => n + 1);
        setToasts([{ id: Date.now(), text: "Not sent: its files had to be uploaded again. Send it once they are.", problem: true }]);
        // Last: with other files waiting there may not be room for all of these, which it says.
        return uploads.add(p.thread ?? p.channel, p.files.map((f) => f.file));
      }
      // What it answers was deleted meanwhile: it goes without it.
      if (p.replyTo && refusedAs(e) === "bad-reply-to") return post({ ...p, replyTo: undefined });
      // Where it was written is gone: its words were said to be here still (below).
      if (!streams.current.has(p.thread ?? p.channel)) return;
      setPending((all) => all.map((x) => (x.id === p.id ? { ...x, status: "failed" } : x)));
      problem(e);
    });
  }
  /** What the person wrote somewhere that is gone, to copy: the page has no other place for it. */
  const [lost, setLost] = useState<Toast[]>([]);
  const keepLost = (what: string, text: string) => {
    const id = Date.now() + Math.random();
    const said = (label: string) => setLost((all) => all.map((t) => (t.id === id ? { ...t, action: { ...t.action!, label } } : t)));
    setLost((all) => [...all, { id, text: `${what} What you wrote is still here.`, detail: [...text].length > 80 ? `${[...text].slice(0, 80).join("")}…` : text, problem: true, action: { label: "Copy", stays: true, run: () => void copyText(text).then(() => said("Copied"), () => said("Couldn't copy")) } }]);
  };
  // Before what follows takes them.
  useEffect(() => void (unsent.sending = pending.filter((p) => p.status !== "sent").map((p) => ({ stream: p.thread ?? p.channel, text: p.text }))), [pending]);
  /** The channels and threads there are, by what they are called. */
  const streams = useRef(new Map<string, string>());
  useEffect(() => {
    const now = new Map([...state.channels.map((c) => [c.id, `#${c.name}`] as const), ...state.threads.map((t) => [t.id, `“${t.title}”`] as const)]);
    for (const [id, name] of streams.current) {
      if (now.has(id)) continue;
      const words = unsent.take(id);
      setPending((all) => (all.some((p) => p.status !== "sent" && (p.thread ?? p.channel) === id) ? all.filter((p) => p.status === "sent" || (p.thread ?? p.channel) !== id) : all));
      setEditing((e) => (e?.what === "post" && e.channel.id === id ? undefined : e));
      if (words) keepLost(`${name} was deleted.`, words);
    }
    streams.current = now;
  }, [state.channels, state.threads]);
  const uploads = useUploads(worker, (id) => send.discard(id), problem);
  // Alto wants to restart the page. Only the page has a message the file hasn't taken, the files attached to one not
  // sent, and words whose place is gone, till their notice is closed; drafts are kept in this browser. For what else is open, a message being changed, say, Alto looks for itself.
  const onlyHere = useRef(false);
  onlyHere.current = pending.some((p) => p.status !== "sent") || uploads.uploads.length > 0 || lost.length > 0;
  useEffect(() => alto.onRestart(() => (onlyHere.current || !keepDrafts() ? false : undefined)), []);
  /** Says what is going on while it takes long, and then what went wrong, if anything did. */
  function busy(text: string, work: Promise<unknown>) {
    const id = Date.now();
    setToasts([{ id, text, busy: true }]);
    work.then(() => setToasts((all) => all.filter((t) => t.id !== id)), problem);
  }
  /** The menu it was picked in is closed: a toast says it. */
  const copy = (text: string) => {
    const id = Date.now();
    copyText(text).then(
      () => {
        setToasts([{ id, text: "Copied", good: true }]);
        setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), 1500);
      },
      () => setToasts([{ id, text: "Couldn't copy", problem: true }]),
    );
  };
  const invite = () => void alto.share(worker.id).catch(problem);

  /** A thread that has something new for the person: they follow it (they have a marker in it), or it mentions them. */
  const unreadThread = (t: Thread) => t.id !== thread?.id && (mentions.some((m) => m.stream === t.id) || (!!t.last && marks[t.id] !== undefined && t.last.author !== me && t.last.n > marks[t.id]!));
  /** The channel a stream is or is in. */
  const channelOf = (stream: string) => state.threads.find((t) => t.id === stream)?.channel ?? stream;
  const mentionsIn = (c: Channel) => mentions.filter((m) => channelOf(m.stream) === c.id).length;
  const unread = (c: Channel) => c.id !== channel?.id && ((!!c.last && c.last.author !== me && c.last.n > (marks[c.id] ?? 0)) || state.threads.some((t) => t.channel === c.id && unreadThread(t)));
  const alone = state.members.filter((m) => m.role).length <= 1;
  const nameOf = (id: string) => (state.members.find((m) => m.id === id) ?? state.agents.find((a) => a.id === id))?.name ?? "Someone";
  const sessions = useAgents(state, me, send);
  const agents = state.agents.filter((a) => a.endedAt === undefined);
  const working = agents.filter((a) => sessions.get(a.id)?.state === "working");
  const addAgent = isAdmin && agents.length < LIMITS.agents ? (channel: string) => setEditing({ what: "agent", channel }) : undefined;
  const cannotPost = !canEdit ? undefined : channel?.adminsOnly && !isAdmin ? `Only the owner and admins post in #${channel.name}.` : undefined;
  const canPost = canEdit && !cannotPost;
  const locked = !!thread?.locked && !isAdmin;
  const threads = state.threads.filter((t) => t.channel === channel?.id);
  const openThread = (id: string) => setOpened({ id });
  const openChannel = (id: string, message?: string) => {
    setPicked(id);
    setGoTo(message === undefined ? undefined : { id: message });
    setOpened(undefined);
  };
  // A mention that comes while the page is open says so, unless what it is in is in view; it goes once it is read, or after a while.
  const [news, setNews] = useState<Unread[]>([]);
  const known = useRef(new Set(mentions.map((m) => m.id))).current;
  useEffect(() => {
    const fresh = mentions.filter((m) => !known.has(m.id));
    for (const m of fresh) known.add(m.id);
    const elsewhere = fresh.filter((m) => m.stream !== channel?.id && m.stream !== thread?.id);
    if (elsewhere.length) setNews((all) => [...all, ...elsewhere].slice(-3));
  }, [mentions]);
  useEffect(() => {
    if (!news.length) return;
    const soon = setTimeout(() => setNews((all) => all.slice(1)), 8000);
    return () => clearTimeout(soon);
  }, [news]);
  const mentionToasts = news.filter((n) => mentions.some((m) => m.id === n.id)).map((n): Toast => {
    const inThread = state.threads.find((t) => t.id === n.stream);
    const c = state.channels.find((x) => x.id === channelOf(n.stream));
    return {
      id: n.n,
      text: `${nameOf(n.author)} mentioned you in ${inThread ? inThread.title : `#${c?.name}`}`,
      action: {
        label: "Show",
        run: () => {
          if (!c) return;
          openChannel(c.id, inThread ? undefined : n.id);
          setOpened(inThread && { id: inThread.id, goTo: { id: n.id } });
        },
      },
    };
  });
  const mentionable: Mentionable[] = [...state.members.filter((m) => m.role && m.id !== me).map((m) => ({ id: m.id, name: m.name ?? m.id, image: m.image })), ...agents.map((a) => ({ id: a.id, name: a.name, agent: true })), ...(isAdmin ? [{ id: EVERYONE, name: "everyone" }] : [])];
  const deletePost = (t: Thread) => channel?.forum && (isAdmin || !t.count);
  // Files let go over the open thread go there, anywhere else to the channel.
  const dropping = useFileDrop(
    (over) => {
      const at = over.closest<HTMLElement>("[data-stream]")?.dataset.stream ?? channel?.id;
      if (!canPost || !at) return undefined;
      return at === thread?.id ? (locked ? undefined : at) : channel?.forum ? undefined : at;
    },
    (stream, files) => uploads.add(stream, files),
  );
  /** What both views take, the channel's and the thread's. */
  const both = (id: string) => ({
    documents,
    send,
    touched: state.touched,
    read: marks[id] ?? 0,
    me,
    members: state.members,
    agents: state.agents,
    working,
    canWrite: canEdit,
    isAdmin,
    worker,
    problem,
    returned,
    mentionable,
    uploads: uploads.uploads.filter((u) => u.stream === id),
    dropping: dropping === id,
    onAttach: (files: File[]) => uploads.add(id, files),
    onRetryUpload: (u: Parameters<typeof uploads.retry>[0]) => (setToasts([]), void uploads.retry(u)),
    onRemoveUpload: uploads.remove,
    onSend: (text: string, replyTo?: string) => {
      const files = uploads.uploads.filter((u) => u.stream === id);
      post({ id: crypto.randomUUID(), channel: channel!.id, ...(id === channel!.id ? {} : { thread: id }), text, ...(replyTo ? { replyTo } : {}), ...(files.length ? { files } : {}), at: Date.now(), status: "sending" });
      uploads.sent(files.map((f) => f.id));
    },
    onArrived: (ids: string[]) => setPending((all) => all.filter((p) => !ids.includes(p.id))),
    onRetry: post,
    onEdit: (m: Message, text: string, at?: number) => run(send.edit(m.id, text, saw(at))),
    onLost: keepLost,
    onDelete: (m: Message) => setDeleting({ kind: "message", message: m }),
    onCopy: copy,
    onReact: (m: Message, emoji: string, on: boolean) => run(send.react(m.id, emoji, on)),
    onSeen: (m: { id: string; n: number }) => {
      // Sent before the stream is up, it waits for it.
      if (!shownInside() && m.n > (marks[id] ?? 0)) void send.seen(id, m.id).catch(() => {});
    },
    onInvite: invite,
  });
  /** What a delete is about to do: its question, its button and what goes. */
  function asks(d: Deleting): { title: string; action: string; about: string; run: () => Promise<unknown> } {
    // Kept while the connection is gone, it arrives late: what others wrote after what this page knew of holds it back then.
    const all = (key: string, ...n: (number | undefined)[]) => sawAll(Math.max(0, ...n.map((x) => x ?? 0)), heldBack.has(key));
    switch (d.kind) {
      case "channel":
        return { title: `Delete #${d.channel.name}?`, action: "Delete", about: d.channel.forum ? "Its posts are gone for everyone, for good." : "Its messages are gone for everyone, for good.", run: () => send.channelDelete(d.channel.id, all(d.channel.id, state.channels.find((c) => c.id === d.channel.id)?.last?.n, ...state.threads.filter((t) => t.channel === d.channel.id).map((t) => t.last?.n))) };
      case "category":
        return { title: `Delete ${d.category.name}?`, action: "Delete", about: "Its channels stay, above every category.", run: () => send.categoryDelete(d.category.id, saw()) };
      case "member":
        return { title: `Remove ${d.member.name ?? d.member.id}?`, action: "Remove", about: "They can't read or write here any more, and an invite link doesn't let them back in. Their messages stay.", run: () => send.kick(d.member.id, saw()) };
      case "agent":
        return { title: `Remove ${d.agent.name}?`, action: "Remove", about: `It can't read or write here any more. Its messages stay.${sessions.get(d.agent.id)?.startedHere ? " Its session ends." : ""}`, run: () => send.agentRemove(d.agent.id) };
      case "post":
      case "message": {
        const from = d.kind === "post" ? d.post : threads.find((t) => t.root === d.message.id);
        const root = d.kind === "post" ? d.post.root : d.message.id;
        const about = !from || (!channel?.forum && !from.count) ? "It's gone for everyone." : deletePost(from) ? "The post and its replies are gone for everyone, for good." : "Its words are gone for everyone. The replies stay.";
        return { title: from && channel?.forum && deletePost(from) ? "Delete this post?" : "Delete this message?", action: "Delete", about, run: () => send.delete(root, all(root, state.threads.find((t) => t.root === root)?.last?.n)) };
      }
    }
  }
  const asking = deleting && asks(deleting);
  const heldKey = (d: Deleting): string => {
    switch (d.kind) {
      case "channel":
        return d.channel.id;
      case "post":
        return d.post.root;
      case "message":
        return d.message.id;
      case "category":
      case "member":
      case "agent":
        return "";
    }
  };
  const remove = (d: Deleting, work: Promise<unknown>) =>
    void work.catch((e: unknown) => {
      if (refusedAs(e) === "changed") heldBack.add(heldKey(d));
      problem(e);
    });
  const panel = useRef<{ stay: boolean }>({ stay: false }).current;
  const toMembers = () => ((panel.stay = true), setOpened(undefined));

  return (
    <Stopped value={!!connection?.degraded && connection.status === "stopped"}>
      <Panels
        className="community"
        glassHeader
        toggles={{ right: false }}
        sizes={{ right: ["296px", "240px", "420px"] }}
        headers={{
          left: <CommunityMenu name={state.community.name} isAdmin={isAdmin} canInvite={rank === "owner"} onInvite={invite} onDownload={() => busy("Preparing a copy", downloadCopy(worker, state.community.name))} canImport={rank === "owner" && state.isNew} onImport={(file) => busy("Bringing the copy in", importCopy(send, file))} onSettings={() => setEditing({ what: "community" })} onNewChannel={() => setEditing({ what: "channel", category: null })} onNewCategory={() => setEditing({ what: "category" })} />,
          main: channel && <Bar key={channel.id} channel={channel} pins={state.pins.filter((p) => p.channel === channel.id).map((p) => p.message)} pinned={() => send.pinned(channel.id)} threads={channel.forum ? [] : threads} unreadThread={unreadThread} onThread={openThread} inThread={!!thread} onMembers={toMembers} nameOf={nameOf} onPinned={(id) => setGoTo({ id })} isAdmin={isAdmin} viewOnly={!canEdit} onEdit={() => setEditing({ what: "channel", channel, category: channel.category })} onAgent={addAgent && (() => addAgent(channel.id))} onDelete={() => setDeleting({ kind: "channel", channel })} onShare={invite} />,
          right: thread && channel ? (
            <ThreadHead
              thread={thread}
              forum={channel.forum}
              isAdmin={isAdmin}
              mine={canEdit && thread.by === me}
              onBack={toMembers}
              onEdit={() => setEditing({ what: "thread", thread })}
              onSolved={(solved) => void run(send.threadEdit(thread.id, { solved }, saw()))}
              onLocked={(locked) => void run(send.threadEdit(thread.id, { locked }, saw()))}
              onDelete={deletePost(thread) ? () => setDeleting({ kind: "post", post: thread }) : undefined}
            />
          ) : (
            "Members"
          ),
        }}
        left={
          <ChannelList
            categories={categories}
            inCategory={inCategory}
            open={channel?.id}
            unread={unread}
            mentions={mentionsIn}
            isAdmin={isAdmin}
            me={member}
            rank={rank}
            onOpen={(id) => openChannel(id)}
            onNew={(category) => setEditing({ what: "channel", category })}
            onNewCategory={() => setEditing({ what: "category" })}
            onEdit={(c) => setEditing({ what: "channel", channel: c, category: c.category })}
            onAgent={addAgent}
            onDelete={(c) => setDeleting({ kind: "channel", channel: c })}
            onRenameCategory={(category) => setEditing({ what: "category", category })}
            onDeleteCategory={(category) => setDeleting({ kind: "category", category })}
            onMove={(c, category, index) => void run(send.channelMove(c.id, category, index, { ...saw(), ...after(inCategory(category), c, index) }))}
            onMoveCategory={(c, index) => void run(send.categoryMove(c.id, index, { ...saw(), ...after(categories, c, index) }))}
            onInvite={rank === "owner" ? invite : undefined}
          />
        }
        right={thread && channel ? (
          <StreamView
            key={thread.id}
            {...both(thread.id)}
            place={{ id: thread.id, label: thread.title, hint: channel.forum ? "Reply to this post" : "Message this thread", slow: { channel: channel.id, seconds: isAdmin ? 0 : channel.slow } }}
            start={<ThreadStart thread={thread} tags={channel.tags} />}
            canPost={canPost && !locked}
            cannotPost={cannotPost ?? (canEdit && locked ? (channel.forum ? "This post is locked." : "This thread is locked.") : undefined)}
            pinned={NONE}
            goTo={opened?.goTo}
            firstRun={false}
            pending={pending.filter((p) => p.thread === thread.id)}
          />
        ) : <MemberList members={state.members} agents={state.agents} sessions={sessions} channels={ordered} nameOf={nameOf} onEditAgent={(agent) => setEditing({ what: "agent", agent })} onRemoveAgent={(agent) => setDeleting({ kind: "agent", agent })} onShowAgent={(id) => void run(alto.agents.show(sessions.get(id)!.id))} here={state.here} me={me} rank={rank} onAdmin={(m, on) => void run(send.setAdmin(m.id, on, saw()))} onRemove={(member) => setDeleting({ kind: "member", member })} />}
      >
        <ThreadPanel opened={opened} thread={thread?.id} panel={panel} onClosed={() => setOpened(undefined)} />
        {channel?.forum ? (
          <ForumView
            key={channel.id}
            channel={channel}
            posts={threads}
            open={thread?.id}
            read={marks[channel.id] ?? 0}
            marks={marks}
            me={me}
            unread={unreadThread}
            nameOf={nameOf}
            canPost={canPost}
            cannotPost={cannotPost}
            onOpen={(t) => openThread(t.id)}
            onNew={() => setEditing({ what: "post", channel })}
            onSeen={both(channel.id).onSeen}
          />
        ) : channel ? (
          <StreamView
            key={channel.id}
            {...both(channel.id)}
            place={{ id: channel.id, label: `#${channel.name}`, hint: `Message #${channel.name}`, slow: { channel: channel.id, seconds: isAdmin ? 0 : channel.slow } }}
            start={<ChannelStart channel={channel} />}
            canPost={canPost}
            cannotPost={cannotPost}
            goTo={goTo}
            pinned={new Set(state.pins.filter((p) => p.channel === channel.id).map((p) => p.message))}
            firstRun={rank === "owner" && alone && channel.id === state.community.welcome}
            pending={pending.filter((p) => p.channel === channel.id && !p.thread)}
            threads={new Map(threads.map((t) => [t.root, t]))}
            unreadThread={unreadThread}
            onPin={(m, on) => void run(send.pin(m.id, on, saw()))}
            onThread={(m) => {
              const from = threads.find((t) => t.root === m.id);
              if (from) openThread(from.id);
              else setEditing({ what: "threadNew", root: m });
            }}
          />
        ) : (
          <div className="alone">
            <p>{isAdmin ? "No channels yet. Make one to start talking." : "No channels yet."}</p>
            {isAdmin && (
              <button type="button" className="solid-btn" onClick={() => setEditing({ what: "channel", category: null })}>
                New channel
              </button>
            )}
          </div>
        )}
      </Panels>
      {editing?.what === "channel" && <ChannelDialog editing={editing} categories={categories} onClose={() => setEditing(undefined)} onDone={(id) => openChannel(id)} send={send} once={once} save={save} base={base.current} />}
      {editing?.what === "agent" && <AgentDialog agent={editing.agent} channel={editing.channel} channels={ordered} send={send} sessions={sessions} problem={(e) => void save(Promise.reject(e))} base={base.current} onClose={() => setEditing(undefined)} />}
      {editing?.what === "category" && <CategoryDialog category={editing.category} onClose={() => setEditing(undefined)} send={send} once={once} save={save} base={base.current} />}
      {editing?.what === "community" && <CommunityDialog name={state.community.name} about={state.community.about} removed={state.removed ?? {}} onBack={(id) => void run(send.unkick(id, saw()))} onClose={() => setEditing(undefined)} send={send} save={save} base={base.current} />}
      {editing?.what === "post" && (
        <PostDialog
          channel={state.channels.find((c) => c.id === editing.channel.id) ?? editing.channel}
          mentionable={mentionable}
          onClose={() => setEditing(undefined)}
          onPost={(dialog, title, tags, text) => tried(once(dialog, (id) => (sentHere(id), send.postNew(id, editing.channel.id, title, tags, text, saw()))).then(({ id }) => openThread(id)), problem)}
        />
      )}
      {editing?.what === "threadNew" && (
        <ThreadDialog
          name="Start a thread"
          action="Start"
          was={suggestedTitle(editing.root)}
          onClose={() => setEditing(undefined)}
          onSave={async (title) => {
            try {
              // Someone may have started one from it meanwhile: that one's id comes back.
              openThread((await send.threadNew(crypto.randomUUID(), editing.root.id, title === suggestedTitle(editing.root) ? null : title, saw())).id);
              return true;
            } catch (e) {
              problem(e);
              return false;
            }
          }}
        />
      )}
      {editing?.what === "thread" && (
        <ThreadDialog name={channel?.forum ? "Edit post" : "Rename thread"} action="Save" was={editing.thread.title} wasTags={editing.thread.tags} tags={channel?.forum ? channel.tags : undefined} onClose={() => setEditing(undefined)} onSave={(title, tags) => {
          const changes = { ...(title.trim() !== editing.thread.title && { title }), ...(channel?.forum && String(tags) !== String(editing.thread.tags) && { tags }) };
          return Object.keys(changes).length ? save(send.threadEdit(editing.thread.id, changes, saw(base.current.v))) : Promise.resolve(true);
        }} />
      )}
      <Confirm open={!!deleting} onOpenChange={(open) => !open && setDeleting(undefined)} title={asking?.title ?? ""} action={asking?.action ?? "Delete"} onAction={() => void (deleting && asking && remove(deleting, asking.run()))}>
        {asking?.about ?? ""}
      </Confirm>
      <Toasts connection={connection} canEdit={canEdit} toasts={[...lost, ...toasts, ...mentionToasts]} onClose={(id) => (setLost((all) => all.filter((t) => t.id !== id)), setToasts((all) => all.filter((t) => t.id !== id)), setNews((all) => all.filter((m) => m.n !== id)))} />
    </Stopped>
  );
}

/** A thread pins nothing. */
const NONE = new Set<string>();

/** Where something is put in `list`, by the one before it. */
const after = (list: { id: string }[], moved: { id: string }, index: number) => ({ after: index > 0 ? list.filter((t) => t.id !== moved.id).slice(0, index).at(-1)?.id ?? null : null });

/** Whether `work` worked; what went wrong is said. */
const tried = (work: Promise<unknown>, problem: (e: unknown) => void) =>
  work.then(
    () => true,
    (e: unknown) => (problem(e), false),
  );

/** For someone who was removed: only that, and what they wrote on this page and hadn't sent, to take with them. */
function Out() {
  const [words] = useState(() => unsent.all());
  if (!words.length) return <Alone>You were removed from this community.</Alone>;
  return (
    <div className="alone">
      <p role="alert">You were removed from this community. What you wrote and hadn't sent is still here.</p>
      <ul className="unsent" aria-label="What you wrote">
        {words.map((text, i) => (
          <li key={i} className="card">
            <p>{text}</p>
            <CopyButton text={text} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Alone({ children }: { children: string }) {
  return (
    <div className="alone" role="alert">
      <p>{children}</p>
    </div>
  );
}

/** The community Alto opened the app on, or one picked or made in Alto's file sheet. */
async function start(): Promise<{ worker?: LiveWorker; problem?: string }> {
  try {
    const id = (await alto.liveFile())?.actor ?? (await alto.files.open({ kind: "Community" }))?.ids[0];
    if (!id) return { problem: "Open a community from Alto's Home." };
    const worker = await alto.liveWorkers.open(id);
    openDrafts(worker.id);
    return { worker };
  } catch (e) {
    if (e instanceof CloudError && e.code === "signed-out") return { problem: "Sign in to open a community: it lives in your account, with its members." };
    return { problem: errorText(e) };
  }
}

void start().then(({ worker, problem }) => createRoot(document.getElementById("root")!).render(worker ? <LiveCommunity worker={worker} /> : <Alone>{problem ?? ""}</Alone>));
