// Trajectory turn grouping, model name formatting, and run totals for transcript.tsx.
import type { Action, Step, TrajectoryDocument } from "@assistant-ui/trajectory";
import { cwdOf, formatCostUsd, runTotals } from "../trajectory.ts";

const said = (step: Step) =>
  (step.content ?? [])
    .map((p) => (p.action_id === undefined && (p.type ?? "text") === "text" ? (p.text ?? "") : ""))
    .join("")
    .trim();

/** A part of the agent's turn: what it said, what it thought (a summary, when the trace keeps one), or its calls. */
export type Part = { text: string } | { thought: string } | { calls: Action[] };

/** A turn: the person's message, or the agent's steps up to the next one, each its words and calls in order. */
export type Turn = { who: "user"; text: string } | { who: "agent"; parts: Part[] };

/** Adds a call to the turn: to the block before it when that is calls of the same tool, with no words between. */
function addCall(turn: { parts: Part[] }, action: Action) {
  const last = turn.parts.at(-1);
  if (last && "calls" in last && last.calls[0].name === action.name) last.calls.push(action);
  else turn.parts.push({ calls: [action] });
}

export function turnsOf(document: TrajectoryDocument | undefined, prompt: string | undefined): { turns: Turn[]; cwd?: string } {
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
      else if (part.type === "reasoning" && part.reasoning?.text?.trim()) turn.parts.push({ thought: part.reasoning.text.trim() });
    }
    for (const action of actions.values()) addCall(turn, action);
  }
  return { turns, cwd: cwdOf(root) };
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
export function modelOf(document: TrajectoryDocument): { claude: boolean; name: string; effort?: string } | undefined {
  const model = document.trajectories[0]?.trajectory.agent?.model;
  if (!model?.name) return undefined;
  const effort = model.reasoning_effort;
  return { claude: model.name.startsWith("claude-"), name: modelName(model.name), ...(effort && { effort: EFFORTS[effort] ?? effort }) };
}

const tokens = (n: number) => (n < 1000 ? `${n}` : n < 1e6 ? `${Math.round(n / 100) / 10}k` : `${Math.round(n / 1e5) / 10}M`);
const took = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** The whole run, once, at its end: "Worked for 18s · 7 steps · 140.5k in · 1.5k out · $0.16". */
export function totalsLine(document: TrajectoryDocument): string | undefined {
  const t = runTotals(document);
  const line = [
    t.total_duration_ms !== undefined && `Worked for ${took(t.total_duration_ms)}`,
    t.total_steps !== undefined && `${t.total_steps} steps`,
    t.total_input_tokens !== undefined && `${tokens(t.total_input_tokens)} in`,
    t.total_output_tokens !== undefined && `${tokens(t.total_output_tokens)} out`,
    t.total_cost_usd !== undefined && formatCostUsd(t.total_cost_usd),
  ].filter(Boolean);
  return line.length ? line.join(" · ") : undefined;
}
