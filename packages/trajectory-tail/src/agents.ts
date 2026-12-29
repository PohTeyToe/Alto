// The coding agents whose sessions trajectory-tail reads. Each one's log is
// append-only JSONL that @assistant-ui/trajectory's converters fold a line at a time (LogFold), so they all go the same way: the tailer
// (tailer.ts) sends the log's new bytes and the files beside it, and the trace (trace.ts) folds them.
import { dirname, join } from "node:path";
import { antigravity, antigravityFold, antigravitySessionDocument, claudeCode, claudeCodeFold, claudeCodeSessionDocument, codex, codexFold, codexSessionDocument, type FileRole, type LogFold } from "@assistant-ui/trajectory/convert";
import type { TrajectoryDocument, TrajectoryWithSteps } from "@assistant-ui/trajectory";

/** A folder of a session's files the tailer sends beside its log, and which of its files (by name). */
export type Part = { dir: string; keep: (name: string) => boolean };

export interface Kind {
  agent: "claude-code" | "antigravity-cli" | "codex";
  /** A file by its path in the agent's store: the session it is of, and whether it is a log. */
  roleOf(path: string): FileRole | undefined;
  /** A log's fold. `sub`: a Claude Code sub-agent's log. */
  fold(o: { path: string; session: string; persisted: (name: string) => string | undefined; sub?: { id: string; meta?: Record<string, unknown>; parent: string } }): LogFold;
  /** The session's document over its logs' trajectories (its own log's first, its fold `main`). */
  document(trajectories: TrajectoryWithSteps[], session: string, main: LogFold | undefined): TrajectoryDocument;
  /** The folders of the files beside `log` (absolute) the tailer sends. */
  parts(log: string, subagents: boolean): Part[];
}

export const kinds: Record<Kind["agent"], Kind> = {
  "claude-code": {
    agent: "claude-code",
    roleOf: claudeCode.roleOf,
    fold: (o) => claudeCodeFold(o),
    document: (trajectories, session, main) => claudeCodeSessionDocument(trajectories, session, main?.title, main?.cost),
    parts: (log, subagents) => {
      const dir = log.replace(/\.jsonl$/, "");
      return [{ dir: join(dir, "tool-results"), keep: (n) => n.endsWith(".txt") }, ...(subagents ? [{ dir: join(dir, "subagents"), keep: (n: string) => /^agent-.+\.(jsonl|meta\.json)$/.test(n) }] : [])];
    },
  },
  "antigravity-cli": {
    agent: "antigravity-cli",
    roleOf: antigravity.roleOf,
    fold: ({ path, session, persisted }) => antigravityFold({ path, session, persisted }),
    document: (trajectories, session) => antigravitySessionDocument(trajectories, session),
    // .system_generated/logs/transcript_full.jsonl → .system_generated/steps/<n>/output.txt
    parts: (log) => [{ dir: join(dirname(dirname(log)), "steps"), keep: (n) => n === "output.txt" }],
  },
  codex: {
    agent: "codex",
    roleOf: codex.roleOf,
    fold: ({ path, session }) => codexFold({ path, session }),
    document: (trajectories, session) => codexSessionDocument(trajectories, session),
    parts: () => [],
  },
};
