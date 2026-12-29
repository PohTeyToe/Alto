import { LIMITS, type Entry } from "../shared/runs.ts";

/** How much of a tool's result the output keeps: enough to see what happened, not every file it read. */
const RESULT_MAX = 2_000;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const cut = (text: string, max: number) => ([...text].length <= max ? text : `${[...text].slice(0, max - 1).join("")}…`);

/** One stream-json line of Claude Code as the output's entries. */
function entriesOf(line: string): Omit<Entry, "at">[] {
  let event: any;
  try {
    event = JSON.parse(line);
  } catch {
    return line.trim() ? [{ kind: "note", text: line }] : [];
  }
  if (event.type === "system" && event.subtype === "init") return [{ kind: "note", text: `Claude Code ${event.claude_code_version ?? ""}, ${event.model ?? "its default model"}`.replace("  ", " ") }];
  if (event.type === "assistant") {
    return (event.message?.content ?? []).flatMap((part: any): Omit<Entry, "at">[] => {
      if (part.type === "text" && part.text?.trim()) return [{ kind: "text", text: part.text }];
      if (part.type === "tool_use") {
        const title = part.input?.description;
        return [{ kind: "tool", text: toolText(part.name, part.input ?? {}), ...(typeof part.id === "string" && { call: part.id }), ...(typeof title === "string" && title.trim() && { title: cut(title, LIMITS.title) }) }];
      }
      return [];
    });
  }
  if (event.type === "user") {
    return (event.message?.content ?? []).flatMap((part: any): Omit<Entry, "at">[] => {
      if (part.type !== "tool_result") return [];
      const text = typeof part.content === "string" ? part.content : (part.content ?? []).map((c: any) => c.text ?? "").join("\n");
      return [{ kind: "result", text: cut(text, RESULT_MAX), ...(typeof part.tool_use_id === "string" && { call: part.tool_use_id }), ...(part.is_error && { error: true as const }) }];
    });
  }
  if (event.type === "result") {
    const parts = [event.is_error ? `Ended with an error: ${event.subtype}` : "Finished", event.num_turns && plural(event.num_turns, "turn"), event.duration_ms && `${Math.round(event.duration_ms / 1000)}s`];
    return [{ kind: "note", text: parts.filter(Boolean).join(", ") }];
  }
  return [];
}

function toolText(name: string, input: Record<string, unknown>): string {
  const shown = [
    input.command, input.file_path, input.path, input.pattern, input.url, input.description,
    // Antigravity's tools' parameters.
    input.CommandLine, input.AbsolutePath, input.Path, input.TargetFile, input.Url, input.Query, input.Pattern, input.SearchPath,
  ].find((v) => typeof v === "string");
  return `${name} ${typeof shown === "string" ? shown : JSON.stringify(input)}`;
}

/** What one line of an agent's stream-json says: the output's entries, the model it runs on, and why it failed. */
type Parsed = { entries: Omit<Entry, "at">[]; model?: string; failed?: string };

/** Claude Code's stream-json, a line at a time. */
const claudeParser = () => (line: string): Parsed => {
  const parsed: Parsed = { entries: entriesOf(line) };
  try {
    const event = JSON.parse(line);
    if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") parsed.model = event.model;
    if (event.type === "result" && event.is_error) parsed.failed = `The agent ended with an error (${event.subtype}).`;
  } catch {
    // Not JSON: a note already.
  }
  return parsed;
};

/**
 * The agent's stream-json, a line at a time, each redacted before it is parsed: parsing cuts a result or a title, and a
 * secret cut short there can't be found after.
 */
export const agentLines = (antigravity: boolean, redact: (text: string) => string) => {
  const parse = antigravity ? antigravityParser() : claudeParser();
  return (line: string): Parsed => parse(redact(line));
};

/** A step of Antigravity's that has ended (agy's step states). */
const ENDED = new Set(["DONE", "ERROR", "FAILED", "CANCELED", "CANCELLED"]);

/**
 * Antigravity's stream-json (agy -p --output-format stream-json), a line at a time: init (its model), step_update for
 * each step (agent_response: what it says, a text_delta at a time; tool: a call, then its output once it ends), and
 * result. What it says is one text entry once its step ends; a tool call is a tool entry, then a result with the same
 * call (`step-<index>`).
 */
function antigravityParser(): (line: string) => Parsed {
  const said = new Map<number, string>();
  const called = new Set<number>();
  return (line) => {
    let event: any;
    try {
      event = JSON.parse(line);
    } catch {
      return { entries: line.trim() ? [{ kind: "note", text: line }] : [] };
    }
    if (event.event === "init") {
      const model = event.init?.model;
      return { entries: [{ kind: "note", text: `Antigravity, ${typeof model === "string" ? model : "its default model"}` }], ...(typeof model === "string" && { model }) };
    }
    if (event.event === "step_update") {
      const step = event.step_update ?? {};
      const index = Number(step.step_index);
      const ended = ENDED.has(step.state);
      if (step.step_type === "agent_response") {
        if (typeof step.text_delta === "string") said.set(index, (said.get(index) ?? "") + step.text_delta);
        if (!ended) return { entries: [] };
        const text = (said.get(index) ?? "").trim();
        said.delete(index);
        return { entries: text ? [{ kind: "text", text }] : [] };
      }
      if (step.step_type === "tool") {
        const info = step.tool_info ?? {};
        const call = `step-${index}`;
        const entries: Omit<Entry, "at">[] = [];
        if (!called.has(index)) {
          called.add(index);
          entries.push({ kind: "tool", text: toolText(String(step.tool_name ?? info.name ?? "tool"), info.parameters ?? {}), call });
        }
        if (ended) {
          const output = typeof info.output === "string" ? info.output : typeof step.error === "string" ? step.error : "";
          const exit = /^Command exited with code (\d+)/.exec(output);
          const error = step.state !== "DONE" || (exit !== null && exit[1] !== "0");
          entries.push({ kind: "result", text: cut(output, RESULT_MAX), call, ...(error && { error: true as const }) });
        }
        return { entries };
      }
      return { entries: [] };
    }
    if (event.event === "result") {
      const result = event.result ?? {};
      const ok = result.status === "SUCCESS";
      const parts = [ok ? "Finished" : `Ended with an error: ${result.error || result.status}`, result.num_turns && plural(result.num_turns, "turn"), result.duration_seconds && `${Math.round(result.duration_seconds)}s`];
      return { entries: [{ kind: "note", text: parts.filter(Boolean).join(", ") }], ...(!ok && { failed: `The agent ended with an error (${result.error || result.status}).` }) };
    }
    return { entries: [] };
  };
}
