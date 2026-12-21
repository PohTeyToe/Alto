// Inbox's Statewire host: the person's threads for the page, their commands, and the MCP server their agents answer
// through, all one instance, served by @alto-os/sdk/statewire's statewireFile (inboxHost). Threads and messages live
// in the file's SQLite (Store); the state is what the page shows, read from there when the host is built and kept in
// step by each command.
//
//   State   { threads: [{ id, title, at, lastAt, session? }], messages: [{ id, thread, at, from, by?, text, replyTo? }] }
//           (the page sorts the threads by lastAt; by: the agent, as its session names it)
//   Tools   threads {}                          the threads, newest first: a session's own only (see below)
//           thread { id, since? }               one thread and its messages, oldest first (since: after that message)
//           reply { thread, text, replyTo?, id? }   the agent's answer in a thread bound to its session
//           wait_for_events { names?, cursor? } statewire's: waits for `message`
//   Events  message { thread, id, text, at }    the person's words in a thread, for the session bound to it
//
// A thread talks to one agent session (thread.session), which the page starts with alto.agents and binds. A call that
// an agent session relays (this.caller.claims.session, Alto's caller().session) reads and answers only the threads bound
// to that session, and every event it reads (a stream, a poll, wait_for_events) is only theirs (scopeEvents, in
// index.ts's onMcp): an agent in one
// session never reads another's threads. The person's own calls (the page, a CLI) see every thread; only the person
// writes in one (say), and only the bound session's agent answers (reply).
//
// Ids come from whoever writes, so a command sent twice adds nothing. Events live in the file's SQLite
// (@alto-os/sdk/statewire's fileEvents), so a cursor resumes after a restart. Hooks come from "react", which this
// package's build (apps/static-app.vite.ts) and scripts/app-stub.mjs read as tap's react-shim.
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type AltoClaims, type FileEvents, type Sql as FileSql } from "@alto-os/sdk/statewire";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { useEffect } from "react";
import { tool, useMcpEvent, useMcpServer } from "statewire/mcp";
import { ID, MAX_CHARS, MAX_MESSAGES, MAX_THREADS, MAX_TITLE, titleFrom, type Message, type State, type Thread, type ThreadSession } from "./inbox";

export type { State };
export type Commands = {
  newThread(id: string): { id: string };
  remove(id: string): { removed: string };
  bind(thread: string, session: ThreadSession): { id: string };
  unbind(thread: string): { id: string };
  say(thread: string, id: string, text: string): { id: string };
  reply(thread: string, id: string, text: string, replyTo?: string): { id: string };
};

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

/** The inbox's threads and messages, in its SQLite. */
export class Store {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL, last_at INTEGER NOT NULL, session TEXT)`);
    sql(`CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, thread TEXT NOT NULL, at INTEGER NOT NULL, from_ TEXT NOT NULL, by_ TEXT, text TEXT NOT NULL, reply_to TEXT)`);
  }

  state(): State {
    const threads = this.#sql(`SELECT id, title, at, last_at, session FROM threads ORDER BY at DESC, rowid DESC`).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      at: Number(r.at),
      lastAt: Number(r.last_at),
      ...(r.session !== null ? { session: JSON.parse(String(r.session)) as ThreadSession } : {}),
    }));
    const messages = this.#sql(`SELECT id, thread, at, from_, by_, text, reply_to FROM messages ORDER BY at, rowid`).map((r) => ({
      id: String(r.id),
      thread: String(r.thread),
      at: Number(r.at),
      from: r.from_ === "agent" ? ("agent" as const) : ("person" as const),
      ...(r.by_ !== null ? { by: String(r.by_) } : {}),
      text: String(r.text),
      ...(r.reply_to !== null ? { replyTo: String(r.reply_to) } : {}),
    }));
    return { threads, messages };
  }

  /** The session a thread is bound to, read straight from the file (index.ts scopes event streams with it). */
  sessionOf(thread: string): string | undefined {
    const [r] = this.#sql(`SELECT session FROM threads WHERE id = ?`, thread);
    return r?.session ? (JSON.parse(String(r.session)) as ThreadSession).id : undefined;
  }

  addThread(t: Thread): void {
    this.#sql(`INSERT INTO threads (id, title, at, last_at, session) VALUES (?, ?, ?, ?, NULL)`, t.id, t.title, t.at, t.lastAt);
  }

  setThread(t: Thread): void {
    this.#sql(`UPDATE threads SET title = ?, last_at = ?, session = ? WHERE id = ?`, t.title, t.lastAt, t.session ? JSON.stringify(t.session) : null, t.id);
  }

  removeThread(id: string): void {
    this.#sql(`DELETE FROM messages WHERE thread = ?`, id);
    this.#sql(`DELETE FROM threads WHERE id = ?`, id);
  }

  addMessage(m: Message): void {
    this.#sql(`INSERT INTO messages (id, thread, at, from_, by_, text, reply_to) VALUES (?, ?, ?, ?, ?, ?, ?)`, m.id, m.thread, m.at, m.from, m.by ?? null, m.text, m.replyTo ?? null);
  }
}

/** The file as the host reads and writes it. Inbox (index.ts) gives it. */
interface InboxFile {
  store: Store;
  /** The file's events (@alto-os/sdk/statewire's fileEvents): every change raises its own through it. */
  events: FileEvents;
}

const MESSAGE_EVENT = {
  type: "object",
  properties: {
    thread: { type: "string", description: "The thread's id: answer with reply { thread }." },
    id: { type: "string", description: "The message's id: reply's replyTo." },
    text: { type: "string" },
    at: { type: "integer", description: "When it was written (ms)." },
  },
  required: ["thread", "id", "text", "at"],
} as const;

/** The agent session that relayed a call, if one did (Alto's caller().session): its id. */
const sessionOf = (caller: StatewireHost.Caller): string | undefined => (caller.claims as AltoClaims | undefined)?.session?.id;

const InboxHost = resource((file: InboxFile) => {
  const [state] = useStatewireState<State>(() => file.store.state());
  const message = useMcpEvent({ description: "The person's words in one of your threads. Answer with reply { thread, text }.", payload: MESSAGE_EVENT });
  const { emit } = message;
  useEffect(() => file.events.attach({ message: emit }), [file, emit]);

  /** The thread a call names, or its refusal: for a session's call, only a thread bound to that session. */
  const find = (id: unknown, session?: string): Thread => {
    const thread = typeof id === "string" ? state.threads.find((t) => t.id === id) : undefined;
    if (!thread || (session && thread.session?.id !== session)) throw new StatewireReject("No such thread here. threads lists yours.", { code: "not-found" });
    return thread;
  };
  /** A message's words as they are kept, or their refusal. */
  const words = (text: unknown): string => {
    if (typeof text !== "string" || !text.trim()) throw new StatewireReject("Send some text.", { code: "empty" });
    if ([...text].length > MAX_CHARS) throw new StatewireReject(`A message is at most ${MAX_CHARS} characters.`, { code: "too-long" });
    return text;
  };
  const checkId = (id: unknown, what: string): string => {
    if (typeof id !== "string" || !ID.test(id)) throw new StatewireReject(`A ${what}'s id is 1 to 40 letters, digits, dashes or underscores.`, { code: "bad-id" });
    return id;
  };
  /** Keeps a new message, at the end of its thread, which is now its thread's newest. */
  const add = (thread: Thread, m: Message) => {
    if (state.messages.length >= MAX_MESSAGES) throw new StatewireReject(`An inbox keeps at most ${MAX_MESSAGES} messages. Delete some threads first.`, { code: "full" });
    file.store.addMessage(m);
    state.messages.push(m);
    thread.lastAt = m.at;
    file.store.setThread(thread);
  };
  /** The person's own call: the page or a CLI, never an agent session. */
  const person = (ctx: StatewireHost.Ctx, what: string) => {
    if (!canWrite(ctx) || sessionOf(ctx.caller)) throw new StatewireReject(`Only the inbox's person ${what}.`, { code: "forbidden" });
  };

  const commands = useStatewireCommands({
    newThread(id: string) {
      person(this, "starts a thread");
      checkId(id, "thread");
      // One already there answers as made: a retry after a lost answer adds nothing.
      if (state.threads.some((t) => t.id === id)) return { id };
      if (state.threads.length >= MAX_THREADS) throw new StatewireReject(`An inbox keeps at most ${MAX_THREADS} threads. Delete some first.`, { code: "full" });
      const now = Date.now();
      const thread: Thread = { id, title: "", at: now, lastAt: now };
      file.store.addThread(thread);
      state.threads.unshift(thread);
      return { id };
    },
    remove(id: string) {
      person(this, "deletes a thread");
      // A thread already gone answers as removed.
      if (typeof id !== "string" || !state.threads.some((t) => t.id === id)) return { removed: String(id) };
      file.store.removeThread(id);
      state.threads = state.threads.filter((t) => t.id !== id);
      state.messages = state.messages.filter((m) => m.thread !== id);
      return { removed: id };
    },
    bind(threadId: string, session: ThreadSession) {
      person(this, "picks a thread's session");
      const thread = find(threadId);
      const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
      if (!session || typeof session.id !== "string" || !/^as_[A-Za-z0-9_-]{22}$/.test(session.id)) throw new StatewireReject("Send the session alto.agents gave.", { code: "bad-session" });
      thread.session = { id: session.id, owned: session.owned === true, name: str(session.name, 80), host: str(session.host, 80), provider: str(session.provider, 80) };
      file.store.setThread(thread);
      return { id: thread.id };
    },
    unbind(threadId: string) {
      person(this, "unbinds a thread");
      const thread = find(threadId);
      if (!thread.session) return { id: thread.id };
      delete thread.session;
      file.store.setThread(thread);
      return { id: thread.id };
    },
    say(threadId: string, id: string, text: string) {
      person(this, "writes in a thread");
      const thread = find(threadId);
      checkId(id, "message");
      if (state.messages.some((m) => m.id === id)) return { id };
      const kept = words(text);
      if (!thread.title) thread.title = titleFrom(kept).slice(0, MAX_TITLE);
      const m: Message = { id, thread: thread.id, at: Date.now(), from: "person", text: kept };
      add(thread, m);
      file.events.emit("message", { thread: thread.id, id, text: kept, at: m.at }, this.caller);
      return { id };
    },
    reply(threadId: string, id: string, text: string, replyTo?: string) {
      const session = sessionOf(this.caller);
      if (!canWrite(this) || !session) throw new StatewireReject("Only the agent of a thread's session answers in it.", { code: "forbidden" });
      const thread = find(threadId, session);
      checkId(id, "message");
      if (state.messages.some((m) => m.id === id)) return { id };
      const kept = words(text);
      if (replyTo !== undefined && !state.messages.some((m) => m.id === replyTo && m.thread === thread.id)) throw new StatewireReject("replyTo names a message of this thread.", { code: "bad-reply-to" });
      add(thread, { id, thread: thread.id, at: Date.now(), from: "agent", by: thread.session!.provider || thread.session!.name, text: kept, ...(replyTo ? { replyTo } : {}) });
      return { id };
    },
  });

  /** The threads a caller may read: a session's own, or every one for the person. */
  const readable = (caller: StatewireHost.Caller) => {
    const session = sessionOf(caller);
    return session ? state.threads.filter((t) => t.session?.id === session) : state.threads;
  };

  const mcp = useMcpServer({
    name: "inbox",
    instructions:
      "The person's Inbox: threads, each a conversation between them and one agent session. Their words in a thread bound to your session arrive as the message event; answer with reply { thread, text }. threads lists your threads, thread { id } reads one. Only your session's threads are yours to read and answer.",
    tools: {
      threads: tool({
        description: "Your threads, newest first: each one's id, title, when it last changed, and its last message (from the person or an agent).",
        parameters: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: (_, { caller }) => ({
          threads: [...readable(caller)].sort((a, b) => b.lastAt - a.lastAt).map((t) => {
            const last = state.messages.findLast((m) => m.thread === t.id);
            return { id: t.id, title: t.title, lastAt: t.lastAt, ...(last ? { last: { id: last.id, from: last.from, text: last.text } } : {}) };
          }),
        }),
      }),
      thread: tool({
        description: "One of your threads, by its id, and its messages oldest first; with since (a message's id), only the ones after it.",
        parameters: { type: "object", properties: { id: { type: "string" }, since: { type: "string" } }, required: ["id"] },
        annotations: { readOnlyHint: true },
        execute: ({ id, since }, { caller }) => {
          const thread = find(id, sessionOf(caller));
          const all = state.messages.filter((m) => m.thread === thread.id);
          const from = since ? all.findIndex((m) => m.id === since) + 1 : 0;
          return { id: thread.id, title: thread.title, messages: all.slice(from).map(({ thread: _, ...m }) => m) };
        },
      }),
      reply: tool({
        description: `Answers in one of your threads, up to ${MAX_CHARS} characters: { thread, text, replyTo?: the message you answer, id?: your own id for it, so a retry adds nothing }. Answers its id.`,
        parameters: { type: "object", properties: { thread: { type: "string" }, text: { type: "string" }, replyTo: { type: "string" }, id: { type: "string" } }, required: ["thread", "text"] },
        execute: ({ thread, text, replyTo, id }, { caller }) => commands.as(caller).reply(thread, id ?? crypto.randomUUID(), text, replyTo),
      }),
    },
    events: { message },
    eventStore: file.events.store,
  });
  return { state, commands, mcp };
});

/**
 * The file's Statewire host as one fetch handler (@alto-os/sdk/statewire's statewireFile): its state for the page at
 * /sw, and its MCP server for onMcp's request. Built once per LiveWorker, on its first request; `env` is the LiveWorker's.
 */
export const inboxHost = (file: InboxFile, env: unknown, sql: FileSql): ((request: Request) => Promise<Response>) => statewireFile(() => InboxHost(file), env, sql);

/**
 * What an agent session gets back from the file's MCP server (index.ts onMcp), without the `message` events of threads
 * not bound to that session (`heard`), on every path that hands out events: an events/stream's notifications, an
 * events/poll's result, and statewire's wait_for_events tool (its structured result and its text), whether the answer
 * comes as JSON or as an event stream. Statewire's event filter sees only who subscribed, not the session they came
 * through, so the file scrubs its own answers. Everything else passes as it came; a dropped event's cursor is passed
 * over, so a read resumed later drops it again.
 */
export async function scopeEvents(response: Response, heard: (thread: unknown) => boolean): Promise<Response> {
  const type = response.headers.get("content-type") ?? "";
  if (!response.body || !(type.includes("text/event-stream") || type.includes("application/json"))) return response;
  type Occurrence = { name?: unknown; data?: { thread?: unknown } };
  const kept = (e: Occurrence) => e?.name !== "message" || heard(e.data?.thread);
  /** One JSON-RPC message, scrubbed; null when it is an event this session doesn't hear. */
  const scrub = (msg: { method?: string; params?: Occurrence; result?: { events?: Occurrence[]; structuredContent?: { events?: Occurrence[] }; content?: { type?: string; text?: string }[] } }) => {
    if (msg.method === "notifications/events/event") return msg.params && !kept(msg.params) ? null : msg;
    const r = msg.result;
    if (Array.isArray(r?.events)) r.events = r.events.filter(kept);
    const waited = r?.structuredContent;
    if (Array.isArray(waited?.events)) {
      waited.events = waited.events.filter(kept);
      // The text is the same result, as statewire writes it.
      r!.content = (r!.content ?? []).map((c) => (c.type === "text" ? { ...c, text: JSON.stringify(waited, null, 2) } : c));
    }
    return msg;
  };
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  if (type.includes("application/json")) {
    const text = await response.text();
    let out = text;
    try {
      const msg = scrub(JSON.parse(text));
      out = msg ? JSON.stringify(msg) : "";
    } catch {
      // Not JSON-RPC: as it came.
    }
    return new Response(out, { status: response.status, statusText: response.statusText, headers });
  }
  const enc = new TextEncoder();
  let buf = "";
  /** One SSE frame, scrubbed: undefined drops it. */
  const frame = (f: string): string | undefined => {
    let out = "";
    for (const line of f.split(/(?<=\n)/)) {
      const m = /^data: ?(.*?)(\r?\n)?$/.exec(line);
      if (!m) {
        out += line;
        continue;
      }
      try {
        const msg = scrub(JSON.parse(m[1]!));
        if (!msg) return undefined;
        out += `data: ${JSON.stringify(msg)}${m[2] ?? ""}`;
      } catch {
        out += line;
      }
    }
    return out;
  };
  const body = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new TransformStream<string, Uint8Array>({
      transform(chunk, out) {
        buf += chunk;
        let m: RegExpExecArray | null;
        while ((m = /\r?\n\r?\n/.exec(buf))) {
          const f = buf.slice(0, m.index + m[0].length);
          buf = buf.slice(m.index + m[0].length);
          const kept = frame(f);
          if (kept !== undefined) out.enqueue(enc.encode(kept));
        }
      },
      flush(out) {
        const kept = buf && frame(buf);
        if (kept) out.enqueue(enc.encode(kept));
      },
    }),
  );
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}
