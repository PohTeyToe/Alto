// A session's agent, live: its Claude Code log as its Agentbase host sent it (the cloud keeps the raw chunks,
// workers/cloud/agentbase.ts AgentTrace), folded here with @assistant-ui/trajectory's LogFold, a line at a time, and
// drawn as the steps so far. Loaded only on the page of a session that runs on a host (Agents.tsx).
import { useEffect, useRef, useState } from "react";
import { claudeCodeFold, type LogFold } from "@assistant-ui/trajectory/convert";
import type { Action, Step } from "@assistant-ui/trajectory";
import { readTrace, type TraceRow } from "../lib/agent-sessions";

/** How often the page asks for what the host sent since, while it is shown. */
const POLL_MS = 1500;
/** A tool's output, at most, as the page shows it (characters). */
const OUTPUT_SHOWN = 4000;

type Log = { fold: LogFold; lines: string[]; size: number; first: number };
const encoder = new TextEncoder();

/** The folds of a session's logs, from its chunks in order. False from apply: a chunk past a gap, so read again from 0. */
function traceFold() {
  const logs = new Map<string, Log>();
  const wholes = new Map<string, string>();
  return {
    apply(row: TraceRow): boolean {
      if (row.whole) {
        wholes.set(row.path, row.text);
        for (const log of logs.values()) log.fold.toolResult(row.path, row.text);
        return true;
      }
      let log = logs.get(row.path);
      if (!log || row.offset === 0) {
        // The session's id is the log's name: <project>/<session>.jsonl.
        const session = row.path.slice(row.path.lastIndexOf("/") + 1).replace(/\.jsonl$/, "");
        log = { fold: claudeCodeFold({ path: row.path, session, persisted: (name) => wholes.get(name) }), lines: [], size: 0, first: row.seq };
        logs.set(row.path, log);
      }
      if (row.offset !== log.size) return false;
      log.size += encoder.encode(row.text).length;
      // A chunk ends at a line's end (the tailer's), so every line in it is whole.
      for (const line of row.text.split("\n").slice(0, -1)) {
        log.lines.push(line);
        log.fold.line(line, log.lines.length);
        const replay = log.fold.replay;
        if (replay) for (let j = 0; j < replay.upTo; j++) log.fold.replayLine(log.lines[j]!, j + 1);
      }
      return true;
    },
    /** The conversation's log the agent writes now: the one that started last. */
    current: () => [...logs.values()].sort((a, b) => b.first - a.first)[0]?.fold,
  };
}

export default function AgentTranscript({ id }: { id: string }) {
  const [steps, setSteps] = useState<readonly Step[]>();
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    let dead = false;
    let fold = traceFold();
    let after = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      timer = undefined;
      try {
        for (;;) {
          const { rows, more } = await readTrace(id, after);
          if (dead) return;
          for (const row of rows) {
            if (!fold.apply(row)) {
              // Something was missed (the host started a file over meanwhile): the whole log again.
              fold = traceFold();
              after = 0;
              break;
            }
            after = row.seq;
          }
          if (!more) break;
        }
        setError(undefined);
        // a new array, so the page draws what the fold changed in place
        setSteps([...(fold.current()?.steps ?? [])]);
      } catch (e) {
        if (!dead) setError((e as Error).message);
      }
      if (!dead && document.visibilityState === "visible") timer = setTimeout(read, POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && timer === undefined) void read();
    };
    void read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      dead = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id]);

  useEffect(() => {
    const el = box.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [steps]);

  return (
    <div
      ref={box}
      className="agents-trace"
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {error && <p className="agents-error" role="alert">{error}</p>}
      {!steps ? <p className="agents-empty">Reading the agent's log…</p> : steps.length === 0 ? <p className="agents-empty">Nothing yet: the agent's log comes here as it writes it.</p> : steps.map((s, i) => <StepRow key={s.step_id ?? i} step={s} />)}
    </div>
  );
}

const textOf = (parts: { type?: string; text?: string }[] | undefined) =>
  (parts ?? [])
    .filter((p) => (p.type === undefined || p.type === "text") && p.text)
    .map((p) => p.text)
    .join("\n");

/** What a tool call is about, in one line: its command, its file, or its arguments. */
function gist(a: Action): string {
  const args = a.arguments ?? {};
  for (const key of ["command", "file_path", "path", "pattern", "url", "description", "prompt"]) {
    const v = args[key];
    if (typeof v === "string" && v) return v.split("\n")[0]!.slice(0, 200);
  }
  const all = JSON.stringify(args);
  return all === "{}" ? "" : all.slice(0, 200);
}

function StepRow({ step }: { step: Step }) {
  if (step.source === "user") {
    const text = textOf(step.content);
    return text ? <div className="agents-step agents-step-user">{text}</div> : null;
  }
  if (step.source !== "agent") return null;
  const actions = new Map((step.actions ?? []).map((a) => [a.action_id, a]));
  const shown = new Set<string>();
  const parts = (step.content ?? []).map((p, i) => {
    if (p.type === "action" && p.action_id) {
      const a = actions.get(p.action_id);
      if (!a) return null;
      shown.add(a.action_id);
      return <ToolRow key={a.action_id} action={a} />;
    }
    if (p.type === "reasoning") return null;
    return p.text ? (
      <div key={i} className="agents-step-text">
        {p.text}
      </div>
    ) : null;
  });
  const rest = (step.actions ?? []).filter((a) => !shown.has(a.action_id));
  return (
    <div className="agents-step">
      {parts}
      {rest.map((a) => (
        <ToolRow key={a.action_id} action={a} />
      ))}
    </div>
  );
}

function ToolRow({ action }: { action: Action }) {
  const output = textOf(action.output);
  const running = action.output === undefined && action.end_time === undefined;
  return (
    <details className={action.errored ? "agents-tool agents-tool-failed" : "agents-tool"}>
      <summary>
        <code>{action.name ?? "tool"}</code> <span className="agents-tool-gist">{gist(action)}</span>
        {running && <span className="agents-tool-running"> running…</span>}
      </summary>
      {output && <pre className="agents-log-detail">{output.length > OUTPUT_SHOWN ? `${output.slice(0, OUTPUT_SHOWN)}…` : output}</pre>}
    </details>
  );
}
