// Community's Statewire host: one community's channels, messages and members for its pages, their commands, and the
// MCP server agents use, all one instance, served by @alto-os/sdk/statewire's statewireFile (communityHost). Everything
// lives in the file's SQLite (Store); the state is what every page shows, read from there when the host is built and
// kept in step by each command.
//
//   State      community.ts State: the community, its categories and channels (each with its newest message), its
//              members (Alto's people, with the file's admin list), who is here now, pins, read markers, unread
//              mentions, its agents, and who was removed. A page receives only its own person's markers, mentions and
//              agent sessions, and only the owner's receives the removed: the host's read filter (`filter`) picks them
//              out for each attach.
//   Documents  [<channel or thread id>] (keyed, STREAM_PROTOCOL): a stream's newest STREAM_SIZE messages (community.ts
//              Stream). The page asks for the channel it shows, and the thread beside it, with view, which includes them
//              for that attach and drops the ones before; older ones come from history, which answers and keeps nothing.
//   Tools      channels {}                              anyone on the file: the channels, in the sidebar's order
//              members {}                               anyone: who is in the community, and their role
//              read { channel, thread?, before?, upTo?, limit? }  anyone: a channel's or a thread's messages, newest
//                                                       last; a forum's posts
//              file { id }                              anyone: a file on a message (its bytes)
//              send { channel, thread?, text, replyTo?, id? }  owner, editors: a message; answers its id
//              edit { id, text }                        its author: new words for their message
//              delete { id }                            its author: their message goes ("Message deleted" if a
//                                                       reply quotes it)
//              react { id, emoji, on? }                 owner, editors: an emoji on a message, or off it again
//              thread { message, title }                owner, editors: a thread from a channel's message; answers its id
//              post.solve { thread }                    a post's author, or an agent they mention in it: marks it solved
//              export {}                                anyone but an agent: the whole community as one JSON document (copy.ts)
//   Events     message, post                            to each agent that hears it: where it is, never its words
//              bound                                    to an agent: its channels and rules, as it is added or changed
//
// Roles sit on Alto's: Alto's owner is the owner; an editor is a member, or an admin once the owner makes them one (the
// file's admin list); a viewer is a guest, who reads and writes nothing. The owner and admins make, change, order and
// delete channels and categories, post where only admins may, delete anyone's message, pin, lock threads, and remove
// people. A call through MCP is a member's at most, whoever's it is. Alto tells the file who joins and leaves
// (its LiveWorker's onAccess, handed over by Heard), which shows as a line in the welcome channel.
//
// Someone removed (kick) is refused from then on: the LiveWorker's doors answer them 403 (index.ts), and the pages they
// have open are ended here. Only the owner can take them off the file itself, so the owner's page does that when it
// next sees them in `removed`; until the owner lets them back in, being on the file again changes nothing.
//
// An agent is one agent session, added by the owner or an admin from their page (agentAdd). A call its session relays
// (Alto's caller().session) is the agent's, never its person's: it is recorded so, and reaches, for reads, writes and
// events alike, only the agent's channels, their threads, and where a person's message mentions it (`reaches`). A
// session that is no agent here, or no more, reaches nothing. Events name a message and leave out its words, which the
// agent reads: so none that was deleted or changed meanwhile gets to it. What agents write reaches no agent, so no two
// set each other off. An agent ends with its session (the LiveWorker's onSessionEnded), as it is removed, or once the
// person who added it can't write here any more.
//
// A message's files are uploaded first (files.ts), then named by the send that puts them on it.
//
// Ids come from whoever writes, so a command sent twice adds nothing. Hooks come from "react", which this package's
// build (apps/static-app.vite.ts) and scripts/app-stub.mjs read as tap's react-shim.
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type AltoClaims, type FileEvents, type Sql as FileSql } from "@alto-os/sdk/statewire";
import { getStateHost, readFilter, StatewireReject, useOnConnect, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { useEffect, useState } from "react";
import { AGENT_ID, AGENT_RULES, agentName, channelName, ID, LIMITS, moveChannel, place, siblings as inOrder, SLOW, STREAM_PROTOCOL, STREAM_SIZE, suggestedTitle, type Agent, type Category, type Channel, type Mention, type Message, type Pin, type Saw, type State, type Stream, type Thread } from "../../shared/community";
import { PARTS_CHARS, type CopyPart } from "../../shared/copy-format";
import { BadCopy, Import } from "./copy";
import type { Files } from "./files";
import { EVERYONE, EVERYONE_NAME, mentionsIn } from "../../shared/mentions";
import { useCommunityMcp } from "./mcp";
import { Store, type AccessEvent, type Person } from "./store";

export { Store, type AccessEvent, type Person } from "./store";
export type { State };
type ChannelSettings = { topic?: string; adminsOnly?: boolean; slow?: number; tags?: string[] };
export type Commands = {
  me(): { id: string; now: number };
  view(stream: string, thread?: string): Record<string, never>;
  seen(stream: string, id: string): { n: number };
  history(stream: string, before: string, limit?: number): Stream;
  message(id: string): Message | null;
  send(channel: string, id: string, text: string, replyTo?: string | null, files?: string[], thread?: string): { id: string };
  discard(file: string): Record<string, never>;
  edit(id: string, text: string, saw?: Saw): { id: string };
  delete(id: string, saw?: Saw): { deleted: string };
  react(id: string, emoji: string, on: boolean): { id: string };
  pin(id: string, on: boolean, saw?: Saw): { id: string };
  pinned(channel: string): Message[];
  threadNew(id: string, message: string, title: string | null, saw?: Saw): { id: string };
  postNew(id: string, channel: string, title: string, tags: string[], text: string, saw?: Saw): { id: string };
  threadEdit(id: string, changes: { title?: string; tags?: string[]; locked?: boolean; solved?: boolean }, saw?: Saw): { id: string };
  communityEdit(changes: { name?: string; about?: string }, saw?: Saw): Record<string, never>;
  channelNew(id: string, name: string, category: string | null, forum?: boolean, settings?: ChannelSettings, saw?: Saw): { id: string };
  channelEdit(id: string, changes: ChannelSettings & { name?: string }, saw?: Saw): { id: string };
  /** `after`, here and in categoryMove: the one it was put after, null for none; where that is still there, it says the place, not `index`. */
  channelMove(id: string, category: string | null, index: number, saw?: Saw & { after?: string | null }): { id: string };
  channelDelete(id: string, saw?: Saw): { deleted: string };
  categoryNew(id: string, name: string, saw?: Saw): { id: string };
  categoryRename(id: string, name: string, saw?: Saw): { id: string };
  categoryMove(id: string, index: number, saw?: Saw & { after?: string | null }): { id: string };
  categoryDelete(id: string, saw?: Saw): { deleted: string };
  importPart(copy: string, at: number, part: CopyPart): Record<string, never>;
  importDone(copy: string, parts: number): Record<string, never>;
  agentAdd(id: string, session: string, agent: { name: string; provider: string; channels: string[]; mode: Agent["mode"] }): { id: string };
  agentEdit(id: string, changes: { channels?: string[]; mode?: Agent["mode"] }, saw?: Saw): { id: string };
  agentRemove(id: string): { id: string };
  agentsGone(sessions: string[]): Record<string, never>;
  setAdmin(user: string, on: boolean, saw?: Saw): { user: string };
  kick(user: string, saw?: Saw): { user: string };
  unkick(user: string, saw?: Saw): { user: string };
};

/**
 * What the platform tells the file (Community's onAccess and onSessionEnded), handed to the host: each waits until the host listens, and
 * tell() settles once the host acted on it (or failed to: the platform then tells it again).
 */
export class Heard<T> {
  #listener?: (event: T) => unknown;
  #waiting: { event: T; done: () => void; fail: (e: unknown) => void }[] = [];

  tell(event: T): Promise<void> {
    return new Promise((done, fail) => {
      this.#waiting.push({ event, done, fail });
      this.#flush();
    });
  }

  listen(fn: (event: T) => unknown): () => void {
    this.#listener = fn;
    this.#flush();
    return () => {
      if (this.#listener === fn) this.#listener = undefined;
    };
  }

  #flush() {
    const fn = this.#listener;
    if (!fn) return;
    for (const w of this.#waiting.splice(0)) Promise.resolve().then(() => fn(w.event)).then(() => w.done(), w.fail);
  }
}

/** The file as the host reads and writes it. Community (index.ts) gives it. */
export interface CommunityFile {
  store: Store;
  /** Who is or was on the file, as Alto has them now (env.alto.people()). */
  people: () => Promise<Person[]>;
  /** Alto's word that someone's access changed (Community's onAccess), which the host acts on. */
  access: Heard<AccessEvent>;
  /** Alto's word that an agent session that had the file open ended (Community's onSessionEnded): its id. */
  sessionEnds: Heard<string>;
  /** The file's events (@alto-os/sdk/statewire's fileEvents), which agents hear. */
  events: FileEvents;
  /** The bytes of the files on messages. */
  files: Files;
  /** Runs `fn` as one change to the file: all of it, or, if it throws, nothing. */
  atomic: <T>(fn: () => T) => T;
}

const reject = (message: string, code: string): never => {
  throw new StatewireReject(message, { code });
};

/** What a caller is in the community: by their Alto role, and the file's admin list for an editor. */
type Rank = "owner" | "admin" | "member" | "guest";

/** One emoji, whole: a flag, a family or a skin tone is one too. */
export const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");

/** Seconds, as a person reads them: "12 s", "2 min". */
const wait = (s: number) => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`);

/** The agent session that relayed a call, or opened a subscription, if one did (Alto's caller().session): its id. */
const sessionOf = (who: { claims: unknown }): string | undefined => (who.claims as AltoClaims | undefined)?.session?.id;

const CommunityHost = resource((file: CommunityFile) => {
  const [state] = useStatewireState<State>(() => file.store.state());
  /** The streams some attach has asked for: their documents stay mounted and follow every change. */
  const [mounted] = useState(() => new Set<string>());
  /** One read filter per person (and whether they own the file), kept: its identity is what their attaches share. */
  const [filters] = useState(() => new Map<string, StatewireHost.Filter>());
  /** The pages somebody is at, and who: each says so as it attaches. */
  const [at] = useState(() => new Map<StatewireHost.Attach, string>());
  /** Each person's open pages, by connection: what ends when they are removed. */
  const [open] = useState(() => new Map<string, Map<string, StatewireHost.Attach | undefined>>());

  const rankOf = (ctx: StatewireHost.Ctx): Rank => {
    const roles = (ctx.caller.claims as AltoClaims).roles;
    if (!canWrite(roles)) return "guest";
    // Through MCP, a member, whoever's call it is.
    if (ctx.caller.connection?.endpoint === "mcp") return "member";
    if (roles.includes("owner")) return "owner";
    return state.members.some((m) => m.id === ctx.caller.auth && m.admin) ? "admin" : "member";
  };
  const isAdmin = (ctx: StatewireHost.Ctx) => {
    const rank = rankOf(ctx);
    return rank === "owner" || rank === "admin";
  };
  const admin = (ctx: StatewireHost.Ctx, what: string) => {
    if (!isAdmin(ctx)) reject(`Only the owner and admins ${what}.`, "forbidden");
  };
  /** The agent a call is from, or none for a person's own. A session that is no agent here is refused, whoever's it is. */
  const agentOf = (caller: StatewireHost.Caller): Agent | undefined => {
    const session = sessionOf(caller);
    if (session === undefined) return undefined;
    const id = file.store.agentIn(session, String(caller.auth));
    return state.agents.find((a) => a.id === id) ?? reject("Your session is no agent in this community, or no more. The owner or an admin adds it there: Add an agent, in a channel's menu.", "not-added");
  };
  /** Whether an agent reaches a channel, or a thread of it: one of its own, or where a person's message mentions it. */
  const reaches = (a: Agent, channel: string, thread?: string) => a.channels.includes(channel) || file.store.named(a.id).some((n) => n.channel === channel && n.thread === (thread ?? null));
  /** Refuses an agent's call where it doesn't reach. */
  const within = (caller: StatewireHost.Caller, channel: string, thread?: string) => {
    const a = agentOf(caller);
    if (a && !reaches(a, channel, thread)) reject("You reach only your own channels and where someone mentions you. channels lists them.", "out-of-reach");
  };
  /** Who a call writes as, once they may: an agent as itself, never as its person. */
  const writer = (ctx: StatewireHost.Ctx, what: string): { id: string; kind: "person" | "agent" } => {
    if (!canWrite(ctx)) reject(`Guests read the community; only members ${what}.`, "forbidden");
    // Removed after the LiveWorker's door let this call in (index.ts).
    if (file.store.isRemoved(String(ctx.caller.auth))) reject("You were removed from this community.", "removed");
    const a = agentOf(ctx.caller);
    return a ? { id: a.id, kind: "agent" } : { id: String(ctx.caller.auth), kind: "person" };
  };
  /** `what` changed (Store.note), by the page that sent this. */
  const note = (saw: Saw | undefined, ...what: string[]) => {
    for (const w of what) file.store.note(w, typeof saw?.page === "string" ? saw.page : "");
    state.v = file.store.v;
  };
  /** Refuses a command that comes after somebody else changed `what`. A page from before Saw, and an agent, name nothing, and theirs goes. */
  const unchanged = (saw: Saw | undefined, what: string, why: string) => {
    if (saw && file.store.changedSince(what, saw)) reject(why, "changed");
  };
  /** As `unchanged`, for a change to several parts of `what`: it names every one somebody else changed, as the next try goes over all of them. `one`: the sentence for one alone. */
  const unchangedParts = <P extends string>(saw: Saw | undefined, what: string, parts: P[], names: Record<P, string>, one: (part: P) => string) => {
    const held = saw ? parts.filter((part) => file.store.changedSince(`${what}:${part}`, saw)) : [];
    if (held.length) reject(held.length === 1 ? one(held[0]!) : `Someone changed its ${new Intl.ListFormat("en").format(held.map((part) => names[part]))} since, so they stay.`, "changed");
    note(saw, ...parts.map((part) => `${what}:${part}`));
  };
  /** When each open page connected. */
  const [since] = useState(() => new Map<string, number>());
  /** How old a press may be before what others wrote meanwhile counts. */
  const LATE_MS = 10_000;
  /**
   * Whether a delete comes long after it was pressed: kept while the connection was gone, or slower than any line is. Only
   * then newer words hold it back; otherwise nobody could delete a channel that someone keeps writing in.
   */
  const isLate = (ctx: StatewireHost.Ctx, saw: Saw | undefined): saw is Saw =>
    typeof saw?.at === "number" && (Date.now() - saw.at > LATE_MS || saw.at < (since.get(ctx.caller.connection?.id ?? "") ?? 0));

  /** Refuses someone who may not write in `c`, whoever's turn it is. */
  const mayPost = (ctx: StatewireHost.Ctx, c: Channel) => {
    if (c.adminsOnly && !isAdmin(ctx)) reject(`Only the owner and admins post in #${c.name}.`, "admins-only");
  };
  /** Refuses a new message in `c` by `user` who may not write there, or not yet. */
  const poster = (ctx: StatewireHost.Ctx, c: Channel, user: string) => {
    mayPost(ctx, c);
    if (!c.slow || isAdmin(ctx)) return;
    const left = Math.ceil((file.store.slowSend(user, c.id) + c.slow * 1000 - Date.now()) / 1000);
    if (left > 0) reject(`#${c.name} is in slow mode. You can write again in ${wait(left)}.`, "slow");
  };
  /** `user` wrote in `c`: slow mode counts from now. */
  const posted = (ctx: StatewireHost.Ctx, c: Channel, user: string) => {
    if (c.slow && !isAdmin(ctx)) file.store.setSlowSend(user, c.id, Date.now());
  };
  /** The message `id`, there and not deleted. */
  const messageOfId = (id: unknown): Message => {
    const m = (typeof id === "string" && file.store.message(id)) || reject("No such message.", "not-found");
    if (m.deleted) reject("This message was deleted.", "deleted");
    return m;
  };
  const checkId = (id: unknown, what: string): string => {
    if (typeof id !== "string" || !ID.test(id)) reject(`A ${what}'s id is 1 to 40 letters, digits, dashes or underscores.`, "bad-id");
    return id as string;
  };
  /** The channel `ref` names: its id, or its name with or without the #. */
  const channelOf = (ref: unknown): Channel => {
    const name = typeof ref === "string" ? channelName(ref.replace(/^#/, "")) : "";
    return state.channels.find((c) => c.id === ref) ?? state.channels.find((c) => c.name === name) ?? reject("No such channel here. channels lists them.", "not-found");
  };
  const threadOf = (id: unknown): Thread => state.threads.find((t) => t.id === id) ?? reject("No such thread or post here.", "not-found");
  /** The stream `ref` names: a thread by its id, else a channel (a thread's own has it as `channel`). */
  const streamOf = (ref: unknown): { id: string; channel: string; thread?: Thread } => {
    const thread = state.threads.find((t) => t.id === ref);
    if (thread) return { id: thread.id, channel: thread.channel, thread };
    const c = channelOf(ref);
    return { id: c.id, channel: c.id };
  };
  /** Tags as they are kept: trimmed, each once. `from`: the ones a post may have. */
  const tagsOf = (raw: unknown, from?: string[]): string[] => {
    if (!Array.isArray(raw) || raw.some((t) => typeof t !== "string")) reject("Tags are a list of words.", "bad-tags");
    const tags = [...new Set((raw as string[]).map((t) => t.trim()).filter(Boolean))];
    if (tags.length > LIMITS.tags) reject(`A forum has at most ${LIMITS.tags} tags.`, "full");
    if (tags.some((t) => [...t].length > LIMITS.tag)) reject(`A tag is at most ${LIMITS.tag} characters.`, "too-long");
    const no = from && tags.find((t) => !from.includes(t));
    if (no) reject(`This forum has no tag "${no}".`, "bad-tags");
    return tags;
  };
  const categoryOf = (id: unknown): Category => state.categories.find((c) => c.id === id) ?? reject("No such category here.", "not-found");
  /** A message's words; one with files needs none. */
  const words = (text: unknown, files: boolean): string => {
    if (typeof text !== "string" || (!text.trim() && !files)) reject("Write something first.", "empty");
    if ([...(text as string)].length > LIMITS.chars) reject(`A message is at most ${LIMITS.chars.toLocaleString("en")} characters.`, "too-long");
    return (text as string).trim();
  };
  /** The uploads a new message takes, checked: the sender's own, whole, and on no message yet. */
  const uploads = (ids: unknown, user: string): string[] => {
    if (ids == null) return [];
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length) reject("files is a list of uploaded files' ids, each once.", "bad-files");
    const list = ids as unknown[];
    if (list.length > LIMITS.files) reject(`A message takes at most ${LIMITS.files} files.`, "too-many");
    for (const id of list) {
      const f = typeof id === "string" ? file.store.file(id) : undefined;
      if (!f?.done || f.dropped || f.message !== null || f.author !== user) reject("A file on this message isn't here any more. Attach it again.", "no-file");
    }
    return list as string[];
  };
  /** A channel's name as it is kept, checked: not empty, not too long, not another channel's. */
  const nameFor = (raw: unknown, self?: string): string => {
    const name = typeof raw === "string" ? channelName(raw) : "";
    if (!name) reject("A channel's name needs a letter or a digit.", "bad-name");
    if ([...name].length > LIMITS.name) reject(`A channel's name is at most ${LIMITS.name} characters.`, "bad-name");
    if (state.channels.some((c) => c.name === name && c.id !== self)) reject(`There is a #${name} already.`, "taken");
    return name;
  };
  const text = (raw: unknown, max: number, what: string, required = false): string => {
    if (typeof raw !== "string" || (required && !raw.trim())) reject(`${what} needs some words.`, "empty");
    const t = (raw as string).trim();
    if ([...t].length > max) reject(`${what} is at most ${max} characters.`, "too-long");
    return t;
  };

  /** Stream `id`'s document, read again from the file, for the attaches that include it. */
  const remount = (id: string) => {
    if (!mounted.has(id)) return;
    const { channel, thread } = streamOf(id);
    getStateHost(state)!.mount(STREAM_PROTOCOL, file.store.stream(channel, thread, undefined, STREAM_SIZE), { key: [id] });
  };
  const unmount = (id: string) => {
    if (mounted.delete(id)) getStateHost(state)!.unmount(STREAM_PROTOCOL, [id]);
  };
  /** Message `m` changed or went: its stream's document, those of threads that show it at their top, and pages that have it from further back. */
  const changed = (m: Message) => {
    remount(m.thread ?? m.channel);
    for (const id of file.store.threadsShowing(m.id)) remount(id);
    // After the documents: a page that hears of it has them as they are now.
    state.touched = [...state.touched.slice(-19), { id: m.id, stream: m.thread ?? m.channel, v: (state.touched.at(-1)?.v ?? 0) + 1 }];
  };
  /** A thread's count and newest message, after one came or went. */
  const recount = (id: string) => {
    const t = threadOf(id);
    const [now] = file.store.threads(id);
    t.count = now!.count;
    if (now!.last) t.last = now!.last;
    else delete t.last;
  };
  /** Their marker in a stream, moved on to message `n`. */
  const mark = (user: string, stream: string, id: string, n: number) => {
    file.store.setRead(user, stream, id, n);
    // Through the state each time: what `??=` answers is the plain object it set, whose changes no page would hear.
    state.reads[user] ??= {};
    state.reads[user]![stream] = Math.max(state.reads[user]![stream] ?? 0, n);
    if (!state.mentions[user]?.some((m) => m.stream === stream && m.n <= n)) return;
    file.store.readUnread(user, stream, n);
    unreadAgain(user);
  };
  /** Someone's unread mentions, read again from the file. */
  const unreadAgain = (user: string) => {
    const now = file.store.unread(user)[user];
    if (now) state.mentions[user] = now;
    else delete state.mentions[user];
  };
  /** After messages went: whoever had one of them unread. */
  const unreadGone = () => {
    const now = file.store.unread();
    for (const user of Object.keys(state.mentions)) if ((now[user]?.length ?? 0) !== state.mentions[user]!.length) unreadAgain(user);
  };
  /** Who `raw` mentions, written by the caller: people on the file, its agents, and everyone for an admin; `had` stay while they are written. */
  const mentioned = (ctx: StatewireHost.Ctx, raw: string, had: Mention[] = []): Mention[] =>
    mentionsIn(raw, [...(isAdmin(ctx) ? [{ id: EVERYONE, name: EVERYONE_NAME }] : []), ...state.members.filter((m) => m.role).map((m) => ({ id: m.id, name: m.name ?? m.id })), ...live().map((a) => ({ id: a.id, name: a.name })), ...had.map((m) => ({ id: m.id, name: m.as }))]);
  /**
   * Message `id` by `author` mentions these, and no one else: each who hasn't read past it has it to read. A page says so
   * once for a message, however often its words change.
   */
  const tell = (mentions: Mention[], id: string, author: string, stream: string, n: number) => {
    const all = mentions.some((m) => m.id === EVERYONE);
    const named = new Set(state.members.filter((m) => m.role && m.id !== author && (all || mentions.some((x) => x.id === m.id))).map((m) => m.id));
    const had = Object.keys(state.mentions).filter((user) => state.mentions[user]!.some((m) => m.id === id));
    for (const user of had.filter((u) => !named.has(u))) {
      file.store.dropUnread(user, id);
      unreadAgain(user);
    }
    for (const user of named) {
      if (had.includes(user) || (state.reads[user]?.[stream] ?? 0) >= n) continue;
      file.store.addUnread(user, id);
      unreadAgain(user);
    }
  };
  /** The agents that are here now. */
  const live = () => state.agents.filter((a) => a.endedAt === undefined);
  /**
   * What a person wrote (message `id`, or a new post's first) or changed reaches the agents that hear it, each through an
   * event of its own: one whose name is new in it, and as it is `fresh`, one that hears everything in the channel. A
   * mention of everyone is people's.
   */
  const hear = (mentions: Mention[], id: string, channel: string, thread: string | undefined, fresh?: "message" | "post") => {
    for (const a of live()) {
      const named = mentions.some((m) => m.id === a.id);
      const had = file.store.isNamed(a.id, id);
      if (named !== had) file.store.setNamed(a.id, id, named);
      if (!(named && !had) && !(fresh && a.mode === "all" && a.channels.includes(channel))) continue;
      const place = { session: state.sessions[a.by]![a.id]!, channel, at: Date.now(), mentionsYou: named };
      if (fresh === "post") file.events.emit("post", { ...place, thread: id });
      else file.events.emit("message", { ...place, ...(thread === undefined ? {} : { thread }), id });
    }
  };
  /** Tells an agent where it is and what it may do there. */
  const sayBound = (a: Agent) =>
    file.events.emit("bound", { session: state.sessions[a.by]![a.id]!, name: a.name, channels: a.channels.flatMap((id) => state.channels.filter((c) => c.id === id).map((c) => ({ id, name: c.name }))), hears: a.mode, rules: AGENT_RULES, at: a.at });
  /** An agent goes: refused from now on. `gone`: its session ended too, or has the community open no longer. */
  const endAgent = (a: Agent, gone = false) => {
    a.endedAt ??= Date.now();
    file.store.setAgent(a, gone);
    if (gone && state.sessions[a.by]) delete state.sessions[a.by]![a.id];
  };
  /** The channels an agent is given, checked. */
  const channelsFor = (raw: unknown): string[] => {
    if (!Array.isArray(raw) || !raw.length) reject("Pick at least one channel for it.", "no-channel");
    return [...new Set((raw as unknown[]).map((id) => state.channels.find((c) => c.id === id)?.id ?? reject("One of those channels is gone.", "not-found")))];
  };
  const modeFor = (raw: unknown): Agent["mode"] => (raw === "all" || raw === "mentions" ? raw : reject("An agent hears mentions, or all.", "bad-mode"));
  /** An id for a new thread: no channel's or thread's, since both name streams. */
  const freshStream = (id: string) => {
    if (state.channels.some((c) => c.id === id) || state.threads.some((t) => t.id === id)) reject("That id is taken. Send a new one.", "taken");
  };
  const roomForThread = () => {
    if (state.threads.length >= LIMITS.threads) reject(`A community has at most ${LIMITS.threads.toLocaleString("en")} threads and posts. Delete old posts first.`, "full");
  };
  /** A channel's newest message, after one came or went. */
  const relast = (c: Channel) => {
    const next = file.store.lastOf({ ...c });
    if (next.last) c.last = next.last;
    else delete c.last;
  };
  const siblings = (category: string | null) => inOrder(state.channels, category);
  /** Where `moved` goes in `list`: after the one it was put after, while that is there. */
  const indexIn = (list: { id: string }[], moved: { id: string }, index: number, after: unknown): number => {
    if (after === null) return 0;
    const at = list.filter((t) => t.id !== moved.id).findIndex((t) => t.id === after);
    return at < 0 ? index : at + 1;
  };
  /** Who is or was on the file, as Alto has them now, with the file's word on each. */
  const refresh = () =>
    file.people().then(
      (people) => commands.as(commands.self).people(people),
      () => {},
    );
  /** A line in the welcome channel: someone joined, left or was removed. */
  const line = (user: string, what: "joined" | "left" | "removed", at: number) => {
    const c = state.channels.find((ch) => ch.id === state.community.welcome) ?? state.channels[0];
    if (!c) return;
    file.store.addMessage({ id: `${what}-${user.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16)}-${at}`, channel: c.id, authorKind: "system", author: user, text: what, at });
    relast(c);
    remount(c.id);
  };

  /** Refuses a copy in a community that is in use, and what came of it so far goes. */
  const onlyNew = () => {
    if (file.store.isNew()) return;
    file.store.dropParts();
    reject("A copy goes into a new community. This one has messages, channels or agents of its own already.", "not-new");
  };

  /** The n of message `id`, which `what` says is in stream `stream`. */
  const orderOf = (id: unknown, stream: string, what: string): number => {
    const m = typeof id === "string" ? file.store.message(id) : undefined;
    return m && (m.thread ?? m.channel) === stream ? m.n : reject(`${what} names a message of this channel or thread.`, "not-found");
  };

  /** A channel's name and settings once `changes` are made: every part checked before any is taken. */
  const settingsOf = (c: Channel, changes?: ChannelSettings & { name?: string }) => {
    if (changes?.tags !== undefined && !c.forum) reject("Only a forum has tags.", "not-forum");
    return {
      name: changes?.name !== undefined ? nameFor(changes.name, c.id) : c.name,
      topic: changes?.topic !== undefined ? text(changes.topic, LIMITS.topic, "A topic") : c.topic,
      adminsOnly: changes?.adminsOnly !== undefined ? changes.adminsOnly === true : c.adminsOnly,
      slow: changes?.slow !== undefined ? (SLOW.find((s) => s === changes.slow) ?? reject(`Slow mode waits ${SLOW.map(wait).join(", ")}.`, "bad-slow")) : c.slow,
      tags: changes?.tags !== undefined ? tagsOf(changes.tags) : [...c.tags],
    };
  };
  /** Gives a message other words, for its author. */
  const reword = (ctx: StatewireHost.Ctx, m: Message, raw: string, saw?: Saw) => {
    const kept = words(raw, !!m.files);
    if (kept === m.text) return;
    const mentions = mentioned(ctx, kept, m.mentions);
    if (saw && file.store.editedSince(m.id, saw)) reject("This message was changed somewhere else since, so it stays.", "changed");
    file.store.edit(m.id, kept, mentions, Date.now(), typeof saw?.page === "string" ? saw.page : "");
    state.v = file.store.v;
    tell(mentions, m.id, m.author, m.thread ?? m.channel, m.n);
    if (m.authorKind === "person") hear(mentions, m.id, m.channel, m.thread);
    changed(m);
  };

  const commands = useStatewireCommands({
    /** The caller's own id, which the page reads its markers and name by, and the file's clock (Saw's `at`). One the member list doesn't have yet is looked up. */
    me() {
      const id = String(this.caller.auth);
      if (!state.members.some((m) => m.id === id && m.role)) void refresh();
      return { id, now: Date.now() };
    },
    /** The caller's attach follows stream `stream`, and the thread beside it, from now on, and the ones before no longer. */
    view(stream: string, thread?: string) {
      const ids = [streamOf(stream).id, ...(thread == null ? [] : [threadOf(thread).id])];
      for (const id of ids)
        if (!mounted.has(id)) {
          mounted.add(id);
          remount(id);
        }
      for (const other of mounted) if (!ids.includes(other)) this.attach.exclude(STREAM_PROTOCOL, [other]);
      for (const id of ids) this.attach.include(STREAM_PROTOCOL, [id]);
      return {};
    },
    /** The caller has read stream `stream` up to message `id`: their marker moves there, never back. From a page they are at (contextChanged): one that is only a picture of the file reads nothing for them. */
    seen(stream: string, id: string) {
      if (!at.has(this.attach)) return reject("Only a page somebody is at has read something.", "not-here");
      const s = streamOf(stream);
      const m = typeof id === "string" ? file.store.message(id) : undefined;
      // A forum is read up to its newest post, whose first message is in the post; a thread with no reply yet, up to its root.
      const here = m && (m.thread ?? m.channel) === s.id;
      if (!m || !(here || m.id === s.thread?.root || (m.channel === s.id && m.id === m.thread))) return reject("No such message in this channel.", "not-found");
      const user = String(this.caller.auth);
      if ((state.reads[user]?.[s.id] ?? 0) < m.n) mark(user, s.id, m.id, m.n);
      return { n: state.reads[user]![s.id]! };
    },
    history(stream: string, before: string, limit = STREAM_SIZE) {
      const s = streamOf(stream);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > STREAM_SIZE) reject(`limit is 1 to ${STREAM_SIZE}.`, "bad-limit");
      return file.store.stream(s.channel, s.thread, orderOf(before, s.id, "before"), limit);
    },
    /** One message as it is now, or null once it is gone: for a page showing one from further back (`touched`). */
    message(id: string) {
      return (typeof id === "string" && file.store.message(id)) || null;
    },
    send(channel: string, id: string, raw: string, replyTo?: string | null, files?: string[], inThread?: string) {
      const me = writer(this, "write");
      const c = channelOf(channel);
      const thread = inThread == null ? undefined : threadOf(inThread);
      if (thread && thread.channel !== c.id) reject(`That thread isn't in #${c.name}.`, "not-found");
      within(this.caller, c.id, thread?.id);
      const stream = thread?.id ?? c.id;
      checkId(id, "message");
      const had = file.store.message(id);
      if (had) return (had.thread ?? had.channel) === stream && had.author === me.id ? { id } : reject("That id is another message's. Send a new one.", "taken");
      if (c.forum && !thread) reject(`#${c.name} is a forum: it takes posts, and messages in them (thread).`, "forum");
      if (thread?.locked && !isAdmin(this)) reject(c.forum ? "This post is locked." : "This thread is locked.", "locked");
      const user = me.id;
      poster(this, c, user);
      const attached = uploads(files, user);
      const kept = words(raw, attached.length > 0);
      const answered = replyTo == null ? undefined : file.store.message(replyTo);
      if (replyTo != null && (!answered || (answered.thread ?? answered.channel) !== stream)) reject("replyTo names a message of the same channel or thread.", "bad-reply-to");
      const mentions = mentioned(this, kept);
      const n = file.store.addMessage({ id, channel: c.id, ...(thread ? { thread: thread.id } : {}), authorKind: me.kind, author: user, text: kept, at: Date.now(), files: attached, mentions, ...(replyTo != null ? { replyTo } : {}) });
      posted(this, c, user);
      if (thread) recount(thread.id);
      else c.last = { id, n, author: user };
      // What they wrote, they have read.
      if (me.kind === "person") mark(user, stream, id, n);
      tell(mentions, id, user, stream, n);
      if (me.kind === "person") hear(mentions, id, c.id, thread?.id, "message");
      remount(stream);
      return { id };
    },
    /** An upload the caller took off before sending it. */
    discard(id: string) {
      writer(this, "add files");
      if (typeof id === "string" && file.store.file(id)?.author === this.caller.auth) {
        file.store.dropFile(id);
        void file.files.sweep();
      }
      return {};
    },
    edit(id: string, raw: string, saw?: Saw) {
      const me = writer(this, "edit");
      const m = messageOfId(id);
      within(this.caller, m.channel, m.thread);
      if (m.authorKind !== me.kind || m.author !== me.id) reject("Only its author edits a message.", "forbidden");
      reword(this, m, raw, saw);
      return { id };
    },
    delete(id: string, saw?: Saw) {
      const me = writer(this, "delete messages");
      const m = typeof id === "string" ? file.store.message(id) : undefined;
      // One already gone answers as deleted: a retry after a lost answer isn't an error.
      if (!m) return { deleted: String(id) };
      within(this.caller, m.channel, m.thread);
      if (!isAdmin(this) && (m.authorKind !== me.kind || m.author !== me.id)) reject("Only its author, the owner and admins delete a message.", "forbidden");
      const from = state.threads.find((t) => t.root === id);
      const c = channelOf(m.channel);
      // A post goes whole with its first message, unless others answered and it isn't an admin who deletes it. A thread
      // nobody wrote in goes with the message it started from.
      const whole = from && (from.count === 0 || (c.forum && isAdmin(this)));
      if (m.deleted && !whole) return { deleted: id };
      if (isLate(this, saw)) {
        if (whole && !from.count && !c.forum) unchanged(saw, `thread:${from.id}`, "Someone started a thread there since, so it stays.");
        if (whole && file.store.wroteSince("thread_id", from.id, saw)) reject("Someone wrote there since, so it stays.", "changed");
        if (file.store.editedSince(id, saw)) reject("That message was changed since, so it stays.", "changed");
      }
      if (whole) {
        file.store.removeThread(from.id);
        const gone = from.id;
        state.threads = state.threads.filter((t) => t.id !== gone);
        for (const marks of Object.values(state.reads)) delete marks[gone];
        unmount(gone);
      }
      file.store.delete(id);
      void file.files.sweep();
      state.pins = state.pins.filter((p) => p.message !== id);
      unreadGone();
      relast(c);
      if (whole && c.forum) return { deleted: id };
      if (m.thread) recount(m.thread);
      // A thread named by the message's first words doesn't keep them.
      const left = state.threads.find((t) => t.root === id);
      if (left?.suggested) {
        left.title = "Deleted message";
        delete left.suggested;
        file.store.setThread(left);
      }
      changed(m);
      return { deleted: id };
    },
    /** `title`: null for the suggested one, the message's first words. */
    threadNew(id: string, message: string, title: string | null, saw?: Saw) {
      const me = writer(this, "start threads");
      const m = messageOfId(message);
      const c = channelOf(m.channel);
      within(this.caller, m.channel, m.thread);
      mayPost(this, c);
      // Two people start one from the same message: it is the same thread.
      const had = state.threads.find((t) => t.root === m.id);
      if (had) return { id: had.id };
      if (m.thread || m.authorKind === "system") reject("A thread starts from a message in a channel.", "bad-root");
      // Outside its channels an agent reaches only a thread whose first message mentions it.
      if (me.kind === "agent" && !state.agents.some((a) => a.id === me.id && a.channels.includes(c.id)) && !file.store.isNamed(me.id, m.id)) reject("Outside your channels, start a thread only from a message that mentions you.", "out-of-reach");
      freshStream(checkId(id, "thread"));
      roomForThread();
      const user = me.id;
      const suggested = suggestedTitle(m);
      const named = text(title ?? suggested, LIMITS.title, "A thread's title", true);
      const t: Thread = { id, channel: c.id, root: m.id, title: named, ...(suggested.startsWith(named) ? { suggested: true as const } : {}), by: user, at: Date.now(), count: 0, locked: false, solved: false, tags: [] };
      file.store.addThread(t);
      state.threads.push(t);
      note(saw, `thread:${id}:title`);
      if (me.kind === "person") mark(user, id, m.id, m.n);
      return { id };
    },
    postNew(id: string, channel: string, title: string, tags: string[], raw: string, saw?: Saw) {
      const user = writer(this, "post").id;
      const c = channelOf(channel);
      checkId(id, "post");
      const had = state.threads.find((t) => t.id === id);
      if (had && had.channel === c.id && had.root === id && had.by === user) {
        // Sent again after its answer was lost, it is as it was sent last, unless somebody else changed it meanwhile.
        if (saw && (file.store.changedSince(`thread:${id}`, { v: 0, page: saw.page }) || file.store.editedSince(id, { v: 0, page: saw.page }))) return { id };
        const next = { title: text(title, LIMITS.title, "A post's title", true), tags: tagsOf(tags, c.tags) };
        reword(this, messageOfId(id), raw, saw);
        Object.assign(had, next);
        file.store.setThread(had);
        return { id };
      }
      if (!c.forum) reject(`#${c.name} takes messages, not posts.`, "not-forum");
      freshStream(id);
      if (file.store.message(id)) reject("That id is taken. Send a new one.", "taken");
      roomForThread();
      poster(this, c, user);
      const t: Thread = { id, channel: c.id, root: id, title: text(title, LIMITS.title, "A post's title", true), by: user, at: Date.now(), count: 0, locked: false, solved: false, tags: tagsOf(tags, c.tags) };
      const kept = words(raw, false);
      const mentions = mentioned(this, kept);
      const n = file.store.addMessage({ id, channel: c.id, thread: id, authorKind: "person", author: user, text: kept, at: t.at, mentions });
      file.store.addThread(t);
      posted(this, c, user);
      state.threads.push({ ...t, last: { id, n, at: t.at, author: user } });
      note(saw, `thread:${id}:title`);
      c.last = { id, n, author: user };
      mark(user, c.id, id, n);
      mark(user, id, id, n);
      tell(mentions, id, user, id, n);
      hear(mentions, id, c.id, id, "post");
      return { id };
    },
    threadEdit(id: string, changes: { title?: string; tags?: string[]; locked?: boolean; solved?: boolean }, saw?: Saw) {
      const me = writer(this, "change threads");
      const t = threadOf(id);
      const c = channelOf(t.channel);
      within(this.caller, t.channel, t.id);
      // An agent makes no posts: it solves one (post.solve) whose author asks it to.
      if (me.kind === "agent" && !file.store.isAskedIn(me.id, t.id, t.by)) reject("Only when the post's author asks you to, in a message there that mentions you.", "forbidden");
      if (me.kind === "person" && !isAdmin(this) && t.by !== me.id) reject("Only who started it, the owner and admins change it.", "forbidden");
      if (changes?.locked !== undefined) admin(this, "lock and unlock");
      const next = { title: t.title, tags: [...t.tags], locked: t.locked, solved: t.solved };
      if (changes?.title !== undefined) next.title = text(changes.title, LIMITS.title, "A title", true);
      if ((changes?.tags !== undefined || changes?.solved !== undefined) && !c.forum) reject("Only a forum's posts have tags and are solved.", "not-forum");
      if (changes?.tags !== undefined) next.tags = tagsOf(changes.tags, c.tags);
      if (changes?.locked !== undefined) next.locked = changes.locked === true;
      if (changes?.solved !== undefined) next.solved = changes.solved === true;
      const parts = (["title", "tags", "locked", "solved"] as const).filter((part) => JSON.stringify(next[part]) !== JSON.stringify(t[part]));
      unchangedParts(saw, `thread:${t.id}`, parts, { title: "title", tags: "tags", locked: "lock", solved: "solved mark" }, (part) => (part === "title" ? `Someone renamed it since, so it stays “${t.title}”.` : "Someone changed that since, so it stays."));
      // Cut shorter, they are the message's first words still; any other title is the person's own.
      if (!t.title.startsWith(next.title)) delete t.suggested;
      Object.assign(t, next);
      file.store.setThread(t);
      return { id: t.id };
    },
    react(id: string, raw: string, on: boolean) {
      const me = writer(this, "react");
      const m = messageOfId(id);
      within(this.caller, m.channel, m.thread);
      if (m.authorKind === "system") reject("Lines about who came and went take no reactions.", "system");
      // Typed without the mark that makes it a picture ("❤"), an emoji is still that emoji.
      const emoji = [raw, `${raw}\uFE0F`].find((e) => typeof raw === "string" && EMOJI.test(e)) ?? reject("A reaction is one emoji.", "bad-emoji");
      const has = m.reactions ?? [];
      if (on !== false && !has.some((r) => r.emoji === emoji) && has.length >= LIMITS.reactions) reject(`A message takes at most ${LIMITS.reactions} different emoji.`, "full");
      file.store.react(m.id, emoji, me.id, on !== false, Date.now());
      changed(m);
      return { id: m.id };
    },
    pin(id: string, on: boolean, saw?: Saw) {
      admin(this, "pin messages");
      const m = messageOfId(id);
      if (m.authorKind === "system") reject("Lines about who came and went can't be pinned.", "system");
      if (m.thread) reject("A channel pins its own messages, not a thread's.", "in-thread");
      if (state.pins.some((p) => p.message === m.id) === (on !== false)) return { id: m.id };
      unchanged(saw, `pin:${m.id}`, on === false ? "Someone pinned it again since, so it stays pinned." : "Someone unpinned it since, so it stays unpinned.");
      if (on === false) {
        note(saw, `pin:${m.id}`);
        file.store.unpin(m.id);
        state.pins = state.pins.filter((p) => p.message !== m.id);
        return { id: m.id };
      }
      if (state.pins.filter((p) => p.channel === m.channel).length >= LIMITS.pins) reject(`A channel has at most ${LIMITS.pins} pinned messages. Unpin one first.`, "full");
      const p: Pin = { channel: m.channel, message: m.id, by: String(this.caller.auth), at: Date.now() };
      file.store.pin(p);
      state.pins.push(p);
      note(saw, `pin:${m.id}`);
      return { id: m.id };
    },
    /** A channel's pinned messages, the newest pin first, for the bar's list. */
    pinned(channel: string) {
      return file.store.pinned(channelOf(channel).id);
    },
    communityEdit(changes: { name?: string; about?: string }, saw?: Saw) {
      admin(this, "change the community");
      const next = { ...state.community };
      if (changes?.name !== undefined) next.name = text(changes.name, LIMITS.communityName, "A community's name", true);
      if (changes?.about !== undefined) next.about = text(changes.about, LIMITS.about, "What it is about");
      const parts = (["name", "about"] as const).filter((part) => next[part] !== state.community[part]);
      unchangedParts(saw, "community", parts, { name: "name", about: "description" }, (part) => (part === "name" ? `Someone renamed it since, so it stays “${state.community.name}”.` : "Someone changed what it is about since, so that stays."));
      file.store.setCommunity(next);
      Object.assign(state.community, next);
      return {};
    },
    channelNew(id: string, name: string, category: string | null, forum = false, settings?: ChannelSettings, saw?: Saw) {
      admin(this, "make channels");
      checkId(id, "channel");
      forum = forum === true;
      const had = state.channels.find((c) => c.id === id);
      if (had) {
        // Sent again after its answer was lost, it is as it was sent last, unless somebody else changed it meanwhile.
        if (saw && file.store.changedSince(`channel:${id}`, { v: 0, page: saw.page })) return { id };
        if (category !== null) categoryOf(category);
        if (had.forum !== forum && had.last) reject(`#${had.name} was made, and someone wrote in it: what kind it is stays.`, "not-empty");
        const next = settingsOf({ ...had, forum, ...(!forum && { tags: [] }) }, { name, ...settings });
        Object.assign(had, { ...next, forum, ...(had.category !== category && { category, pos: siblings(category).length }) });
        file.store.setChannel(had);
        return { id };
      }
      freshStream(id);
      if (state.channels.length >= LIMITS.channels) reject(`A community has at most ${LIMITS.channels} channels.`, "full");
      if (category !== null) categoryOf(category);
      const c: Channel = { id, name: "", topic: "", forum, tags: [], category, pos: siblings(category).length, adminsOnly: false, slow: 0, at: Date.now() };
      Object.assign(c, settingsOf(c, { name, ...settings }));
      file.store.addChannel(c);
      state.channels.push(c);
      note(saw, `channel:${id}:name`);
      return { id };
    },
    channelEdit(id: string, changes: ChannelSettings & { name?: string }, saw?: Saw) {
      admin(this, "change channels");
      const c = channelOf(id);
      const next = settingsOf(c, changes);
      const parts = (Object.keys(next) as (keyof typeof next)[]).filter((part) => JSON.stringify(next[part]) !== JSON.stringify(c[part]));
      const names = { name: "name", topic: "topic", adminsOnly: "“Only admins post”", slow: "slow mode", tags: "tags" };
      unchangedParts(saw, `channel:${c.id}`, parts, names, (part) => (part === "name" ? `Someone renamed it since, so it stays #${c.name}.` : `Someone changed #${c.name}'s settings since, so they stay.`));
      Object.assign(c, next);
      file.store.setChannel(c);
      return { id: c.id };
    },
    channelMove(id: string, category: string | null, index: number, saw?: Saw & { after?: string | null }) {
      admin(this, "move channels");
      const c = channelOf(id);
      if (category !== null) categoryOf(category);
      if (!Number.isFinite(index)) reject("index is a number.", "bad-index");
      unchanged(saw, `channel:${c.id}:place`, `Someone moved #${c.name} since, so it stays where it is.`);
      note(saw, `channel:${c.id}:place`);
      moveChannel(state.channels, c, category, indexIn(siblings(category), c, index, saw?.after), (t) => file.store.setChannel(t));
      file.store.setChannel(c);
      return { id: c.id };
    },
    channelDelete(id: string, saw?: Saw) {
      admin(this, "delete channels");
      const c = state.channels.find((ch) => ch.id === id);
      if (!c) return { deleted: String(id) };
      if (c.id === state.community.welcome) reject(`#${c.name} is where new members land, so it stays.`, "welcome");
      unchanged(saw, `channel:${id}:name`, `Someone renamed it #${c.name} since, so it stays.`);
      if (isLate(this, saw)) {
        unchanged(saw, `channel:${id}`, `Someone changed #${c.name} since, so it stays.`);
        if (file.store.wroteSince("channel", id, saw)) reject(`Someone wrote in #${c.name} since, so it stays.`, "changed");
      }
      const { category } = c;
      const streams = [id, ...state.threads.filter((t) => t.channel === id).map((t) => t.id)];
      file.store.removeChannel(id);
      void file.files.sweep();
      state.channels = state.channels.filter((ch) => ch.id !== id);
      state.threads = state.threads.filter((t) => t.channel !== id);
      state.pins = state.pins.filter((p) => p.channel !== id);
      for (const marks of Object.values(state.reads)) for (const s of streams) delete marks[s];
      unreadGone();
      for (const a of state.agents.filter((x) => x.channels.includes(id))) {
        a.channels = a.channels.filter((ch) => ch !== id);
        file.store.setAgent(a);
      }
      siblings(category).forEach((t, i) => t.pos !== i && ((t.pos = i), file.store.setChannel(t)));
      for (const s of streams) unmount(s);
      return { deleted: id };
    },
    categoryNew(id: string, name: string, saw?: Saw) {
      admin(this, "make categories");
      checkId(id, "category");
      const had = state.categories.find((c) => c.id === id);
      if (had) {
        // Sent again, it may be named otherwise by now; not where somebody else changed it meanwhile.
        if (saw && file.store.changedSince(`category:${id}`, { v: 0, page: saw.page })) return { id };
        had.name = text(name, LIMITS.categoryName, "A category's name", true);
        file.store.setCategory(had);
        return { id };
      }
      if (state.categories.length >= LIMITS.categories) reject(`A community has at most ${LIMITS.categories} categories.`, "full");
      const c: Category = { id, name: text(name, LIMITS.categoryName, "A category's name", true), pos: state.categories.length };
      file.store.addCategory(c);
      state.categories.push(c);
      note(saw, `category:${id}:name`);
      return { id };
    },
    categoryRename(id: string, name: string, saw?: Saw) {
      admin(this, "rename categories");
      const c = categoryOf(id);
      const next = text(name, LIMITS.categoryName, "A category's name", true);
      if (next === c.name) return { id };
      unchanged(saw, `category:${id}:name`, `Someone renamed it since, so it stays “${c.name}”.`);
      note(saw, `category:${id}:name`);
      c.name = next;
      file.store.setCategory(c);
      return { id };
    },
    categoryMove(id: string, index: number, saw?: Saw & { after?: string | null }) {
      admin(this, "move categories");
      const c = categoryOf(id);
      if (!Number.isFinite(index)) reject("index is a number.", "bad-index");
      unchanged(saw, `category:${id}:place`, `Someone moved ${c.name} since, so it stays where it is.`);
      note(saw, `category:${id}:place`);
      const all = [...state.categories].sort((a, b) => a.pos - b.pos);
      place(all, c, indexIn(all, c, index, saw?.after), (t) => file.store.setCategory(t));
      return { id };
    },
    /** A category goes; its channels stay, above every category. */
    categoryDelete(id: string, saw?: Saw) {
      admin(this, "delete categories");
      const c = state.categories.find((x) => x.id === id);
      if (!c) return { deleted: String(id) };
      unchanged(saw, `category:${id}:name`, `Someone renamed it “${c.name}” since, so it stays.`);
      // Its channels stay, but whoever just put one there wanted it in there.
      for (const ch of siblings(id)) unchanged(saw, `channel:${ch.id}:place`, `Someone put #${ch.name} in ${c.name} since, so it stays.`);
      const top = siblings(null).length;
      siblings(id).forEach((ch, i) => {
        ch.category = null;
        ch.pos = top + i;
        note(saw, `channel:${ch.id}:place`);
        file.store.setChannel(ch);
      });
      file.store.removeCategory(id);
      state.categories = state.categories.filter((x) => x.id !== id);
      state.categories.forEach((x, i) => x.pos !== i && ((x.pos = i), file.store.setCategory(x)));
      return { deleted: id };
    },
    /** Part `at` of a copy the owner brings in (copy.ts), kept until importDone takes them all. */
    importPart(copy: string, at: number, part: CopyPart) {
      if (rankOf(this) !== "owner") reject("Only the owner brings a copy in.", "forbidden");
      checkId(copy, "copy");
      if (file.store.part(copy, -1) !== undefined) return {};
      onlyNew();
      if (!Number.isSafeInteger(at) || at < 0 || !Array.isArray(part?.items)) reject("That isn't a part of a copy.", "bad-part");
      if (file.store.addPart(copy, at, JSON.stringify({ of: part.of, items: part.items })) > PARTS_CHARS) {
        file.store.dropParts();
        reject("That copy is too large to bring in.", "too-big");
      }
      return {};
    },
    /** Every part of the copy is here: the community becomes what it says, all of it or nothing. */
    importDone(copy: string, parts: number) {
      if (rankOf(this) !== "owner") reject("Only the owner brings a copy in.", "forbidden");
      checkId(copy, "copy");
      // Sent again after it was done: it is.
      if (file.store.part(copy, -1) !== undefined) return {};
      onlyNew();
      const owner = String(this.caller.auth);
      try {
        file.atomic(() => {
          const into = new Import(file.store, Date.now());
          for (let at = 0; at < parts; at++) into.add(JSON.parse(file.store.part(copy, at) ?? reject("A part of the copy didn't arrive. Bring it in again.", "bad-part")) as CopyPart);
          into.done(owner);
          file.store.dropParts();
          file.store.addPart(copy, -1, "");
        });
      } catch (e) {
        file.store.dropParts();
        if (e instanceof BadCopy) reject(e.message, "bad-copy");
        throw e;
      }
      const { here: _, removed: __, touched: ___, members: ____, ...now } = file.store.state();
      Object.assign(state, now);
      for (const id of [...mounted]) if (state.channels.some((c) => c.id === id) || state.threads.some((t) => t.id === id)) remount(id);
        else unmount(id);
      void refresh();
      return {};
    },
    /** One of the caller's agent sessions (alto.agents, on their page) joins as an agent. */
    agentAdd(id: string, session: string, agent: { name: string; provider: string; channels: string[]; mode: Agent["mode"] }) {
      admin(this, "add agents");
      const by = writer(this, "add agents").id;
      if (typeof id !== "string" || !AGENT_ID.test(id)) reject("An agent's id is agent- and up to 34 letters, digits or dashes.", "bad-id");
      if (typeof session !== "string" || !/^as_[A-Za-z0-9_-]{22}$/.test(session)) reject("Send the session alto.agents gave.", "bad-session");
      const had = file.store.agentIn(session, by);
      if (had) return had === id ? { id } : reject(`That session is an agent here already: ${state.agents.find((a) => a.id === had)!.name}.`, "taken");
      if (state.agents.some((a) => a.id === id)) reject("That id is taken. Send a new one.", "taken");
      if (live().length >= LIMITS.agents) reject(`A community has at most ${LIMITS.agents} agents. Remove one first.`, "full");
      const name = agentName(text(agent?.name, LIMITS.agentName, "An agent's name", true)) || reject("An agent's name needs some words.", "empty");
      const taken = [EVERYONE_NAME, ...state.members.filter((m) => m.role).map((m) => m.name ?? m.id), ...live().map((a) => a.name)];
      if (taken.some((n) => n.toLowerCase() === name.toLowerCase())) reject(`Someone here is called ${name} already. Give the agent another name.`, "taken");
      const a: Agent = { id, name, provider: agentName(String(agent?.provider ?? "")).slice(0, 80), by, channels: channelsFor(agent?.channels), mode: modeFor(agent?.mode), at: Date.now() };
      file.store.addAgent(a, session);
      state.agents.push(a);
      const sessions = file.store.sessions();
      state.sessions[by] = sessions[by]!;
      sayBound(a);
      return { id };
    },
    /** Its channels and what it hears: whoever added it, as it is their computer that more would reach. */
    agentEdit(id: string, changes: { channels?: string[]; mode?: Agent["mode"] }, saw?: Saw) {
      admin(this, "change agents");
      const a = live().find((x) => x.id === id) ?? reject("That agent isn't here any more.", "not-found");
      if (a.by !== this.caller.auth) reject("Only who added an agent changes it.", "forbidden");
      const next = { channels: changes?.channels === undefined ? [...a.channels] : channelsFor(changes.channels), mode: changes?.mode === undefined ? a.mode : modeFor(changes.mode) };
      const parts = (["channels", "mode"] as const).filter((part) => JSON.stringify([next[part]].flat().sort()) !== JSON.stringify([a[part]].flat().sort()));
      for (const part of parts) unchanged(saw, `agent:${id}:${part}`, `You changed ${a.name} somewhere else since, so that stays.`);
      note(saw, ...parts.map((part) => `agent:${id}:${part}`));
      Object.assign(a, next);
      file.store.setAgent(a);
      sayBound(a);
      return { id };
    },
    /** An agent goes; the page of whoever added it ends its session, or closes the community there (`sessions`). */
    agentRemove(id: string) {
      const me = writer(this, "remove agents");
      const a = state.agents.find((x) => x.id === id) ?? reject("No such agent here.", "not-found");
      if (a.by !== me.id && rankOf(this) !== "owner") reject("Only the owner and who added an agent remove it.", "forbidden");
      endAgent(a);
      return { id };
    },
    /** These sessions of the caller's ended, or have the community open no longer: their page heard so from Alto. */
    agentsGone(sessions: string[]) {
      if (!Array.isArray(sessions)) reject("Send the sessions' ids.", "bad-session");
      const own = state.sessions[String(this.caller.auth)] ?? {};
      for (const a of state.agents.filter((x) => own[x.id] !== undefined && sessions.includes(own[x.id]!))) endAgent(a, true);
      return {};
    },
    /** A session ended, as Alto says (the host's own call). */
    sessionEnded(session: string) {
      if (this.caller !== commands.self) reject("Only the file itself hears that a session ended.", "forbidden");
      for (const a of state.agents.filter((x) => state.sessions[x.by]?.[x.id] === session)) endAgent(a, true);
      return {};
    },
    setAdmin(user: string, on: boolean, saw?: Saw) {
      if (rankOf(this) !== "owner") reject("Only the owner makes and unmakes admins.", "forbidden");
      const m = state.members.find((x) => x.id === user && x.role);
      if (!m) reject("They aren't in this community.", "not-found");
      if (m!.role !== "editor") reject(m!.role === "owner" ? "The owner is more than an admin already." : "Guests can't be admins. Make them an editor in Share first.", "not-editor");
      if (m!.admin === (on === true)) return { user: m!.id };
      unchanged(saw, `person:${m!.id}`, `${m!.name ?? "Their"}${m!.name ? "'s" : ""} role was changed since, so it stays.`);
      note(saw, `person:${m!.id}`);
      file.store.setAdmin(m!.id, on === true, Date.now());
      m!.admin = on === true;
      return { user: m!.id };
    },
    /** Someone goes: refused from now on, their pages ended. The owner's page takes them off the file (`removed`). */
    kick(user: string, saw?: Saw) {
      admin(this, "remove people");
      const m = state.members.find((x) => x.id === user && x.role);
      if (!m) return state.members.some((x) => x.id === user) ? { user } : reject("They aren't in this community.", "not-found");
      if (m.role === "owner") reject("The owner can't be removed.", "forbidden");
      if (m.admin && rankOf(this) !== "owner") reject("Only the owner removes an admin.", "forbidden");
      unchanged(saw, `person:${m.id}`, `${m.name ?? "They"} ${m.name ? "was" : "were"} let back in or given another role since, so they stay.`);
      note(saw, `person:${m.id}`);
      const at = Date.now();
      file.store.setRemoved(m.id, at);
      state.removed![m.id] = { ...(m.name ? { name: m.name } : {}), at, onFile: true };
      m.role = null;
      m.admin = false;
      line(m.id, "removed", at);
      file.store.dropUnsent(m.id);
      file.store.forgetUnread(m.id);
      delete state.mentions[m.id];
      for (const a of live().filter((x) => x.by === m.id)) endAgent(a);
      void file.files.sweep();
      for (const attach of open.get(m.id)?.values() ?? []) attach?.revoke();
      return { user };
    },
    unkick(user: string, saw?: Saw) {
      if (rankOf(this) !== "owner") reject("Only the owner lets someone back in.", "forbidden");
      if (!file.store.isRemoved(user)) return { user: String(user) };
      unchanged(saw, `person:${user}`, "They were removed again since, so they stay out.");
      note(saw, `person:${user}`);
      file.store.setRemoved(user, null);
      delete state.removed![user];
      void refresh();
      return { user };
    },
    /** Whether someone has the community open (the host's own call, as their pages come and go). */
    presence(user: string, on: boolean) {
      if (this.caller !== commands.self) reject("Only the file itself says who is here.", "forbidden");
      const i = state.here.indexOf(user);
      if (on && i < 0) state.here.push(user);
      if (!on && i >= 0) state.here.splice(i, 1);
      return {};
    },
    /** Alto's people now (the host's own call, after it asked): the member list. */
    people(people: Person[]) {
      if (this.caller !== commands.self) reject("Only the file itself says who is on it.", "forbidden");
      const now = Date.now();
      for (const p of people) if (p.role) file.store.joined(p.id, now);
      state.members = file.store.members(people);
      state.removed = file.store.removed(people);
      // An agent stays only while who added it may write here; in a copy of the file (a fork) most are nobody's.
      for (const a of live()) if (!canWrite([state.members.find((m) => m.id === a.by)?.role ?? "viewer"])) endAgent(a);
      return {};
    },
    /** Someone's access changed (Alto's onAccess, the host's own call): a join or a leave shows in the welcome channel. */
    access(event: AccessEvent) {
      if (this.caller !== commands.self) reject("Only the file itself hears who joins and leaves.", "forbidden");
      const at = Date.now();
      // Nobody comes as an admin (a copy of the file keeps the old one's list), stays one once gone, or stays one as a
      // guest or the owner, so being made an editor again doesn't make them one.
      note(undefined, `person:${event.user}`);
      if (event.type !== "role" || event.role !== "editor") file.store.setAdmin(event.user, false, at);
      // Someone removed: that was said as it happened, and being on the file again doesn't let them in.
      if (file.store.isRemoved(event.user)) return {};
      if (event.type === "granted") line(event.user, "joined", at);
      if (event.type === "revoked" || event.type === "left") {
        line(event.user, "left", at);
        file.store.dropUnsent(event.user);
        file.store.forgetUnread(event.user);
        delete state.mentions[event.user];
        void file.files.sweep();
      }
      return {};
    },
  });

  // After each change of the state, whatever made it: the page offers to bring a copy in only while onlyNew takes one.
  useEffect(() => {
    const isNew = file.store.isNew();
    if (state.isNew !== isNew) state.isNew = isNew;
  });
  // Who is on the file, once the host is up; and again as Alto says someone came, went or changed role.
  useEffect(() => void refresh(), [file]);
  useEffect(
    () =>
      file.access.listen(async (event) => {
        await commands.as(commands.self).access(event);
        await refresh();
      }),
    [file, commands],
  );
  useEffect(() => file.sessionEnds.listen((session) => commands.as(commands.self).sessionEnded(session)), [file, commands]);

  // Who is here: everyone at a page, from their first to their last.
  const contextChanged = (_protocol: string, said: Readonly<Record<string, unknown>>, attach: StatewireHost.Attach) => {
    if (said.here !== true || at.has(attach)) return;
    const user = String(attach.caller.auth);
    at.set(attach, user);
    void commands.as(commands.self).presence(user, true);
  };
  const detached = (attach: StatewireHost.Attach) => {
    const user = at.get(attach);
    if (user === undefined) return;
    at.delete(attach);
    if (![...at.values()].includes(user)) void commands.as(commands.self).presence(user, false);
  };
  useOnConnect(({ id, caller, endpoint }) => {
    if (endpoint !== "statewire") return;
    const user = String(caller.auth);
    const pages = open.get(user) ?? new Map<string, StatewireHost.Attach | undefined>();
    open.set(user, pages.has(id) ? pages : pages.set(id, undefined));
    since.set(id, Date.now());
    return () => {
      since.delete(id);
      pages.delete(id);
      if (!pages.size) open.delete(user);
    };
  });

  /** Each person's attaches receive only their own read markers, unread mentions and agent sessions, and only the owner's who was removed. */
  const filter: StatewireHost.FilterDecider = (_protocol, key, attach) => {
    if (key !== null) return null;
    const user = String(attach.caller.auth);
    const { connection } = attach.caller;
    if (connection) open.set(user, (open.get(user) ?? new Map<string, StatewireHost.Attach | undefined>()).set(connection.id, attach));
    const owner = (attach.caller.claims as AltoClaims).roles.includes("owner");
    const which = `${owner ? "owner" : "other"}:${user}`;
    let f = filters.get(which);
    if (!f) filters.set(which, (f = readFilter([{ path: ["reads"], rule: () => ({ pick: [user] }) }, { path: ["mentions"], rule: () => ({ pick: [user] }) }, { path: ["sessions"], rule: () => ({ pick: [user] }) }, ...(owner ? [] : [{ path: ["removed"], rule: () => null }])])));
    return f;
  };

  const mcp = useCommunityMcp({ file, state, commands, sessionOf, reaches, agentOf, within, siblings, live, channelOf, threadOf, orderOf, reject });
  return { state, commands, mcp, filter, contextChanged, detached };
});

/**
 * The file's Statewire host as one fetch handler (@alto-os/sdk/statewire's statewireFile): its state for the page at
 * /sw, and its MCP server for onMcp's request. Built once per LiveWorker, on its first request; `env` is the LiveWorker's.
 */
export const communityHost = (file: CommunityFile, env: unknown, sql: FileSql): ((request: Request) => Promise<Response>) => statewireFile(() => CommunityHost(file), env, sql);
