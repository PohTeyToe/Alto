// The Source tab: where the example came from, as a chat. What the agent was asked (prompt.md) is the person's
// message, with the model and effort the agent ran at under it; then the agent's run
// (trajectory.atif.json, scripts/trajectory.ts) as its turns: what it said, and each tool call as a row naming the
// tool, with its input always shown (a shell command folded by cmdfold and highlighted as the Code tab highlights) and
// what came back behind a toggle; no timings. The run is ATIF, read with
// atif-ui's reader (packages/atif-ui's atif.ts: its types and how it names a call); its first message is the prompt, so
// it shows once. Loaded on the first visit to the tab.
import {
  atifActionFailed,
  atifActionLabel,
  atifCwd,
  type Action,
  type AtifTrajectoriesDocument,
  type Step,
} from "atif-ui/atif";
import { File } from "@pierre/diffs/react";
import { fold } from "cmdfold";
import { Fragment, useEffect, useState } from "react";
import { markdownHtml } from "./markdown.ts";

const Text = ({ text }: { text: string }) => <div className="doc" dangerouslySetInnerHTML={{ __html: markdownHtml(text) }} />;

const said = (step: Step) =>
  (step.content ?? [])
    .map((p) => (p.action_id === undefined && (p.type ?? "text") === "text" ? (p.text ?? "") : ""))
    .join("")
    .trim();

/** A turn: the person's message, or the agent's steps up to the next one, each its words and calls in order. */
type Turn = { who: "user"; text: string } | { who: "agent"; parts: ({ text: string } | { action: Action })[] };

function turnsOf(document: AtifTrajectoriesDocument | undefined, prompt: string | undefined): { turns: Turn[]; cwd?: string } {
  const turns: Turn[] = prompt === undefined ? [] : [{ who: "user", text: prompt.trim() }];
  const root = document?.trajectories.find((t) => t.trajectory.parent_trajectory_id === undefined);
  if (!root) return { turns };
  for (const step of root.steps) {
    if (step.source === "user") {
      const text = said(step);
      // The run's first message is the prompt shown above.
      if (text && !(turns.length === 1 && turns[0].who === "user" && turns[0].text === text)) turns.push({ who: "user", text });
      continue;
    }
    if (step.source !== "agent") continue;
    let turn = turns.at(-1);
    if (turn?.who !== "agent") turns.push((turn = { who: "agent", parts: [] }));
    const actions = new Map((step.actions ?? []).map((a) => [a.action_id, a]));
    for (const part of step.content ?? []) {
      const action = part.action_id === undefined ? undefined : actions.get(part.action_id);
      if (action) {
        turn.parts.push({ action });
        actions.delete(action.action_id);
      } else if (part.action_id === undefined && (part.type ?? "text") === "text" && part.text?.trim()) turn.parts.push({ text: part.text });
    }
    for (const action of actions.values()) turn.parts.push({ action });
  }
  return { turns, cwd: atifCwd(root) };
}

/** A Claude model's id as people say it ("claude-opus-5-5": "Claude Opus 5.5"), any other model's as it is. */
const modelName = (id: string) => {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d))?(?:-\d{8})?$/.exec(id);
  return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}` : id;
};

const EFFORTS: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/** The model the agent ran on, and the effort when the trace records it: "Claude Opus 5.5 · Medium". */
function modelLine(document: AtifTrajectoriesDocument): string | undefined {
  const model = document.trajectories[0]?.trajectory.agent?.model;
  if (!model?.name) return undefined;
  const effort = model.reasoning_effort;
  return [modelName(model.name), effort && (EFFORTS[effort] ?? effort)].filter(Boolean).join(" · ");
}

const outputOf = (action: Action) =>
  (action.output ?? [])
    .map((p) => p.text ?? (p.data ? JSON.stringify(p.data, null, 2) : ""))
    .join("\n")
    .trim();

function Call({ action, cwd }: { action: Action; cwd?: string }) {
  const { name, description } = atifActionLabel(action, cwd);
  const command = action.canonical?.shell_command?.command;
  const output = [outputOf(action), action.error?.message].filter(Boolean).join("\n");
  return (
    <div className="call" data-failed={atifActionFailed(action) || undefined}>
      <div className="call-head">
        <span className="call-name">{name}</span>
        {description && <span className="call-line">{description}</span>}
      </div>
      {/* What it ran, always shown: a shell command laid out by cmdfold (which breaks lines only where the shell
          allows them) and highlighted as the Code tab highlights; another tool's input as JSON. */}
      <File
        className="call-input"
        file={{ name: command !== undefined ? "command.sh" : "input.json", contents: command !== undefined ? fold(command) : JSON.stringify(action.arguments ?? {}, null, 2), lang: command !== undefined ? "bash" : "json" }}
        options={{ disableFileHeader: true, disableLineNumbers: true, overflow: "wrap" }}
      />
      {output && (
        <details className="call-out">
          <summary>Response</summary>
          <pre className="call-body">{output}</pre>
        </details>
      )}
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
  return (
    <ol className="transcript">
      {turns.map((turn, i) =>
        turn.who === "user" ? (
          <li key={i} className="turn user-turn" aria-label="Prompt">
            <Text text={turn.text} />
            {i === 0 && document && modelLine(document) && <p className="run-line">{modelLine(document)}</p>}
          </li>
        ) : (
          <li key={i} className="turn agent-turn" aria-label="Agent">
            {turn.parts.map((part, j) => (
              <Fragment key={j}>{"text" in part ? <Text text={part.text} /> : <Call action={part.action} cwd={cwd} />}</Fragment>
            ))}
          </li>
        ),
      )}
    </ol>
  );
}
