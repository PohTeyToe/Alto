// A copy of assistant-ui/tracehub tracehub/src/web/views.tsx at 730b10940fcf429da6a6eca06c324b1a1a9d24f2: change it there, then pnpm tracehub:sync.
import { Fragment, type ReactNode } from "react";
import {
  mergeConversations,
  type ContextConversation,
} from "../../../src/protocol/context.js";
import { harnessEvent } from "../../../src/protocol/harness.js";
import { AGENTS } from "../../../src/protocol/sessionRef.js";
import type { Message, Run, Turn } from "../../../src/protocol/trace.js";
import type {
  CommitTraces,
  PullTraces,
  TraceDocument,
  TraceSession as Session,
  Uploader,
} from "../../../src/protocol/pages.js";
import { markdownHtml } from "./markdown.js";

// Every page is a rail and its conversations. The rail holds the page's
// title and facts and lists the conversations; each conversation, a
// context conversation or a session with the commits it made, reads on
// its own in time order, with an outline of its prompts, runs and commits
// beside it. A row is a picture and one column of text under a name line.
// Messages are clamped to three lines, commits are one-line markers, and
// subagent runs fold to one line.
// Server-rendered: folds are <details>. The one script, PAGE_SCRIPT, puts
// times into the viewer's time zone, shows one conversation at a time
// (the one the address names; without the script they follow one
// another), and runs "Show more": it measures each clamp and cuts it on a
// whole line, or shows a message that nearly fits in full.

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const WEEKDAYS = "Sun Mon Tue Wed Thu Fri Sat".split(" ");

// Short forms in UTC, until the script localizes them: "05:34 UTC"
// (time), "Wed, Oct 28" (day), "Oct 28, 05:34 UTC" (short).
type TimeForm = "time" | "day" | "short";

export function utcTime(at: string, form: TimeForm): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "";
  const d = new Date(time);
  const clock = `${d.toISOString().slice(11, 16)} UTC`;
  const date = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  if (form === "time") return clock;
  if (form === "day") return `${WEEKDAYS[d.getUTCDay()]}, ${date}`;
  return `${date}, ${clock}`;
}

const utcFull = (at: string) => {
  const time = Date.parse(at);
  return Number.isNaN(time)
    ? ""
    : new Date(time).toISOString().slice(0, 16).replace("T", " ") + " UTC";
};

function Time({ at, form = "short" }: { at: string; form?: TimeForm }) {
  return (
    <time dateTime={at} data-form={form} title={utcFull(at)}>
      {utcTime(at, form)}
    </time>
  );
}

// In the browser: the timeline's day lines, again in the viewer's time
// zone, then every time, the full date and time in its title. Then the
// clamps, measured whenever their width changes (on load, on resize, when
// a fold opens): a message that runs more than two lines past the first
// three is cut after its third line, inside its bubble, and faded; any
// other shows in full, without its "Show more".
export const PAGE_SCRIPT = `(()=>{const f=o=>new Intl.DateTimeFormat([],o),F={time:f({hour:"numeric",minute:"2-digit"}),day:f({weekday:"short",month:"short",day:"numeric"}),short:f({month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})},full=f({dateStyle:"medium",timeStyle:"short"});for(const s of document.querySelectorAll(".timeline")){s.querySelectorAll(":scope>.day").forEach(e=>e.remove());let last;for(const r of s.querySelectorAll(":scope>[data-at]")){const k=new Date(r.dataset.at).toDateString();if(k===last)continue;last=k;const e=document.createElement("div"),t=document.createElement("time");e.className="day";t.dateTime=r.dataset.at;t.dataset.form="day";e.append(t);r.before(e)}}for(const t of document.querySelectorAll("time[data-form]")){const d=new Date(t.dateTime);if(isNaN(d))continue;t.textContent=F[t.dataset.form].format(d);t.title=full.format(d)}
const SHOWN=3,SLACK=2,cuts=new WeakMap(),text=c=>c.querySelector(":scope>.text");
const reset=c=>{text(c).style.maxHeight="";const el=cuts.get(c);if(el){el.style.maxHeight="";el.classList.remove("cut");cuts.delete(c)}};
const rows=t=>{const top=t.getBoundingClientRect().top,r=document.createRange(),w=document.createTreeWalker(t,NodeFilter.SHOW_TEXT),boxes=[];for(let n;(n=w.nextNode());){const el=n.parentElement.closest(".md,.withheld");if(!el||!n.data.trim())continue;r.selectNodeContents(n);for(const b of r.getClientRects())if(b.height)boxes.push({t:b.top-top,b:b.bottom-top,el})}boxes.sort((a,b)=>a.t-b.t);const out=[];for(const b of boxes){const l=out.at(-1);if(l&&b.t<l.b-1)l.b=Math.max(l.b,b.b);else out.push({...b})}return out};
const fit=cs=>{cs=cs.filter(c=>!c.classList.contains("open"));cs.forEach(reset);const plans=cs.map(c=>{const t=text(c);if(!t.clientWidth)return null;const ls=rows(t);if(ls.length<=SHOWN+SLACK)return{c};const a=ls[SHOWN-1],b=ls[SHOWN],el=a.el,cut=a.b+Math.min((b.t-a.b)/2,4),pad=parseFloat(getComputedStyle(el).paddingBottom)||0,top=el.getBoundingClientRect().top-t.getBoundingClientRect().top,h=Math.round(cut+pad-top);return{c,el,cut:top+h,el_h:h}});for(const p of plans){if(!p)continue;p.c.classList.toggle("fits",!p.el);if(!p.el)continue;text(p.c).style.maxHeight=p.cut+"px";p.el.style.maxHeight=p.el_h+"px";p.el.classList.add("cut");cuts.set(p.c,p.el)}};
const widths=new WeakMap(),ro=new ResizeObserver(es=>fit(es.filter(e=>{const w=Math.round(e.contentRect.width);if(widths.get(e.target)===w)return false;widths.set(e.target,w);return w>0}).map(e=>e.target)));document.querySelectorAll(".clamp").forEach(c=>ro.observe(c));
document.addEventListener("toggle",e=>{const c=e.target.closest&&e.target.closest(".clamp");if(c)fit([c])},true);
const wrap=document.querySelector(".wrap"),cs=wrap?[...wrap.querySelectorAll(".conv")]:[];if(cs.length){const pick=()=>{const t=location.hash.length>1&&document.getElementById(location.hash.slice(1)),c=(t&&t.closest(".conv"))||cs[0];for(const x of cs)x.hidden=x!==c;for(const a of wrap.querySelectorAll(".item"))a.classList.toggle("on",a.hash==="#"+c.id);if(t&&t!==c)t.scrollIntoView()};addEventListener("hashchange",pick);pick()}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest(".clamp>.more");if(!b)return;const c=b.parentElement,open=!c.classList.contains("open");c.classList.toggle("open",open);b.setAttribute("aria-expanded",String(open));b.textContent=open?"Show less":"Show more";if(open)reset(c);else{fit([c]);if(c.getBoundingClientRect().top<0)c.scrollIntoView({block:"nearest"})}})})()`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// "21h 29m", "45m", "2d 3h".
export function duration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`;
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

// "3.0.1" (turn 3, its run 0, that run's turn 1) reads #4.1.2.
export const turnLabel = (path: string) =>
  "#" +
  path
    .split(".")
    .map((n) => Number(n) + 1)
    .join(".");

const anchor = (prefix: string, path: string) =>
  `${prefix}-t${path.replace(/\./g, "-")}`;

const firstLine = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean) ?? "";

// ---- The timeline, as data ----

// Who wrote a message: a person (a GitHub login), an agent, an agent
// instructing a subagent (a brief, or steering it later), or the agent's
// harness (a CI event, a hook's feedback: never a prompt).
type Author =
  | { kind: "person"; login: string }
  | { kind: "agent"; name: string }
  | { kind: "brief"; from?: string; to: string }
  | { kind: "system"; label: string; summary: string };

// A system message's author: what kind of event, and its one line.
export function systemAuthor(text: string): Author {
  const event = harnessEvent(text);
  return {
    kind: "system",
    label: event?.label ?? "System",
    summary: event?.summary ?? firstLine(text),
  };
}

const authorOf = (m: Message, agent: string, user: Author): Author =>
  m.role === "agent"
    ? { kind: "agent", name: agent }
    : m.role === "system"
      ? systemAuthor(m.text)
      : user;

interface MessageItem {
  kind: "message";
  at: string;
  author: Author;
  text: string;
  url?: string;
  withheld?: true;
  id?: string;
  // The message as written, when text is its English translation.
  original?: { from: string; text: string };
}

interface CommitItem {
  kind: "commit";
  at: string;
  sha?: string;
  url?: string;
}

interface RunItem {
  kind: "run";
  at: string;
  agent: string;
  title: string;
  items: Item[];
  // Its messages, from the first to the last, and the commits it made.
  messages: number;
  ms: number;
  commits: number;
}

type Item = MessageItem | CommitItem | RunItem;

const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);

const sessionPrefix = (s: Session) =>
  `s-${s.id.replace(/[^A-Za-z0-9_-]/g, "")}`;

// The people who uploaded: an author who is one of them (login, name or
// first name) is that person; any other author is an agent.
export function personOf(uploaders: Uploader[]) {
  const logins = new Map<string, string>();
  for (const u of uploaders)
    for (const name of [u.login, u.name, u.name.split(/\s+/)[0]])
      if (name && !logins.has(name.toLowerCase()))
        logins.set(name.toLowerCase(), u.login);
  return (author: string) => logins.get(author.toLowerCase());
}

// A message's text in English: its translation, with the original kept.
function textOf(m: {
  text: string;
  translation?: { from: string; text: string } | undefined;
}): Pick<MessageItem, "text" | "original"> {
  return m.translation?.text
    ? {
        text: m.translation.text,
        original: { from: m.translation.from, text: m.text },
      }
    : { text: m.text };
}

function conversationItems(
  conversations: ContextConversation[],
  uploaders: Uploader[],
): MessageItem[] {
  const loginOf = personOf(uploaders);
  return conversations.flatMap((c) =>
    c.messages.map((m): MessageItem => {
      const login = loginOf(m.author);
      const url = m.url ?? c.url;
      return {
        kind: "message",
        at: m.at,
        author: login
          ? { kind: "person", login }
          : { kind: "agent", name: m.author },
        ...textOf(m),
        ...(url ? { url } : {}),
        ...(m.withheld ? { withheld: true as const } : {}),
      };
    }),
  );
}

// A turn's messages and its runs. In a subagent, every user message is
// its parent's: the brief that starts it, or steering later.
function turnItems(
  turns: Turn[],
  agent: string,
  user: Author,
  prefix: string,
  base?: string,
): Item[] {
  return turns.flatMap((turn, i) => {
    const path = base === undefined ? String(i) : `${base}.${i}`;
    const messages = turn.messages.map((m, j): MessageItem => ({
      kind: "message",
      at: m.at,
      author: authorOf(m, agent, user),
      ...textOf(m),
      ...(m.withheld ? { withheld: true as const } : {}),
      ...(j === 0 ? { id: anchor(prefix, path) } : {}),
    }));
    const runs = turn.runs.flatMap((run, r) =>
      runItems(run, agent, prefix, `${path}.${r}`, turn.at),
    );
    return [...messages, ...runs];
  });
}

function runItems(
  run: Run,
  agent: string,
  prefix: string,
  path: string,
  at: string,
  title?: string,
): RunItem[] {
  const ownAgent = run.agent ?? agent;
  if (
    run.turns.every((turn) => !turn.changes.length) &&
    run.turns.some((turn) => turn.runs.some((nested) => nested.agent))
  ) {
    let titled = false;
    return run.turns.flatMap((turn, i) =>
      turn.runs.flatMap((nested, r) => {
        const inherited =
          nested.agent && !titled ? (title ?? run.label) : undefined;
        titled ||= Boolean(nested.agent);
        return runItems(
          nested,
          ownAgent,
          prefix,
          `${path}.${i}.${r}`,
          turn.at,
          inherited,
        );
      }),
    );
  }
  const item = runOf(
    turnItems(
      run.turns,
      ownAgent,
      { kind: "brief", from: agent, to: run.label || "subagent" },
      prefix,
      path,
    ),
    ownAgent,
    run.label,
    run.turns[0]?.at ?? at,
  );
  if (title !== undefined) item.title = title;
  return [item];
}

// A subagent's title: its description (a phrase, not a kind such as
// "general-purpose"), else the first sentence of its brief.
export function runTitle(label: string, brief: string): string {
  if (/\s/.test(label.trim())) return label.trim();
  const line = firstLine(brief).replace(
    /^(?:#+\s*)?(?:\*\*)?(?:goal|task|brief|context|instructions?)(?:\*\*)?\s*:\s*(?:\*\*)?\s*/i,
    "",
  );
  const sentence = line.split(/(?<=[.!?])\s/)[0] ?? "";
  const text = sentence.replace(/[.!?]$/, "") || label || "Subagent";
  if (text.length <= 80) return text[0]!.toUpperCase() + text.slice(1);
  const cut = text.slice(0, 80);
  const word = cut.lastIndexOf(" ");
  return (
    text[0]!.toUpperCase() + cut.slice(1, word > 40 ? word : 80).trimEnd() + "…"
  );
}

function messagesIn(items: Item[]): MessageItem[] {
  return items.flatMap((i) =>
    i.kind === "message" ? [i] : i.kind === "run" ? messagesIn(i.items) : [],
  );
}

function runOf(
  items: Item[],
  agent: string,
  label: string,
  at: string,
  commits = 0,
): RunItem {
  const brief = items.find(
    (i): i is MessageItem => i.kind === "message" && i.author.kind === "brief",
  );
  const all = messagesIn(items);
  const times = all.map((m) => Date.parse(m.at));
  return {
    kind: "run",
    at: items[0]?.at ?? at,
    agent,
    title: runTitle(label, brief && !brief.withheld ? brief.text : ""),
    items,
    messages: all.length,
    ms: times.length ? Math.max(...times) - Math.min(...times) : 0,
    commits,
  };
}

// A Claude Code subagent uploaded on its own, because the session that
// launched it ran outside the repository: its prompts are that agent's.
const isSubagentSession = (s: Session) =>
  s.agent === "claude" && s.id.startsWith("agent-");

// A session is uploaded at each commit with its part of the turns. A turn
// is the same turn in every upload that has it (it starts at the same
// time), so the uploads merge into one session that the latest names; a
// later upload of a message or run replaces the earlier one, except that
// a message withheld in any upload stays withheld.
function mergedSessions(docs: TraceDocument[]): Session[] {
  const byName = new Map<string, Session[]>();
  for (const doc of docs)
    for (const s of doc.sessions)
      byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  return [...byName.values()].map((uploads) => {
    if (uploads.length === 1) return uploads[0]!;
    const ordered = [...uploads].sort((a, b) =>
      byTime(a.committedAt, b.committedAt),
    );
    return {
      ...ordered.at(-1)!,
      turns: mergeTurns(ordered.map((s) => s.turns)),
    };
  });
}

// Keys for items that share a time: the time and how many came before
// with the same time.
function keyed<T>(items: T[], key: (item: T) => string): [string, T][] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const k = key(item);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return [`${k}\0${n}`, item];
  });
}

function mergeTurns(uploads: Turn[][]): Turn[] {
  const messagesOf = (t: Turn) =>
    keyed(t.messages, (m) => `${m.role}\0${m.at}`);
  const runsOf = (t: Turn) =>
    keyed(t.runs, (r) => `${r.label}\0${r.turns[0]?.at ?? ""}`);
  const byStart = new Map<string, Turn>();
  for (const turns of uploads)
    for (const [key, turn] of keyed(turns, (t) => t.at)) {
      const seen = byStart.get(key);
      if (!seen) {
        byStart.set(key, turn);
        continue;
      }
      const messages = new Map(messagesOf(seen));
      for (const [k, m] of messagesOf(turn))
        if (!messages.get(k)?.withheld) messages.set(k, m);
      const runs = new Map([...runsOf(seen), ...runsOf(turn)]);
      byStart.set(key, {
        at: turn.at,
        messages: [...messages.values()].sort((a, b) => byTime(a.at, b.at)),
        changes: turn.changes.length ? turn.changes : seen.changes,
        runs: [...runs.values()],
      });
    }
  return [...byStart.values()].sort((a, b) => byTime(a.at, b.at));
}

function sessionItems(s: Session, prefix: string, commits: number): Item[] {
  if (isSubagentSession(s)) {
    const items = turnItems(
      s.turns,
      s.agent,
      { kind: "brief", to: s.agent },
      prefix,
    );
    return items.length
      ? [runOf(items, s.agent, s.title ?? "", s.committedAt, commits)]
      : [];
  }
  return turnItems(
    s.turns,
    s.agent,
    { kind: "person", login: s.uploader.login },
    prefix,
  );
}

// One conversation of the page, read on its own: a session, or a context
// conversation with the subagent sessions it started. Its items are in
// time order, with the commits its sessions made, so a reply always
// follows the prompt it answers.
export interface Section {
  kind: "session" | "conversation";
  at: string;
  title: string;
  items: Item[];
  login?: string;
  agent?: string;
  url?: string;
}

export interface Timeline {
  // By their first message.
  sections: Section[];
  people: string[];
  agents: string[];
  prompts: number;
  commits: number;
  // The commits that have a trace.
  traced: number;
  // From the first prompt to the last commit.
  span?: { from: string; to: string };
}

export interface TimelineInput {
  context: ContextConversation[];
  docs: { doc: TraceDocument; sha?: string; url?: string }[];
  uploaders: Uploader[];
  commits: number;
}

export function timeline(input: TimelineInput): Timeline {
  const docs = input.docs.map((d) => d.doc);
  const sessions = mergedSessions(docs);
  const uploaders = [...input.uploaders, ...sessions.map((s) => s.uploader)];

  // A session's commits, each at the time that session made it.
  const commitsOf = (name: string): CommitItem[] => {
    const made = new Map<string, CommitItem>();
    for (const { doc, sha, url } of input.docs) {
      const upload = doc.sessions.find((s) => s.name === name);
      if (!upload) continue;
      made.set(sha ?? doc.traceId, {
        kind: "commit",
        at: upload.committedAt,
        ...(sha ? { sha } : {}),
        ...(url ? { url } : {}),
      });
    }
    return [...made.values()];
  };

  const conversations = new Map(
    input.context.map((c): [string, Section] => [
      c.ref,
      {
        kind: "conversation",
        at: "",
        title: c.title ?? "Conversation",
        items: conversationItems([c], uploaders),
        ...(c.url ? { url: c.url } : {}),
      },
    ]),
  );
  const spokeBefore = (at: string): Section | undefined => {
    let last: { at: string; section: Section } | undefined;
    for (const section of conversations.values())
      for (const m of section.items)
        if (
          m.kind === "message" &&
          m.author.kind === "agent" &&
          byTime(m.at, at) <= 0 &&
          (!last || byTime(m.at, last.at) > 0)
        )
          last = { at: m.at, section };
    return last?.section;
  };

  const sections = [...conversations.values()];
  for (const s of sessions) {
    const commits = commitsOf(s.name);
    const items = [
      ...sessionItems(s, sessionPrefix(s), commits.length),
      ...commits,
    ];
    const home = isSubagentSession(s)
      ? spokeBefore(items[0]?.at ?? s.committedAt)
      : undefined;
    if (home) home.items.push(...items);
    else
      sections.push({
        kind: "session",
        at: "",
        title:
          s.title ??
          firstLine(
            messagesIn(items).find(
              (m) => !m.withheld && m.author.kind !== "system",
            )?.text ?? s.agent,
          ),
        items,
        login: s.uploader.login,
        agent: s.agent,
      });
  }

  for (const section of sections) {
    // A commit two of its sessions made shows once, at the later time.
    const commits = new Map<string, CommitItem>();
    const rest: Item[] = [];
    for (const item of section.items)
      if (item.kind !== "commit") rest.push(item);
      else if (byTime(item.at, commits.get(item.sha ?? "")?.at ?? "") <= 0)
        continue;
      else commits.set(item.sha ?? "", item);
    section.items = [...rest, ...commits.values()].sort((a, b) =>
      byTime(a.at, b.at),
    );
    section.at = section.items[0]?.at ?? "";
    // A subagent was briefed by the agent of its conversation that spoke
    // last before it, else the first.
    const spoke = section.items.filter(
      (i): i is MessageItem =>
        i.kind === "message" && i.author.kind === "agent",
    );
    for (const run of section.items)
      if (run.kind === "run") {
        const before = spoke.filter((m) => byTime(m.at, run.at) <= 0).at(-1);
        const parent = (before ?? spoke[0])?.author;
        if (parent?.kind !== "agent") continue;
        for (const m of run.items)
          if (
            m.kind === "message" &&
            m.author.kind === "brief" &&
            !m.author.from
          )
            m.author = { ...m.author, from: parent.name };
      }
  }
  const shown = sections
    .filter((section) => section.items.length)
    .sort((a, b) => byTime(a.at, b.at));

  const people = new Set<string>();
  const agents = new Set<string>();
  const prompts: MessageItem[] = [];
  const walk = (list: Item[]) => {
    for (const item of list) {
      if (item.kind === "run") {
        agents.add(item.agent);
        walk(item.items);
      } else if (item.kind === "message" && item.author.kind === "person") {
        people.add(item.author.login);
        prompts.push(item);
      }
    }
  };
  for (const section of shown) {
    if (section.agent) agents.add(section.agent);
    walk(section.items);
  }
  prompts.sort((a, b) => byTime(a.at, b.at));
  const all = shown.flatMap((section) => section.items);
  const times = (items: Item[]) => items.map((i) => i.at).sort(byTime);
  const first = prompts[0]?.at ?? times(all)[0];
  const last =
    times(all.filter((i) => i.kind === "commit")).at(-1) ?? times(all).at(-1);
  return {
    sections: shown,
    people: [...people],
    agents: [...agents],
    prompts: prompts.length,
    commits: input.commits,
    traced: new Set(input.docs.map((d) => d.sha ?? d.doc.traceId)).size,
    ...(first && last ? { span: { from: first, to: last } } : {}),
  };
}

// ---- The timeline, as HTML ----

const githubUser = (login: string) =>
  `https://github.com/${encodeURIComponent(login)}`;

function Person({ login, face = true }: { login: string; face?: boolean }) {
  return (
    <a className="user" href={githubUser(login)}>
      {face && (
        <img
          className="face"
          src={`${githubUser(login)}.png?size=64`}
          alt=""
          width={16}
          height={16}
          loading="lazy"
        />
      )}
      {login}
    </a>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div
      className="md"
      dangerouslySetInnerHTML={{ __html: markdownHtml(text) }}
    />
  );
}

// Text that may run past three lines gets the clamp and its "Show more".
const mayOverflow = (texts: string[]) => {
  const text = texts.join("\n\n");
  return text.length > 180 || text.split("\n").length > 3;
};

function Body({ m }: { m: MessageItem }) {
  return m.withheld ? (
    <p className="withheld" id={m.id}>
      Withheld: it looked sensitive.
    </p>
  ) : m.original ? (
    <div className="translated" id={m.id}>
      <details className="original">
        <summary>
          Translated from {m.original.from} ·{" "}
          <span className="show">Show original</span>
          <span className="hide">Hide original</span>
        </summary>
        <Markdown text={m.original.text} />
      </details>
      <Markdown text={m.text} />
    </div>
  ) : (
    <div
      className="md"
      id={m.id}
      dangerouslySetInnerHTML={{ __html: markdownHtml(m.text) }}
    />
  );
}

// One message, or an agent's turn: its messages clamped together.
// A message's time, linked to it when it has a link.
function MessageTime({ m }: { m: MessageItem }) {
  return m.url ? (
    <a href={m.url}>
      <Time at={m.at} form="time" />
    </a>
  ) : (
    <Time at={m.at} form="time" />
  );
}

// The same minute as the time shown above it.
const sameMinute = (a: string, b: string) =>
  new Date(a).toISOString().slice(0, 16) ===
  new Date(b).toISOString().slice(0, 16);

// Under a shared name line, a message's own time, unless it reads the
// same as the one above.
function Stamp({ m, above }: { m: MessageItem; above: string }) {
  return sameMinute(m.at, above) ? null : (
    <p className="stamp">
      <MessageTime m={m} />
    </p>
  );
}

function Clamped({ messages }: { messages: MessageItem[] }) {
  const bodies = messages.map((m, i) => (
    <Fragment key={i}>
      {i > 0 && <Stamp m={m} above={messages[i - 1]!.at} />}
      <Body m={m} />
    </Fragment>
  ));
  if (!mayOverflow(messages.map((m) => (m.withheld ? "" : m.text))))
    return messages.length === 1 ? (
      bodies[0]
    ) : (
      <div className="text">{bodies}</div>
    );
  return (
    <div className="clamp">
      <div className="text">{bodies}</div>
      <button type="button" className="more" aria-expanded="false">
        Show more
      </button>
    </div>
  );
}

const GROUP_MS = 5 * 60_000;

const sameAuthor = (a: Author, b: Author) =>
  a.kind === b.kind && JSON.stringify(a) === JSON.stringify(b);

const BRANDS = new Set<string>(AGENTS);

// An agent's own mark; anyone else, whose kind the data does not say, is
// their initial.
function Mark({ name }: { name: string }) {
  const brand = name.toLowerCase();
  return BRANDS.has(brand) ? (
    <span className={`mark mark-${brand}`} role="img" aria-label={name} />
  ) : (
    <span className="mark initial" aria-hidden="true">
      {name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

// Who wrote a row. A brief is its sender's: the agent that briefed.
const nameOf = (author: Exclude<Author, { kind: "person" }>) =>
  author.kind === "agent"
    ? author.name
    : author.kind === "system"
      ? author.label
      : (author.from ?? "agent");

function Avatar({ author }: { author: Author }) {
  return author.kind === "person" ? (
    <img
      className="face"
      src={`${githubUser(author.login)}.png?size=64`}
      alt=""
      width={24}
      height={24}
      loading="lazy"
    />
  ) : (
    <Mark name={nameOf(author)} />
  );
}

function Who({ author }: { author: Author }) {
  return author.kind === "person" ? (
    <Person login={author.login} face={false} />
  ) : (
    <b>{nameOf(author)}</b>
  );
}

// A message, or an agent's turn: its consecutive messages. A picture, then
// the name and the time over the text; a row that continues the one above
// leaves out the picture and the name, and the time when it reads the
// same.
function MessageRow({
  messages,
  above,
  id,
}: {
  messages: MessageItem[];
  // The time shown above, when the row continues the one above it.
  above?: string;
  id?: string | undefined;
}) {
  const m = messages[0]!;
  const grouped = above !== undefined;
  return (
    <div
      className={`row ${m.author.kind}${grouped ? " grouped" : ""}`}
      data-at={m.at}
      id={id}
    >
      <span className="av">{!grouped && <Avatar author={m.author} />}</span>
      <div className="body">
        {(!grouped || !sameMinute(m.at, above)) && (
          <p className="who">
            {!grouped && <Who author={m.author} />}
            <MessageTime m={m} />
          </p>
        )}
        <Clamped messages={messages} />
      </div>
    </div>
  );
}

// What the harness wrote into the user's side: a muted one-line row,
// its label and summary, that opens to the full text.
function SystemRow({ m, id }: { m: MessageItem; id?: string | undefined }) {
  const author = m.author as Extract<Author, { kind: "system" }>;
  return (
    <div className="row system" data-at={m.at} id={id}>
      <span className="av">
        <span className="system-icon" aria-hidden="true" />
      </span>
      <details className="sys" id={m.id}>
        <summary>
          <span className="sys-label">{author.label}</span>
          {m.withheld ? (
            <span className="sys-summary">Withheld: it looked sensitive.</span>
          ) : (
            author.summary && (
              <span className="sys-summary">{author.summary}</span>
            )
          )}
          <MessageTime m={m} />
          <span className="chevron" aria-hidden="true" />
        </summary>
        {!m.withheld && <pre className="sys-text">{m.text}</pre>}
      </details>
    </div>
  );
}

function CommitRow({ c, id }: { c: CommitItem; id?: string | undefined }) {
  const sha = c.sha ? <code>{c.sha.slice(0, 7)}</code> : null;
  return (
    <p className="row commit" data-at={c.at} id={id}>
      <span className="av">
        <span className="commit-icon" aria-hidden="true" />
      </span>
      <span className="made">
        Committed {sha && (c.url ? <a href={c.url}>{sha}</a> : sha)}{" "}
        <Time at={c.at} form="time" />
      </span>
    </p>
  );
}

function RunRow({
  run,
  top,
  id,
}: {
  run: RunItem;
  top: boolean;
  id?: string | undefined;
}) {
  const meta = [
    "Subagent",
    ...(run.ms >= 1000 ? [duration(run.ms)] : []),
    plural(run.messages, "message"),
    ...(run.commits ? [plural(run.commits, "commit")] : []),
  ].join(" · ");
  return (
    <div className="row" data-at={top ? run.at : undefined} id={id}>
      <span className="av">
        <Mark name={run.agent} />
      </span>
      <details className="run">
        <summary>
          <span className="run-title">{run.title}</span>
          <span className="run-meta">
            {meta} · <Time at={run.at} form="time" />
          </span>
          <span className="chevron" aria-hidden="true" />
        </summary>
        <div className="run-body">
          <Items items={run.items} />
        </div>
      </details>
    </div>
  );
}

// An agent's consecutive messages are one turn, until a person, a
// commit, a subagent or a new day; anyone else's stand alone.
type Block =
  | Exclude<Item, MessageItem>
  | { kind: "turn"; at: string; messages: MessageItem[] };

function blocks(items: Item[]): Block[] {
  const out: Block[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind !== "message") out.push(item);
    else if (
      item.author.kind === "agent" &&
      last?.kind === "turn" &&
      sameAuthor(last.messages[0]!.author, item.author) &&
      utcTime(last.at, "day") === utcTime(item.at, "day")
    )
      last.messages.push(item);
    else out.push({ kind: "turn", at: item.at, messages: [item] });
  }
  return out;
}

// The top-level timeline carries day lines; a run's items do not.
function Items({
  items,
  top = false,
  oid,
}: {
  items: Item[];
  top?: boolean;
  // The prefix of the ids the outline links to.
  oid?: string;
}) {
  let lastDay: string | undefined;
  const list = blocks(items);
  return (
    <div className={top ? "timeline" : "items"}>
      {list.map((block, i) => {
        const prev = list[i - 1];
        const day = utcTime(block.at, "day");
        const newDay = top && day !== lastDay;
        if (top) lastDay = day;
        const system =
          block.kind === "turn" && block.messages[0]!.author.kind === "system";
        const grouped =
          block.kind === "turn" &&
          !system &&
          prev?.kind === "turn" &&
          sameAuthor(prev.messages[0]!.author, block.messages[0]!.author) &&
          Date.parse(block.at) - Date.parse(prev.messages.at(-1)!.at) <
            GROUP_MS &&
          !newDay;
        return (
          <Fragment key={i}>
            {newDay && (
              <div className="day">
                <Time at={block.at} form="day" />
              </div>
            )}
            {system ? (
              <SystemRow m={block.messages[0]!} id={oid && `${oid}-${i}`} />
            ) : block.kind === "turn" ? (
              <MessageRow
                messages={block.messages}
                id={oid && `${oid}-${i}`}
                {...(grouped && prev?.kind === "turn"
                  ? { above: prev.messages.at(-1)!.at }
                  : {})}
              />
            ) : block.kind === "commit" ? (
              <CommitRow c={block} id={oid && `${oid}-${i}`} />
            ) : (
              <RunRow run={block} top={top} id={oid && `${oid}-${i}`} />
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

// What a section is, in words: who, with which agent, in how many
// prompts; or a thread and its messages.
function sectionFacts(s: Section) {
  const messages = messagesIn(s.items);
  const prompts = messages.filter((m) => m.author.kind === "person").length;
  const commits = s.items.filter(
    (i): i is CommitItem & { sha: string } => i.kind === "commit" && !!i.sha,
  );
  const facts =
    s.kind === "session"
      ? [s.agent!, ...(prompts ? [plural(prompts, "prompt")] : [])]
      : ["Thread", plural(messages.length, "message")];
  return { facts, commits, ms: byTime(s.items.at(-1)!.at, s.at) };
}

// The rail: the page's title and facts, then its conversations, each a
// link to its section.
function Rail({ title, t }: { title: ReactNode; t: Timeline }) {
  const facts: [string, ReactNode][] = [
    ["People", t.people.map((login) => <Person key={login} login={login} />)],
    ...(t.span
      ? ([
          [
            "Span",
            <span title={`${utcFull(t.span.from)} – ${utcFull(t.span.to)}`}>
              {duration(byTime(t.span.to, t.span.from))}
            </span>,
          ],
        ] as [string, ReactNode][])
      : []),
    ["Prompts", String(t.prompts)],
    [
      "Commits",
      t.traced < t.commits
        ? `${t.traced} of ${t.commits} traced`
        : String(t.commits),
    ],
    [
      "Agents",
      t.agents.map((name) => (
        <span key={name} className="user">
          <Mark name={name} />
          {name}
        </span>
      )),
    ],
  ];
  return (
    <aside className="rail">
      {title}
      <dl className="facts">
        {facts.map(([name, value]) =>
          (Array.isArray(value) ? value.length : value) ? (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {t.sections.length > 1 && (
        <>
          <p className="label">Conversations</p>
          <nav>
            {t.sections.map((s, i) => {
              const { facts, commits } = sectionFacts(s);
              return (
                <a key={i} className="item" href={`#c${i + 1}`}>
                  <b>{s.title}</b>
                  <small>
                    {s.login && (
                      <>
                        <span className="user">
                          <img
                            className="face"
                            src={`${githubUser(s.login)}.png?size=64`}
                            alt=""
                            width={16}
                            height={16}
                            loading="lazy"
                          />
                          {s.login}
                        </span>
                        {" · "}
                      </>
                    )}
                    {s.agent && <Mark name={s.agent} />}
                    {facts.join(" · ")}
                  </small>
                  <small>
                    {commits.map((c) => (
                      <Fragment key={c.sha}>
                        <code>{c.sha.slice(0, 7)}</code>{" "}
                      </Fragment>
                    ))}
                    {commits.length > 0 && "· "}
                    <Time at={s.at} />
                  </small>
                </a>
              );
            })}
          </nav>
        </>
      )}
    </aside>
  );
}

// What a conversation asked for and made, as links to those rows: each
// prompt's first line, each subagent run, and each commit.
function Outline({ items, oid }: { items: Item[]; oid: string }) {
  type Entry = { i: number; at: string; text: string; mark?: string };
  const list = blocks(items);
  const entries = list.flatMap((block, i): Entry[] => {
    if (block.kind === "commit")
      return [{ i, at: block.at, text: block.sha?.slice(0, 7) ?? "" }];
    if (block.kind === "run")
      return [{ i, at: block.at, text: block.title, mark: block.agent }];
    const m = block.messages[0]!;
    return m.author.kind === "person"
      ? [{ i, at: block.at, text: m.withheld ? "Withheld" : firstLine(m.text) }]
      : [];
  });
  if (!entries.length) return null;
  return (
    <nav className="outline">
      <p className="label">Outline</p>
      {entries.map((e) => {
        const kind = list[e.i]!.kind;
        return (
          <a key={e.i} className={`o-${kind}`} href={`#${oid}-${e.i}`}>
            {kind === "commit" ? (
              <>
                <span className="commit-icon" aria-hidden="true" />
                {e.text ? <code>{e.text}</code> : <span>Committed</span>}
              </>
            ) : (
              <>
                {e.mark && <Mark name={e.mark} />}
                <span className="o-text">{e.text}</span>
              </>
            )}
            <Time at={e.at} form="time" />
          </a>
        );
      })}
    </nav>
  );
}

// A conversation on the stage: its items, and beside them its outline.
// One of several is headed by what it is and its facts.
function Conversation({
  s,
  id,
  head,
}: {
  s: Section;
  id: string;
  head: boolean;
}) {
  const { facts, commits, ms } = sectionFacts(s);
  return (
    <section className="conv" id={id}>
      <div className="main">
        {head && (
          <>
            <h2>{s.title}</h2>
            <p className="meta">
              {s.login && (
                <>
                  <Person login={s.login} />
                  {" · "}
                </>
              )}
              {s.agent && <Mark name={s.agent} />}
              {[
                ...facts,
                ...(ms >= 1000 ? [duration(ms)] : []),
                ...(commits.length ? [plural(commits.length, "commit")] : []),
              ].join(" · ")}
            </p>
          </>
        )}
        <Items items={s.items} top oid={id} />
      </div>
      <Outline items={s.items} oid={id} />
    </section>
  );
}

// A page: the rail, and beside it the conversations. With the page script
// one conversation shows at a time, the one the address names; without
// it they follow one another. A page with one conversation has no list
// and no second title.
function TimelineView({
  title,
  t,
  empty,
  after,
}: {
  title: ReactNode;
  t: Timeline | undefined;
  empty: string;
  after?: ReactNode;
}) {
  if (!t?.sections.length)
    return (
      <>
        {title}
        <p className="muted">{empty}</p>
      </>
    );
  return (
    <div className="wrap">
      <Rail title={title} t={t} />
      <div className="stage">
        {t.sections.map((s, i) => (
          <Conversation
            key={i}
            s={s}
            id={`c${i + 1}`}
            head={t.sections.length > 1}
          />
        ))}
        {after}
      </div>
    </div>
  );
}

// ---- The line map (trace pages) ----

// Per file of the sourcemap: the turns that wrote the commit's lines.
export function lineMap(sourcemap: Session["sourcemap"]) {
  return Object.entries(sourcemap)
    .map(([path, lines]) => {
      const counts = new Map<string, number>();
      for (const turn of Object.values(lines))
        counts.set(turn, (counts.get(turn) ?? 0) + 1);
      const turns = [...counts].sort(([a], [b]) =>
        a.localeCompare(b, undefined, { numeric: true }),
      );
      return { path, lines: Object.keys(lines).length, turns };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

// The first user message of the turn at a path.
function promptAt(turns: Turn[], path: string): string {
  const [i, ...rest] = path.split(".").map(Number);
  const turn = turns[i ?? -1];
  if (!turn) return "";
  if (rest.length >= 2) {
    const run = turn.runs[rest[0]!];
    return run ? promptAt(run.turns, rest.slice(1).join(".")) : "";
  }
  const m = turn.messages.find((m) => m.role === "user");
  return m && !m.withheld ? firstLine(m.translation?.text ?? m.text) : "";
}

function LineMap({ doc }: { doc: TraceDocument }) {
  const rows = doc.sessions.flatMap((s) =>
    lineMap(s.sourcemap).map((f) => ({ ...f, s, prefix: sessionPrefix(s) })),
  );
  if (!rows.length) return null;
  return (
    <details className="linemap">
      <summary>Line map: which prompt wrote each file's lines</summary>
      <ul>
        {rows.map((f) => (
          <li key={`${f.prefix}/${f.path}`}>
            <code>{f.path}</code>
            <span className="turns">
              {f.turns.map(([turn, n]) => (
                <a
                  key={turn}
                  className="badge"
                  href={`#${anchor(f.prefix, turn)}`}
                  title={turnLabel(turn)}
                >
                  {promptAt(f.s.turns, turn).slice(0, 48) || turnLabel(turn)} ×
                  {n}
                </a>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ---- Pages ----

const github = (owner: string, repo: string, rest = "") =>
  `https://github.com/${owner}/${repo}${rest}`;

function Title({
  text,
  href,
  tag,
}: {
  text: string;
  href: string;
  tag: string;
}) {
  return (
    <h1>
      {text}{" "}
      <a className="num" href={href}>
        {tag}
      </a>
    </h1>
  );
}

export function HomePage() {
  return (
    <>
      <h1>Tracehub</h1>
      <p>
        The agent traces behind a commit: the conversations that asked for the
        work, and each agent session turn by turn. Open one from a commit&apos;s{" "}
        <code>Assisted-by</code> link or a pull request&apos;s Tracehub icon.
      </p>
      <p className="muted">
        Pages: <code>/t/:owner/:repo/:trace</code>,{" "}
        <code>/c/:owner/:repo/:sha</code>, <code>/pr/:owner/:repo/:number</code>
        ; add <code>.json</code> for the data.
      </p>
    </>
  );
}

export function TracePage({
  owner,
  repo,
  traceId,
  doc,
}: {
  owner: string;
  repo: string;
  traceId: string;
  doc: TraceDocument | null;
}) {
  const title = doc?.sessions.find((s) => s.title)?.title ?? "Trace";
  const t = doc
    ? timeline({
        context: [],
        docs: [{ doc }],
        uploaders: [],
        commits: 1,
      })
    : undefined;
  return (
    <TimelineView
      title={
        <Title
          text={title}
          href={github(owner, repo)}
          tag={`${owner}/${repo}`}
        />
      }
      t={t}
      empty={
        doc
          ? "This trace has no messages."
          : `No trace has been uploaded under ${traceId} yet.`
      }
      after={doc && <LineMap doc={doc} />}
    />
  );
}

export function CommitPage({ data }: { data: CommitTraces }) {
  const { owner, repo, sha } = data;
  const url = github(owner, repo, `/commit/${sha}`);
  const t = timeline({
    context: [],
    docs: data.traces.map((doc) => ({ doc, sha, url })),
    uploaders: [],
    commits: 1,
  });
  return (
    <TimelineView
      title={<Title text="Commit" href={url} tag={sha.slice(0, 7)} />}
      t={t}
      empty="No trace is attached to this commit."
    />
  );
}

export function PullPage({
  data,
  mergeCommits = [],
}: {
  data: PullTraces;
  mergeCommits?: string[];
}) {
  const { owner, repo, number } = data;
  const byId = new Map(data.traces.map((d) => [d.traceId, d]));
  const commits = data.commits.filter((c) => !mergeCommits.includes(c.sha));
  const docs = data.commits.flatMap((c) =>
    c.traceIds.flatMap((id) => {
      const doc = byId.get(id);
      return doc
        ? [{ doc, sha: c.sha, url: github(owner, repo, `/commit/${c.sha}`) }]
        : [];
    }),
  );
  const t = timeline({
    context: mergeConversations(data.context.map((c) => c.context)),
    docs,
    uploaders: data.context.map((c) => c.uploader),
    commits: commits.length,
  });
  t.traced = new Set(
    commits
      .filter((c) => c.traceIds.some((id) => byId.has(id)))
      .map((c) => c.sha),
  ).size;
  return (
    <TimelineView
      title={
        <Title
          text={data.title ?? "Pull request"}
          href={github(owner, repo, `/pull/${number}`)}
          tag={`#${number}`}
        />
      }
      t={t}
      empty="No traces are attached to this pull request yet."
    />
  );
}
