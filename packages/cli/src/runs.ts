// A copy of assistant-ui/board packages/cli/src/runs.ts at fbc8436e554e44e9da829f966e90d5e43c8a2d10: change it there, then pnpm -C packages/cli sync:board.
/**
 * An agent's run on a task, bound by the plugin's hooks (hooks.ts) and by the board's own `hook.run` MCP tool
 * (apps/board/src/statewire/mcp.ts), which runs this same code inside the board for the Alto CLI's hooks: the step it
 * goes on, a step of its own, or a note on a finished task.
 */
import { clip } from "./text.ts";
import type { CommandResult, Task } from "./protocol.ts";

/** What binding a run reads and writes: a task, and ops on it (`once`: the write's own Idempotency-Key). */
export type RunClient = {
  task(key: string): Promise<{ task: Task }>;
  op(key: string, ops: ({ op: string } & Record<string, unknown>)[], once?: string): Promise<CommandResult<Task>>;
};

/**
 * The open `agent.run` step agent `agent`'s run goes on, never a guess (AUI-710): the one its run is on already (or was
 * last, for a run that starts again); else the first one its brief names (`named`, stepsNamed); else the only one open.
 * None of those (no open step, or several with none named): undefined, and a step is added for it.
 */
export function stepForRun(task: Task, agent: string, named: number[] = []): number | undefined {
  const open = task.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.type === "agent.run" && s.state !== "closed" && s.state !== "outcome");
  const runsOf = (s: Task["steps"][number]) => ((s.data as { runs?: { agent: string; endedAt?: string }[] }).runs ?? []).filter((r) => r.agent === agent);
  const own = open.find(({ s }) => runsOf(s).some((r) => !r.endedAt)) ?? open.findLast(({ s }) => runsOf(s).length);
  if (own) return own.i;
  const said = named.find((n) => open.some(({ i }) => i === n - 1));
  if (said !== undefined) return said - 1;
  return open.length === 1 ? open[0]!.i : undefined;
}

/** The step an agent's run gets when the task has none for it: one id per agent, so a second add of it is refused. */
const runStepId = (agent: string) => `s_run_${agent.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/**
 * Starts the agent's run on the task, exactly once however many hooks bind it at the same time (SubagentStart and
 * PostToolUse of one launch run side by side, and a host may bind the same launch too). On the step stepForRun gives
 * (`steps`: the ones its brief names); with none, a step of its own added with the run in one write, under the agent's
 * step id (runStepId; one closed since: the next under it), so a second writer's add is refused and that writer finds
 * the run there instead of adding another.
 *
 * A finished task (its ending suggested, in Final review, or made, Completed) is never reopened by it (AUI-714): a
 * step added or a run started there would put the task back In progress, and a run that starts after the finish is
 * mostly about the work, not more of it (a review of what landed). It leaves one note on the task instead, saying what
 * ran, and answers "noted": no step, no run. More work on a finished task starts with moving it back.
 */
export async function bindRun(client: RunClient, key: string, { steps, ...run }: { agent: string; summary: string; parent?: string; steps?: number[] }): Promise<"run" | "noted"> {
  // Its first beat with it: the run's activity clock starts at its start.
  const start = (step: string) => [{ op: "run.start", step, ...run }, { op: "run.beat", agent: run.agent, at: new Date().toISOString() }];
  const { task } = await client.task(key);
  if (task.phase === "final_review" || task.phase === "completed") {
    const where = task.phase === "final_review" ? "Final review" : "Completed";
    // One note however many hooks bind the launch at the same time: the write's own key.
    await client.op(key, [{ op: "note", body: `Started after this task was finished: “${clip(run.summary, 200)}” (${run.agent}). The task stays in ${where}; if this is more work on it, move it back: board move ${key} in_progress --why '…'` }], `run-noted:${key}:${run.agent}`);
    return "noted";
  }
  const index = stepForRun(task, run.agent, steps);
  if (index !== undefined) {
    await client.op(key, start(task.steps[index]!.id));
    return "run";
  }
  const had = task.steps.filter((s) => s.id.startsWith(runStepId(run.agent))).length;
  const step = had ? `${runStepId(run.agent)}_${had + 1}` : runStepId(run.agent);
  try {
    await client.op(key, [{ op: "step.add", steps: [{ id: step, type: "agent.run", data: { brief: clip(run.summary, 290) } }], start: true }, ...start(step)]);
  } catch (error) {
    // Another writer got there first: the run is on its step, or goes on the one it added.
    const { task: now } = await client.task(key);
    if (now.steps.some((s) => s.type === "agent.run" && (s.data as { runs?: { agent: string; endedAt?: string }[] }).runs?.some((r) => r.agent === run.agent && !r.endedAt))) return "run";
    const again = stepForRun(now, run.agent, steps);
    if (again === undefined) throw error;
    await client.op(key, start(now.steps[again]!.id));
  }
  return "run";
}
