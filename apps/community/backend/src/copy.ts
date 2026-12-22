// A community as one JSON document, to take out of its file (copyOf) and into a new one (Import): everything said and who
// said it, by id, with the members' names. Not in it: the bytes of files (a message says which it had), who has read
// what, who is an admin, and who was removed. Its format is a promise: a later version adds to it and still reads this one.
//
// A copy comes from anywhere, so each part of it is checked as a member's command is (host.ts), with the same limits.
import { channelName, fileName, ID, LIMITS, SLOW, type AuthorKind, type Mention } from "./community";
import { EMOJI, type Person, type Store } from "./host";

export const FORMAT = "alto-community";

/** The most a copy may be, in characters: it is in memory whole on its way out, and kept beside the file on its way in. */
export const COPY_CHARS = 32 * 1024 * 1024;

type CopyMessage = { id: string; channel: string; thread?: string; kind?: AuthorKind; author: string; text: string; at: number; editedAt?: number; replyTo?: string; reactions?: { emoji: string; users: string[] }[]; files?: { name: string; type: string; size: number }[]; mentions?: Mention[]; deleted?: true };

/** The parts of a copy that are lists, in the order they go in: each names only what came before it. */
export const LISTS = ["categories", "channels", "members", "threads", "messages", "pins"] as const;
/** A piece of a copy on its way in: the community itself, or some of one of its lists. */
export type CopyPart = { of: "community" | (typeof LISTS)[number]; items: unknown[] };

/** The copy, in pieces that make one JSON document, or nothing if it is over `max` characters. */
export function copyOf(store: Store, people: Person[], max: number): string[] | undefined {
  const { community, categories, channels, threads, members, pins } = store.state(people);
  const head = {
    format: FORMAT,
    version: 1,
    exportedAt: Date.now(),
    community,
    categories,
    channels: channels.map(({ last: _, ...c }) => c),
    members: members.map(({ image: _, admin: __, ...m }) => m),
    threads: threads.map(({ last: _, count: __, ...t }) => t),
    pins,
  };
  const out = [`${JSON.stringify(head).slice(0, -1)},"messages":[`];
  let size = out[0]!.length;
  for (let after = 0, first = true; ; ) {
    const page = store.after(after, 500);
    if (!page.length) break;
    after = page.at(-1)!.n;
    const piece = page.map(({ n: _, reply: __, authorKind, files, ...m }): CopyMessage => ({ ...m, ...(authorKind === "person" ? {} : { kind: authorKind }), ...(files ? { files: files.map(({ name, type, size }) => ({ name, type, size })) } : {}) }));
    out.push(`${first ? "" : ","}${JSON.stringify(piece).slice(1, -1)}`);
    first = false;
    if ((size += out.at(-1)!.length) > max) return undefined;
  }
  out.push("]}");
  return out;
}

/** What is wrong with a copy, in words for the person who brought it. */
export class BadCopy extends Error {}
const bad = (what: string): never => {
  throw new BadCopy(`This copy can't be brought in: ${what}.`);
};

const text = (v: unknown, max: number, what: string): string => (typeof v === "string" && [...v].length <= max ? v : bad(`${what} is missing or too long`));
const named = (v: unknown, max: number, what: string): string => text(v, max, what).trim() || bad(`${what} is empty`);
const idOf = (v: unknown, what: string): string => (typeof v === "string" && ID.test(v) ? v : bad(`${what} has no id`));
const user = (v: unknown): string => (typeof v === "string" && v.length > 0 && v.length <= 200 ? v : bad("someone in it has no id"));
const list = (v: unknown, max: number, what: string): unknown[] => (v === undefined ? [] : Array.isArray(v) && v.length <= max ? v : bad(`${what} are too many, or no list`));
const place = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : bad("a place in the sidebar is no number"));

/** What a line about someone may say (host.ts line). */
const LINES = ["joined", "left", "removed", "imported"];

/** Puts a copy's parts in an empty file, one after another, then `done`. Run in one transaction: it throws BadCopy at the first thing wrong. */
export class Import {
  readonly #store: Store;
  readonly #now: number;
  #welcome = "";
  #categories = new Set<string>();
  /** Each channel's id, and whether it is a forum. */
  #channels = new Map<string, boolean>();
  /** Each thread's channel and root. */
  #threads = new Map<string, { channel: string; root: string }>();
  #pins = new Map<string, number>();

  constructor(store: Store, now: number) {
    this.#store = store;
    this.#now = now;
    store.clear();
  }

  /** A time, never one to come. */
  #at(v: unknown): number {
    return Number.isSafeInteger(v) && (v as number) >= 0 ? Math.min(v as number, this.#now) : bad("a time in it is no time");
  }

  add({ of, items }: CopyPart): void {
    for (const raw of items) {
      if (typeof raw !== "object" || raw === null) bad("a part of it is empty");
      const r = raw as Record<string, unknown>;
      if (of === "community") this.#community(r);
      if (of === "categories") this.#category(r);
      if (of === "channels") this.#channel(r);
      if (of === "members" && r.name !== undefined) this.#store.know(user(r.id), named(r.name, 200, "a member's name"));
      if (of === "threads") this.#thread(r);
      if (of === "messages") this.#message(r);
      if (of === "pins") this.#pin(r);
    }
  }

  #community(r: Record<string, unknown>) {
    this.#welcome = idOf(r.welcome, "its welcome channel");
    this.#store.setCommunity({ name: named(r.name, LIMITS.communityName, "its name"), about: text(r.about, LIMITS.about, "what it is about"), welcome: this.#welcome, at: this.#at(r.at) });
  }

  #category(r: Record<string, unknown>) {
    const id = idOf(r.id, "a category");
    if (this.#categories.has(id)) bad("two categories have one id");
    if (this.#categories.size >= LIMITS.categories) bad(`it has over ${LIMITS.categories} categories`);
    this.#store.addCategory({ id, name: named(r.name, LIMITS.categoryName, "a category's name"), pos: place(r.pos) });
    this.#categories.add(id);
  }

  #channel(r: Record<string, unknown>) {
    const id = idOf(r.id, "a channel");
    if (this.#channels.has(id)) bad("two channels have one id");
    if (this.#channels.size >= LIMITS.channels) bad(`it has over ${LIMITS.channels} channels`);
    const name = named(r.name, LIMITS.name, "a channel's name");
    if (channelName(name) !== name) bad(`#${name} is no channel's name`);
    if (r.category !== null && !this.#categories.has(r.category as string)) bad(`#${name} is in a category it doesn't have`);
    const forum = r.forum === true;
    const tags = list(r.tags, LIMITS.tags, "a forum's tags").map((t) => named(t, LIMITS.tag, "a tag"));
    this.#store.addChannel({ id, name, topic: text(r.topic, LIMITS.topic, "a topic"), forum, tags: forum ? [...new Set(tags)] : [], category: r.category as string | null, pos: place(r.pos), adminsOnly: r.adminsOnly === true, slow: SLOW.find((s) => s === r.slow) ?? 0, at: this.#at(r.at) });
    this.#channels.set(id, forum);
  }

  #thread(r: Record<string, unknown>) {
    const id = idOf(r.id, "a thread");
    const channel = idOf(r.channel, "a thread's channel");
    const root = idOf(r.root, "a thread's first message");
    const forum = this.#channels.get(channel) ?? bad("a thread is in a channel it doesn't have");
    if (this.#threads.has(id) || this.#channels.has(id)) bad("two threads or channels have one id");
    if ((id === root) !== forum) bad("a thread starts from the wrong message");
    if (this.#threads.size >= LIMITS.threads) bad(`it has over ${LIMITS.threads.toLocaleString("en")} threads and posts`);
    const t = { id, channel, root, title: named(r.title, LIMITS.title, "a thread's title"), by: user(r.by), at: this.#at(r.at), count: 0, locked: r.locked === true, solved: forum && r.solved === true, tags: forum ? list(r.tags, LIMITS.tags, "a post's tags").map((x) => named(x, LIMITS.tag, "a tag")) : [] };
    this.#store.addThread(t);
    this.#store.setThread(t);
    this.#threads.set(id, { channel, root });
  }

  #message(r: Record<string, unknown>) {
    const id = idOf(r.id, "a message");
    const channel = idOf(r.channel, "a message's channel");
    const forum = this.#channels.get(channel) ?? bad("a message is in a channel it doesn't have");
    const thread = r.thread === undefined ? undefined : idOf(r.thread, "a message's thread");
    if (thread === undefined ? forum : this.#threads.get(thread)?.channel !== channel) bad("a message is in a thread it doesn't have");
    if (this.#store.message(id)) bad("two messages have one id");
    const authorKind: AuthorKind = r.kind === "system" || r.kind === "agent" ? r.kind : "person";
    const deleted = r.deleted === true;
    const files = deleted ? [] : list(r.files, LIMITS.files, "a message's files").map((f) => fileName(text((f as { name?: unknown } | null)?.name, 300, "a file's name")).replaceAll("`", "'"));
    let words = text(r.text, LIMITS.chars + 1000, "a message");
    if (authorKind === "system" && !LINES.includes(words)) bad("a line in it says what no line here does");
    if (!deleted && !words.trim() && !files.length) bad("a message is empty");
    if (files.length) words = `${words}\n\nNot in this copy: ${files.map((f) => `\`${f}\``).join(", ")}`.trim();
    const at = this.#at(r.at);
    this.#store.addMessage({
      id,
      channel,
      ...(thread === undefined ? {} : { thread }),
      authorKind,
      author: user(r.author),
      text: deleted ? "" : words,
      at,
      ...(r.replyTo === undefined ? {} : { replyTo: idOf(r.replyTo, "an answered message") }),
      mentions: deleted ? [] : list(r.mentions, 200, "a message's mentions").map((m) => ({ id: user((m as Partial<Mention> | null)?.id), as: named((m as Partial<Mention>).as, 200, "a mentioned name") })),
    });
    if (deleted || r.editedAt !== undefined) this.#store.setPast(id, deleted, r.editedAt === undefined ? null : this.#at(r.editedAt));
    for (const x of list(r.reactions, LIMITS.reactions, "a message's reactions") as ({ emoji?: unknown; users?: unknown } | null)[]) {
      if (typeof x?.emoji !== "string" || !EMOJI.test(x.emoji)) return bad("a reaction is no emoji");
      for (const u of list(x.users, 1000, "a reaction's people")) this.#store.react(id, x.emoji, user(u), true, at);
    }
  }

  #pin(r: Record<string, unknown>) {
    const m = this.#store.message(idOf(r.message, "a pinned message"));
    if (!m || m.thread || m.deleted || m.channel !== r.channel) return bad("a pinned message isn't in it");
    const n = (this.#pins.get(m.channel) ?? 0) + 1;
    if (n > LIMITS.pins) bad(`a channel has over ${LIMITS.pins} pinned messages`);
    this.#pins.set(m.channel, n);
    this.#store.pin({ channel: m.channel, message: m.id, by: user(r.by), at: this.#at(r.at) });
  }

  /** Everything is in: what only the whole shows. `owner` has read it all. */
  done(owner: string): void {
    if (this.#channels.get(this.#welcome) !== false) bad("it has no welcome channel");
    if (this.#store.state().channels.some((c, i, all) => all.findIndex((x) => x.name === c.name) !== i)) bad("two channels have one name");
    for (const [id, t] of this.#threads) {
      const root = this.#store.message(t.root);
      if (!root || root.channel !== t.channel || root.thread !== (t.root === id ? id : undefined)) bad("a thread's first message isn't in it");
    }
    this.#store.addMessage({ id: `imported-${this.#now}`, channel: this.#welcome, authorKind: "system", author: owner, text: "imported", at: this.#now });
    for (const c of this.#store.state().channels) if (c.last) this.#store.setRead(owner, c.id, c.last.id, c.last.n);
  }
}
