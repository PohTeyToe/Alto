// The Source tab: where the example came from, as a chat. What the agent was asked (prompt.md) is the person's
// message; then the agent's run (trajectory.atif.json, scripts/trajectory.ts) as its turns, headed once by the model
// and effort it ran at: what it said, and its tool calls (Calls), a click on one opening what came back in a dialog.
// No timings per step; the run's totals close it. The run is ATIF, read with atif-ui's reader (packages/atif-ui's atif.ts: its types and how
// it names a call); its first message is the prompt, so it shows once. Loaded on the first visit to the tab.
import {
  atifActionFailed,
  atifActionLabel,
  atifCwd,
  atifTotals,
  formatCostUsd,
  type Action,
  type AtifTrajectoriesDocument,
  type Step,
} from "atif-ui/atif";
import { File } from "@pierre/diffs/react";
import { fold } from "cmdfold";
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { THEMES } from "./code-theme.ts";
import { markdownHtml } from "./markdown.ts";

const Text = ({ text }: { text: string }) => <div className="doc" dangerouslySetInnerHTML={{ __html: markdownHtml(text) }} />;

const said = (step: Step) =>
  (step.content ?? [])
    .map((p) => (p.action_id === undefined && (p.type ?? "text") === "text" ? (p.text ?? "") : ""))
    .join("")
    .trim();

/** A turn: the person's message, or the agent's steps up to the next one, each its words and calls in order. */
type Turn = { who: "user"; text: string } | { who: "agent"; parts: ({ text: string } | { calls: Action[] })[] };

/** Adds a call to the turn: to the block before it when that is calls of the same tool, with no words between. */
function addCall(turn: { parts: ({ text: string } | { calls: Action[] })[] }, action: Action) {
  const last = turn.parts.at(-1);
  if (last && "calls" in last && last.calls[0].name === action.name) last.calls.push(action);
  else turn.parts.push({ calls: [action] });
}

function turnsOf(document: AtifTrajectoriesDocument | undefined, prompt: string | undefined): { turns: Turn[]; cwd?: string } {
  const turns: Turn[] = prompt === undefined ? [] : [{ who: "user", text: prompt.trim() }];
  const root = document?.trajectories.find((t) => t.trajectory.parent_trajectory_id === undefined);
  if (!root) return { turns };
  for (const step of root.steps) {
    if (step.source === "user") {
      const text = said(step);
      // The run's first message is the prompt shown above, though an agent may wrap it in its own (Antigravity's
      // <USER_REQUEST>, with the time and the model picked).
      if (text && !(turns.length === 1 && turns[0].who === "user" && text.includes(turns[0].text))) turns.push({ who: "user", text });
      continue;
    }
    if (step.source !== "agent") continue;
    let turn = turns.at(-1);
    if (turn?.who !== "agent") turns.push((turn = { who: "agent", parts: [] }));
    const actions = new Map((step.actions ?? []).map((a) => [a.action_id, a]));
    for (const part of step.content ?? []) {
      const action = part.action_id === undefined ? undefined : actions.get(part.action_id);
      if (action) {
        addCall(turn, action);
        actions.delete(action.action_id);
      } else if (part.action_id === undefined && (part.type ?? "text") === "text" && part.text?.trim()) turn.parts.push({ text: part.text });
    }
    for (const action of actions.values()) addCall(turn, action);
  }
  return { turns, cwd: atifCwd(root) };
}

/** A model's id as people say it ("claude-opus-5-5": "Opus 5.5", "gemini-4-neon": "Gemini 4 Neon"), else as it is. */
const modelName = (id: string) => {
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d))?(?:-\d{8})?$/.exec(id);
  if (claude) return `${cap(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  if (/^gemini-[\w.-]+$/.test(id)) return id.split("-").map((w) => (/^\d/.test(w) ? w : cap(w))).join(" ");
  return id;
};

const EFFORTS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/** The model the agent ran on, as people say it, and the effort when the trace records it. */
function modelOf(document: AtifTrajectoriesDocument): { name: string; effort?: string } | undefined {
  const model = document.trajectories[0]?.trajectory.agent?.model;
  if (!model?.name) return undefined;
  const effort = model.reasoning_effort;
  return { name: modelName(model.name), ...(effort && { effort: EFFORTS[effort] ?? effort }) };
}

const tokens = (n: number) => (n < 1000 ? `${n}` : n < 1e6 ? `${Math.round(n / 100) / 10}k` : `${Math.round(n / 1e5) / 10}M`);
const took = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** The whole run, once, at its end: "Worked for 18s · 7 steps · 140.5k in · 1.5k out · $0.16". */
function totalsLine(document: AtifTrajectoriesDocument): string | undefined {
  const t = atifTotals(document);
  const line = [
    t.total_duration_ms !== undefined && `Worked for ${took(t.total_duration_ms)}`,
    t.total_steps !== undefined && `${t.total_steps} steps`,
    t.total_input_tokens !== undefined && `${tokens(t.total_input_tokens)} in`,
    t.total_output_tokens !== undefined && `${tokens(t.total_output_tokens)} out`,
    t.total_cost_usd !== undefined && formatCostUsd(t.total_cost_usd),
  ].filter(Boolean);
  return line.length ? line.join(" · ") : undefined;
}

const outputOf = (action: Action) =>
  (action.output ?? [])
    .map((p) => p.text ?? (p.data ? JSON.stringify(p.data, null, 2) : ""))
    .join("\n")
    .trim();

/** Diffs' viewer on the page's own background, so a command reads as part of the conversation, not a box. */
const CLEAR = ":host { --diffs-light-bg: transparent; --diffs-dark-bg: transparent; }";
/**
 * A piece moved right by whole columns. A heredoc's body has one faint dotted line down its left, drawn once for the
 * whole body (on its code block, so the dots run on), at the column its command starts in, and its text a step right
 * of that: Diffs pads each line by a column, and every shift is in the code's own columns.
 */
const shifted = (p: Piece) =>
  p.body
    ? `code { margin-inline-start: ${(p.shift ?? 2) - 1}ch; } [data-line] { padding-inline-start: 2ch; }`
    : p.shift
      ? `[data-line] { margin-inline-start: ${p.shift}ch; }`
      : "";

/**
 * A command's lines with no padding above, so its first line sits beside its icon, and no scroll bar: Diffs scrolls
 * its code sideways (overflow-x: scroll), and where scroll bars take room (Safari, scroll bars shown) that adds a
 * track under every piece. Its lines wrap, so nothing needs it.
 */
const COMMAND = `${CLEAR} pre, code { margin-block: 0; padding-block: 0; } code { overflow-x: hidden; scrollbar-width: none; }`;

/** How a call ended: failed (an error result), done (a result came back), or unknown (none in the trace). */
const stateOf = (action: Action) => (atifActionFailed(action) ? "failed" : action.output || action.end_time ? "done" : "unknown");

/** The response of a call, in a dialog: Esc or a click outside closes it, and focus goes back to the call. */
function useResponse(action: Action, cwd?: string) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { description, subject } = atifActionLabel(action, cwd);
  const title = description ?? subject?.split("\n", 1)[0] ?? action.name ?? "Tool call";
  const output = [outputOf(action), action.error?.message].filter(Boolean).join("\n");
  const open = () => dialog.current?.showModal();
  const element = (
    <dialog ref={dialog} className="response" aria-label={`Response: ${title}`} onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}>
      <div className="response-head">
        <span className="call-name">{action.name ?? "Tool"}</span>
        <span className="response-title">{title}</span>
        <button type="button" className="response-close" aria-label="Close" onClick={() => dialog.current?.close()}>
          ×
        </button>
      </div>
      <pre className="response-body">{output || "No output."}</pre>
    </dialog>
  );
  return { title, open, element };
}

/**
 * A run of calls to one tool with no words between them. Shell commands are lines of their own, each after a terminal icon that
 * says how it ended (green done, red failed, grey unknown), laid out by cmdfold (which breaks lines only where the
 * shell allows them, its continuation lines indented under the icon) and highlighted as the Code tab highlights, a
 * heredoc's body in the language of the file it writes (pieces). Any
 * other tool's calls are a block, each call's input as JSON. A click on a call opens what came back.
 */
function Calls({ calls, cwd }: { calls: Action[]; cwd?: string }) {
  if (calls.every((a) => a.canonical?.shell_command)) {
    return (
      <div className="shell">
        {calls.map((action) => (
          <Command key={action.action_id} action={action} cwd={cwd} />
        ))}
      </div>
    );
  }
  return (
    <div className="call" data-failed={calls.some(atifActionFailed) || undefined}>
      <div className="call-head">
        <span className="call-name">{calls[0].name ?? "Tool"}</span>
      </div>
      {calls.map((action) => (
        <Call key={action.action_id} action={action} cwd={cwd} />
      ))}
    </div>
  );
}

const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/;
const TARGET = /(?:>>?|\btee\s+(?:-a\s+)?)\s*(['"]?)([^\s'";&|<>]+)\1/;

/** A piece of a command: bash, or a heredoc's body; `shift` moves it right by that many columns. */
interface Piece {
  name: string;
  text: string;
  lang?: "bash" | "text";
  shift?: number;
  body?: true;
  /** The heredoc this piece's last line opens: where `<<'EOF'` is on it, and its length. Or `closes`: the piece is
   * the line that ends one, the word alone. */
  opens?: { at: number; length: number };
  closes?: true;
}

/**
 * A folded command as pieces to highlight, on one grid of whole columns: bash, except a heredoc's body, which is
 * named for the file it writes (`cat > vite.config.ts <<'EOF'`), so Diffs picks its language from the name as the
 * Code tab's does, or plain text. The body sits one step (2 columns) in from the line that opens it, and its closing
 * word under that line, wherever cmdfold put it. cmdfold leaves heredoc bodies as they were, so their lines are the
 * agent's.
 */
function pieces(command: string): Piece[] {
  const out: Piece[] = [];
  const lines = command.split("\n");
  let bash: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    bash.push(lines[i]);
    const open = HEREDOC.exec(lines[i]);
    if (!open) continue;
    const end = lines.findIndex((l, j) => j > i && l.replace(/^\t+/, "") === open[2]);
    if (end < 0) continue;
    out.push({ name: "command.sh", text: bash.join("\n"), lang: "bash", opens: { at: open.index, length: open[0].length } });
    bash = [];
    const at = /^ */.exec(lines[i])![0].length;
    const target = TARGET.exec(lines[i].slice(0, open.index))?.[2] ?? TARGET.exec(lines[i])?.[2];
    const text = lines.slice(i + 1, end).join("\n");
    out.push({ ...(target ? { name: target.split("/").pop()! } : { name: "heredoc.txt", lang: "text" as const }), text, shift: at + 2, body: true });
    out.push({ name: "command.sh", text: lines[end], lang: "bash", shift: at, closes: true });
    i = end;
  }
  if (bash.length) out.push({ name: "command.sh", text: bash.join("\n"), lang: "bash" });
  return out.filter((p) => p.lang !== "bash" || p.text !== "" || out.length === 1);
}

/** Lucide's "terminal" (ISC), the >_ before a shell command, colored by how the call ended (styles.css). */
const TerminalIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" x2="20" y1="19" y2="19" />
  </svg>
);

interface Guide {
  left: number;
  top: number;
  height: number;
}

/**
 * A command's indent guides, as an editor draws them (VS Code's): at each indent column (every 2), a line from the
 * first to the last of a run of lines nested deeper than that column, blank lines inside it included, line box to
 * line box. The command's lines are on one grid: a piece's lines start at its column (`data-base`: a heredoc's body
 * 2 in from the line that opens it), plus their own indentation. Measured from the drawn lines, again when they
 * change or wrap differently.
 */
function useGuides(ref: RefObject<HTMLSpanElement | null>, parts: Piece[]): Guide[] {
  const [guides, setGuides] = useState<Guide[]>([]);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = (): boolean => {
      const origin = box.getBoundingClientRect();
      const lines: { indent?: number; top: number; bottom: number }[] = [];
      let col0: number | undefined;
      let ch = 0;
      for (const piece of box.querySelectorAll<HTMLElement>(".shell-piece")) {
        const root = piece.querySelector("diffs-container")?.shadowRoot;
        if (!root?.querySelector("[data-line]")) return false;
        const base = Number(piece.dataset.base ?? 0);
        for (const line of root.querySelectorAll<HTMLElement>("[data-line]")) {
          const r = line.getBoundingClientRect();
          const text = line.textContent ?? "";
          if (col0 === undefined) {
            const style = getComputedStyle(line);
            ch = parseFloat(style.fontSize) * 0.6;
            const probe = document.createElement("canvas").getContext("2d");
            if (probe) {
              probe.font = `${style.fontSize} ${style.fontFamily}`;
              ch = probe.measureText("0").width;
            }
            col0 = r.left + parseFloat(style.paddingInlineStart) - origin.left - base * ch;
          }
          const blank = text.trim() === "";
          lines.push({ ...(!blank && { indent: base + (/^ */.exec(text)![0].length) }), top: r.top - origin.top, bottom: r.bottom - origin.top });
        }
      }
      if (col0 === undefined) return false;
      const out: Guide[] = [];
      const deepest = Math.max(0, ...lines.map((l) => l.indent ?? 0));
      for (let col = 0; col < deepest; col += 2) {
        let start = -1;
        let end = -1;
        const flush = () => {
          if (start >= 0) out.push({ left: col0! + col * ch, top: lines[start]!.top, height: lines[end]!.bottom - lines[start]!.top });
          start = end = -1;
        };
        lines.forEach((l, i) => {
          if (l.indent === undefined) return; // a blank line belongs to the run around it
          if (l.indent > col) {
            // A run starts at the line under its parent, the last line at this column or less.
            if (start < 0) start = i;
            end = i;
          } else {
            flush();
          }
        });
        flush();
      }
      setGuides((before) => (JSON.stringify(before) === JSON.stringify(out) ? before : out));
      return true;
    };
    // Diffs draws each piece in a shadow root of its own, after this mounts: measure once they are all drawn, then
    // whenever one redraws or the box changes width (lines wrap differently).
    const resize = new ResizeObserver(() => void measure());
    const mutations = new MutationObserver(() => void measure());
    let frame = 0;
    const wait = () => {
      if (!measure()) {
        frame = requestAnimationFrame(wait);
        return;
      }
      resize.observe(box);
      for (const host of box.querySelectorAll("diffs-container")) if (host.shadowRoot) mutations.observe(host.shadowRoot, { childList: true, subtree: true });
    };
    wait();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [ref, parts.length]);
  return guides;
}

function Command({ action, cwd }: { action: Action; cwd?: string }) {
  const response = useResponse(action, cwd);
  const state = stateOf(action);
  const parts = pieces(fold(action.canonical!.shell_command!.command));
  const command = useRef<HTMLSpanElement>(null);
  const guides = useGuides(command, parts);
  return (
    <>
      <button type="button" className="shell-row" aria-haspopup="dialog" aria-label={`${response.title}: show the response`} onClick={response.open}>
        <span className="shell-mark" data-state={state} title={state === "failed" ? "Failed" : state === "done" ? "Done" : undefined}>
          <TerminalIcon />
        </span>
        <span className="shell-command" ref={command}>
          {parts.map((p, i) => (
            <CommandPiece key={i} piece={p} />
          ))}
          {guides.map((g, i) => (
            <span key={i} className="indent-guide" style={{ left: g.left, top: g.top, height: g.height }} aria-hidden="true" />
          ))}
        </span>
      </button>
      {response.element}
    </>
  );
}

/** Marks the tokens that make up `<<'EOF'` on the piece's last line, by where it is on the line, for DELIMITER. */
function markDelimiter(root: ShadowRoot, opens: { at: number; length: number }) {
  const line = [...root.querySelectorAll("[data-line]")].pop();
  if (!line) return;
  let offset = 0;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = offset + (node.textContent ?? "").length;
    const span = node.parentElement;
    if (span && span !== line && end > opens.at && offset < opens.at + opens.length && (node.textContent ?? "").trim()) span.setAttribute("data-delimiter", "");
    offset = end;
  }
}

/** A heredoc's delimiter, `<<'EOF'` and its closing `EOF`: one muted pair, whatever the bash grammar made of them. */
const DELIMITER = "[data-delimiter] { color: var(--muted) !important; }";

/**
 * One piece of a command, highlighted. A heredoc's closing line is all delimiter; on the line that opens one, the
 * tokens that make up `<<'EOF'` are marked after Diffs draws them (again whenever it draws them again).
 */
function CommandPiece({ piece: p }: { piece: Piece }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const host = el.current?.querySelector("diffs-container");
    if (!p.opens || !(host instanceof HTMLElement)) return;
    const opens = p.opens;
    const prepare = (root: ShadowRoot) => markDelimiter(root, opens);
    let observer: MutationObserver | undefined;
    const start = () => {
      const root = host.shadowRoot;
      if (!root) return false;
      prepare(root);
      observer = new MutationObserver(() => prepare(root));
      observer.observe(root, { childList: true, subtree: true });
      return true;
    };
    let frame = 0;
    const wait = () => {
      if (!start()) frame = requestAnimationFrame(wait);
    };
    wait();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [p.opens?.at, p.opens?.length]);
  return (
    <span ref={el} className="shell-piece" data-base={p.body ? (p.shift ?? 2) : (p.shift ?? 0)}>
      <File
        file={{ name: p.name, contents: p.text, lang: p.lang }}
        options={{
          theme: THEMES,
          disableFileHeader: true,
          disableLineNumbers: true,
          overflow: "wrap",
          unsafeCSS: `${COMMAND} ${shifted(p)} ${DELIMITER}${p.closes ? " [data-line] span { color: var(--muted) !important; }" : ""}`,
        }}
      />
    </span>
  );
}

function Call({ action, cwd }: { action: Action; cwd?: string }) {
  const response = useResponse(action, cwd);
  const { description } = atifActionLabel(action, cwd);
  return (
    <div className="call-one" data-failed={atifActionFailed(action) || undefined}>
      <button type="button" className="call-open" aria-haspopup="dialog" aria-label={`${response.title}: show the response`} onClick={response.open}>
        {description && <span className="call-line">{description}</span>}
        <File
          file={{ name: "input.json", contents: JSON.stringify(action.arguments ?? {}, null, 2), lang: "json" }}
          options={{ theme: THEMES, disableFileHeader: true, disableLineNumbers: true, overflow: "wrap", unsafeCSS: CLEAR }}
        />
      </button>
      {response.element}
    </div>
  );
}

function useLoaded<T>(load: (() => Promise<T>) | undefined): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    load?.().then((v) => live && setValue(v));
    return () => {
      live = false;
    };
  }, [load]);
  return value;
}

export default function Transcript({ prompt, trajectory }: { prompt?: () => Promise<string>; trajectory?: () => Promise<AtifTrajectoriesDocument> }) {
  const asked = useLoaded(prompt);
  const document = useLoaded(trajectory);
  if ((prompt && asked === undefined) || (trajectory && !document)) return <p className="muted pad">Loading…</p>;
  const { turns, cwd } = turnsOf(document, asked);
  const model = document && modelOf(document);
  const firstAgent = turns.findIndex((t) => t.who === "agent");
  const totals = document && totalsLine(document);
  return (
    <Fading>
      <ol className="transcript">
        {turns.map((turn, i) =>
          turn.who === "user" ? (
            <li key={i} className="turn user-turn" aria-label="Prompt">
              <Text text={turn.text} />
            </li>
          ) : (
            <li key={i} className="turn agent-turn" aria-label="Agent">
              {i === firstAgent && model && (
                <p className="agent-head">
                  <span className="avatar" aria-hidden="true">
                    ✳
                  </span>
                  <span className="agent-name">{model.name}</span>
                  {model.effort && <span className="agent-effort">· {model.effort}</span>}
                </p>
              )}
              {turn.parts.map((part, j) => (
                <Fragment key={j}>{"text" in part ? <Text text={part.text} /> : <Calls calls={part.calls} cwd={cwd} />}</Fragment>
              ))}
            </li>
          ),
        )}
        {totals && (
          <li className="totals" aria-label="The run">
            {totals}
          </li>
        )}
      </ol>
    </Fading>
  );
}

/** The tab's scroller: its content fades out at an edge it has more to scroll past (styles.css, a mask). */
function Fading({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const update = () => {
      node.dataset.above = String(node.scrollTop > 0);
      node.dataset.below = String(node.scrollTop + node.clientHeight < node.scrollHeight - 1);
    };
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    return () => {
      node.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={el} className="transcript-scroll">
      {children}
    </div>
  );
}
