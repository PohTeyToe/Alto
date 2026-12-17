// The Source tab: where the example came from, as a chat. What the agent was asked (prompt.md) is the person's
// message, with the model and effort the agent ran at under it; then the agent's run (trajectory.atif.json,
// scripts/trajectory.ts) as its turns: what it said, and its tool calls (Calls), a click on one opening what came back
// in a dialog. No timings. The run is ATIF, read with atif-ui's reader (packages/atif-ui's atif.ts: its types and how
// it names a call); its first message is the prompt, so it shows once. Loaded on the first visit to the tab.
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
import { Fragment, useEffect, useRef, useState } from "react";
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
        addCall(turn, action);
        actions.delete(action.action_id);
      } else if (part.action_id === undefined && (part.type ?? "text") === "text" && part.text?.trim()) turn.parts.push({ text: part.text });
    }
    for (const action of actions.values()) addCall(turn, action);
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

/** Diffs' viewer on the page's own background, so a command reads as part of the conversation, not a box. */
const CLEAR = ":host { --diffs-light-bg: transparent; --diffs-dark-bg: transparent; }";
/** A command's lines with no padding above, so its first line sits beside its ">". */
const COMMAND = `${CLEAR} code { padding-block: 0; }`;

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
 * A run of calls to one tool with no words between them. Shell commands are lines of their own, each after a ">" that
 * says how it ended (green done, red failed, grey unknown), laid out by cmdfold (which breaks lines only where the
 * shell allows them, its continuation lines indented under the ">") and highlighted as the Code tab highlights. Any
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

function Command({ action, cwd }: { action: Action; cwd?: string }) {
  const response = useResponse(action, cwd);
  const state = stateOf(action);
  return (
    <>
      <button type="button" className="shell-row" aria-haspopup="dialog" aria-label={`${response.title}: show the response`} onClick={response.open}>
        <span className="shell-mark" data-state={state} title={state === "failed" ? "Failed" : state === "done" ? "Done" : undefined}>
          &gt;
        </span>
        <File
          file={{ name: "command.sh", contents: fold(action.canonical!.shell_command!.command), lang: "bash" }}
          options={{ disableFileHeader: true, disableLineNumbers: true, overflow: "wrap", unsafeCSS: COMMAND }}
        />
      </button>
      {response.element}
    </>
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
          options={{ disableFileHeader: true, disableLineNumbers: true, overflow: "wrap", unsafeCSS: CLEAR }}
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
              <Fragment key={j}>{"text" in part ? <Text text={part.text} /> : <Calls calls={part.calls} cwd={cwd} />}</Fragment>
            ))}
          </li>
        ),
      )}
    </ol>
  );
}
