// Made-up computers with a made-up Claude Code that answers as a real one would (agents.ts): what Chat is built against
// until Alto's shell gives it the real ones. Loaded only by a page that asks for it (?agents=made-up). It behaves as the
// real path is meant to: an answer grows a line at a time, a message the person sends stands at once under the id Chat
// gave it and stays under it, and Stop cuts the turn that runs.
import type { Agent, AgentError, CallPart, Message, Sent, Source, Thread, Watched } from "./agents";

const said = (id: string, role: Message["role"], children: Message["children"], status: Message["status"] = "done"): Message => ({ type: "message", id, role, status, harness: "claude-code", ...(role === "assistant" && { model: "opus" }), children });
const call = (id: string, name: string, input: CallPart["input"], status: CallPart["status"] = "done", preview?: string, bytes?: number): CallPart => ({ type: "call", id, name, status, input, ...(preview !== undefined && { preview, bytes: bytes ?? preview.length }) });
const refuse = (code: AgentError) => Object.assign(new Error(code), { code });

const TESTS = "$ pnpm test login\n\n ✓ signs in with a code (212 ms)\n ✓ keeps the session after a reload (198 ms)\n ✓ signs out everywhere (87 ms)\n\n 3 passed";
const BEFORE: Message[] = [
  said("m1", "user", [{ type: "text", text: "The login test fails about one run in ten. Find out why and fix it." }]),
  said("m2", "assistant", [
    { type: "text", text: "I'll read the test and the session code first." },
    call("c1", "Read", { file_path: "src/auth/login.test.ts" }, "done", "import { test } from \"vitest\";\n…", 2140),
    call("c2", "Grep", { pattern: "Date.now", path: "src/auth" }, "done", "src/auth/session.ts:41:  const expires = Date.now() + TTL;"),
  ]),
];
/** One answer, as the lines of its words and the calls after them. */
type Turn = { lines: string[]; calls?: [name: string, input: CallPart["input"], preview?: string][]; after?: string[] };
const FIRST: Turn = {
  lines: ["The session reads the wall clock directly, so the test fails whenever it runs across a second boundary.", " I'll take the time from the clock the session is given, then run the tests."],
  calls: [["Edit", { file_path: "src/auth/session.ts" }], ["Bash", { command: "pnpm test login" }, TESTS]],
  after: ["Fixed: the three login tests pass, twenty runs in a row."],
};
const NEXT: Turn = {
  lines: ["On it.", " I'll look at what that touches before I change anything."],
  calls: [["Grep", { pattern: "session", path: "src" }, "src/auth/session.ts\nsrc/auth/clock.ts\nsrc/app.ts"]],
  after: ["That is in three files.", " I changed nothing yet: say the word and I'll go on."],
};

const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const AGENTS: Agent[] = [
  { harness: "claude-code", name: "Claude Code", signedIn: true, models: [{ id: "fable", name: "Fable 5.2", efforts: LEVELS, effort: "high" }, { id: "opus", name: "Opus 5.6", default: true, efforts: LEVELS, effort: "high" }, { id: "sonnet", name: "Sonnet 5.6", efforts: LEVELS.slice(0, 3) }, { id: "haiku", name: "Haiku 5.5", efforts: [] }] },
  { harness: "antigravity-cli", name: "Antigravity", signedIn: true, models: [{ id: "gemini-pro", name: "Gemini 4 Pro (High)", default: true, efforts: [] }], problem: "it can't be started from Alto yet" },
  { harness: "codex", name: "Codex", signedIn: false, models: [{ id: "gpt-6.3-astra", name: "GPT-6.3 Astra", default: true, efforts: LEVELS.slice(0, 4), effort: "medium" }] },
];
/** How the made-up world ends up, for a look at each state: &then=disconnected, no-access, account, empty, or cancel (the person says no in Alto's window). */
const then = new URLSearchParams(location.search).get("then");

/** The conversation on the one computer that is online, and who hears of its changes. */
let thread: Thread | undefined = then === "empty" ? undefined : { id: "t1", title: "Fix the flaky login test", harness: "claude-code", model: "opus", effort: "high", status: "running", can: { send: true, interrupt: true, answer: false, model: true }, mode: "acts on its own", messages: BEFORE };
let ended: Watched | undefined;
const hearing = new Set<(now: Watched) => void>();
const now = (): Watched => ended ?? { status: "live", data: thread ?? { id: "", title: "", harness: "claude-code", status: "ended", can: { send: false, interrupt: false, answer: false, model: false }, mode: "acts on its own", messages: [] } };
const tell = () => hearing.forEach((hear) => hear(now()));
const change = (to: Partial<Thread>) => ((thread = { ...thread!, ...to }), tell());
/** A message in its place under its id, or at the end. */
const put = (m: Message) => change({ messages: thread!.messages.some((o) => o.id === m.id) ? thread!.messages.map((o) => (o.id === m.id ? m : o)) : [...thread!.messages, m] });

let timer: ReturnType<typeof setTimeout> | undefined;
let turns = 0;
/** The agent's turn: its answer grows under one id, a line or a call's change at a time. */
function answer(turn: Turn) {
  const n = ++turns;
  const calls = (turn.calls ?? []).map(([name, input, preview], i) => ({ id: `t${n}c${i}`, name, input, preview }));
  // Each step: the first answer as it is then, and the one after its calls.
  const steps: Message[][] = [[said(`t${n}a`, "assistant", [], "streaming")]];
  const text = (lines: string[], upTo: number) => [{ type: "text" as const, text: lines.slice(0, upTo).join("") }];
  turn.lines.forEach((_, i) => steps.push([said(`t${n}a`, "assistant", text(turn.lines, i + 1), "streaming")]));
  const all = text(turn.lines, turn.lines.length);
  calls.forEach((c, i) => {
    const done = calls.slice(0, i).map((d) => call(d.id, d.name, d.input, "done", d.preview));
    steps.push([said(`t${n}a`, "assistant", [...all, ...done, call(c.id, c.name, c.input, "running")], "streaming")]);
    steps.push([said(`t${n}a`, "assistant", [...all, ...done, call(c.id, c.name, c.input, "done", c.preview)], i === calls.length - 1 ? "done" : "streaming")], [], []);
  });
  const first = said(`t${n}a`, "assistant", [...all, ...calls.map((c) => call(c.id, c.name, c.input, "done", c.preview))]);
  (turn.after ?? []).forEach((_, i) => steps.push([first, said(`t${n}b`, "assistant", text(turn.after!, i + 1), i === turn.after!.length - 1 ? "done" : "streaming")]));
  change({ status: "running", can: { ...thread!.can, interrupt: true } });
  let at = 0;
  const next = () => {
    const [a, b] = steps[at++] ?? [];
    if (a) put(a);
    if (b) put(b);
    if (at === 4 && then === "disconnected") return void ((ended = { status: "offline", data: thread! }), tell());
    if (at === 4 && (then === "no-access" || then === "account")) return void ((ended = { status: "ended", reason: "forbidden", message: then === "account" ? "Who is signed in changed." : "Only the app you chose as your assistant can read your agents." }), tell());
    if (at < steps.length) timer = setTimeout(next, 300);
    else change({ status: "idle", can: { ...thread!.can, interrupt: false } });
  };
  timer = setTimeout(next, 600);
}
if (thread) answer(FIRST);

const online = (host: string) => {
  if (host !== "made-up-1") throw refuse("offline");
  if (ended) throw refuse(ended.status === "ended" ? "no-access" : "offline");
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const madeUp: Source = {
  hosts(tell) {
    tell([{ id: "made-up-1", name: "Mac mini", online: true }, { id: "made-up-2", name: "MacBook Air", online: false }]);
    return () => {};
  },
  agents(host, tell) {
    if (host !== "made-up-1") return (tell({ status: "loading" }), () => {});
    // The first answer takes a moment, as the agents there are asked.
    tell({ status: "live", data: { agents: [], asking: true } });
    const answered = setTimeout(() => tell({ status: "live", data: { agents: AGENTS } }), 1200);
    return () => clearTimeout(answered);
  },
  thread(host, hear) {
    if (host !== "made-up-1") return (hear({ status: "loading" }), () => {});
    hearing.add(hear);
    hear(now());
    return () => void hearing.delete(hear);
  },
  async start(host, { harness, model, effort, message }) {
    online(host);
    // Alto's own window, which asks the person first.
    await wait(700);
    if (then === "cancel") throw refuse("cancelled");
    if (!AGENTS.some((a) => a.harness === harness && a.signedIn)) throw refuse("signed-out");
    clearTimeout(timer);
    thread = { id: `t${Date.now()}`, title: message.text.slice(0, 60), harness, model, effort, status: "running", can: { send: true, interrupt: true, answer: false, model: true }, mode: "acts on its own", messages: [said(message.id, "user", [{ type: "text", text: message.text }])] };
    tell();
    answer(NEXT);
    return { thread: thread.id };
  },
  async send(host, id, message: Sent) {
    online(host);
    if (thread?.id !== id || !thread.can.send) throw refuse("ended");
    // It stands at once, as Statewire Query's client has it stand, and the computer's own takes its place under the same id.
    put(said(message.id, "user", [{ type: "text", text: message.text }]));
    await wait(400);
    const busy = thread.status === "running";
    put(said(message.id, "user", [{ type: "text", text: message.text }]));
    // While a turn runs it waits its turn; the made-up agent reads it once it is free.
    if (!busy) answer(NEXT);
  },
  async set(host, id, to) {
    online(host);
    if (thread?.id !== id || !thread.can.model) throw refuse("ended");
    await wait(200);
    change(to);
  },
  async interrupt(host, id) {
    online(host);
    if (thread?.id !== id) throw refuse("ended");
    if (thread.status !== "running") throw refuse("idle");
    clearTimeout(timer);
    await wait(200);
    const cut = thread.messages.findLast((m) => m.status === "streaming");
    if (cut) put({ ...cut, status: "interrupted", children: cut.children.map((part) => (part.type === "call" && part.status === "running" ? { ...part, status: "unknown" as const } : part)) });
    change({ status: "idle", can: { ...thread.can, interrupt: false } });
  },
};
