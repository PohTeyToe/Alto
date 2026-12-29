//   claude-code       ~/.claude/projects ($CLAUDE_CONFIG_DIR/projects)   <project>/<session>.jsonl, and its folder's
//                                                                         tool-results/*.txt (and subagents/, asked for)
//   antigravity-cli   ~/.gemini/antigravity-cli                          brain/<id>/.system_generated/logs/
//                                                                         transcript_full.jsonl, and steps/<n>/output.txt
//   codex             ~/.codex ($CODEX_HOME), and each harness-launcher  sessions/<yyyy>/<mm>/<dd>/rollout-*-<id>.jsonl
//                     agent's own (agents/<name>/codex/<account>)
//
// A session is found by its id alone (a UUID: Claude Code's session, agy's conversation, Codex's thread), only in these
// folders, so a name can't reach any other file.
import { readdirSync, readFileSync, statSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { kinds, type Kind } from "./agents.ts";

export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A session found on this machine: its agent, the store its paths are relative to, and its log. */
export type Found = { kind: Kind; root: string; log: string };

export interface Stores {
  /** ~/.claude/projects. */
  projects: string;
  /** ~/.gemini/antigravity-cli. */
  antigravity: string;
  /** Codex homes: ~/.codex and harness-launcher agents' own. */
  codexHomes: () => string[];
}

/** This machine's stores, from the environment as the agents read it. */
export function defaultStores(env: NodeJS.ProcessEnv = process.env): Stores {
  const home = homedir();
  const agents = resolve(env.XDG_STATE_HOME || join(home, ".local", "state"), "harness-launcher", "agents");
  return {
    projects: resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"), "projects"),
    antigravity: join(home, ".gemini", "antigravity-cli"),
    codexHomes: () => [resolve(env.CODEX_HOME || join(home, ".codex")), ...dirs(agents).flatMap((name) => dirs(join(agents, name, "codex")).map((account) => join(agents, name, "codex", account)))],
  };
}

const dirs = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
};

function isMainLog(kind: Kind, root: string, path: string, id: string): boolean {
  const role = kind.roleOf(relative(root, path).split("\\").join("/"));
  if (!role?.log || role.role !== "main" || role.session !== id) return false;
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** A Claude Code session's log by its id, in any project. */
export function sessionLog(projects: string, id: string): string | undefined {
  if (!SESSION_ID.test(id)) return undefined;
  for (const project of dirs(projects)) {
    const path = join(projects, project, `${id}.jsonl`);
    if (isMainLog(kinds["claude-code"], projects, path, id)) return path;
  }
  return undefined;
}

/** A Codex thread's rollout by its id in one Codex home: the newest days first, then the archived. */
function rolloutOf(home: string, id: string): string | undefined {
  const named = (dir: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return undefined;
    }
    for (const name of names) {
      if (!name.endsWith(`-${id}.jsonl`)) continue;
      const path = join(dir, name);
      if (isMainLog(kinds.codex, home, path, id)) return path;
    }
  };
  const sessions = join(home, "sessions");
  const desc = (dir: string) => dirs(dir).filter((d) => /^\d+$/.test(d)).sort().reverse();
  for (const y of desc(sessions)) for (const m of desc(join(sessions, y))) for (const d of desc(join(sessions, y, m))) {
    const found = named(join(sessions, y, m, d));
    if (found) return found;
  }
  return named(join(home, "archived_sessions"));
}

/** A session by its id, of whichever agent has it on this machine. */
export function findSession(stores: Stores, id: string): Found | undefined {
  if (!SESSION_ID.test(id)) return undefined;
  const claude = sessionLog(stores.projects, id);
  if (claude) return { kind: kinds["claude-code"], root: stores.projects, log: claude };
  const agy = join(stores.antigravity, "brain", id, ".system_generated", "logs", "transcript_full.jsonl");
  if (isMainLog(kinds["antigravity-cli"], stores.antigravity, agy, id)) {
    return { kind: kinds["antigravity-cli"], root: stores.antigravity, log: agy };
  }
  for (const home of stores.codexHomes()) {
    const rollout = rolloutOf(home, id);
    if (rollout) return { kind: kinds.codex, root: home, log: rollout };
  }
  return undefined;
}

/** The session a log is of, by its file name. */
export const sessionOfLog = (found: Found) => found.kind.roleOf(found.log.slice(found.root.length + 1))?.session ?? basename(found.log, ".jsonl");

/** A session by its id, or its log by its path in one of the agents' stores. */
export function sessionOf(stores: Stores, arg: string): Found {
  const { projects } = stores;
  if (isAbsolute(arg) || arg.endsWith(".jsonl")) {
    const log = resolve(arg);
    const roots: [string, Found["kind"]][] = [[projects, kinds["claude-code"]], [stores.antigravity, kinds["antigravity-cli"]], ...stores.codexHomes().map((h): [string, Found["kind"]] => [h, kinds.codex])];
    for (const [root, kind] of roots) {
      if (!log.startsWith(`${root}/`)) continue;
      const role = kind.roleOf(log.slice(root.length + 1));
      if (!role?.log) continue;
      if (role.role !== "main")
        throw new Error(
          `${log} is a subagent's log, and the viewer shows only a session's own. To see the parent session's: \`trajectory-tail watch ${role.session}\`.`,
        );
      const file = statSync(log, { throwIfNoEntry: false });
      if (file && !file.isFile())
        throw new Error(`${log} isn't a regular file. Pass a session ID or log file.`);
      return { kind, root, log };
    }
    throw new Error(`${log} isn't a session log in Claude Code's, Antigravity's or Codex's folders`);
  }
  const found = findSession(stores, arg);
  if (!found) throw new Error(`no session ${arg} of Claude Code, Antigravity or Codex on this machine`);
  return found;
}

/** Claude Code's folder for the project at `cwd`: its path with a dash for each other character, a long one cut and told apart by a hash. */
function projectName(cwd: string): string {
  const name = cwd.replace(/[^A-Za-z0-9]/g, "-");
  if (name.length <= 200) return name;
  let hash = 0;
  for (let i = 0; i < cwd.length; i++) hash = ((hash << 5) - hash + cwd.charCodeAt(i)) | 0;
  return `${name.slice(0, 200)}-${Math.abs(hash).toString(36)}`;
}

/** The newest session log of the project for `cwd`. */
export function newestLog(projects: string, cwd: string): string | undefined {
  const project = projectName(cwd);
  const dir = join(projects, project);
  const ifPresent = <T>(read: () => T) => {
    try {
      return read();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
  let newest: { path: string; at: number } | undefined;
  for (const name of ifPresent(() => readdirSync(dir)) ?? []) {
    const role = kinds["claude-code"].roleOf(`${project}/${name}`);
    if (!role?.log || role.role !== "main") continue;
    const path = join(dir, name);
    const file = ifPresent(() => statSync(path));
    if (file?.isFile() && (!newest || file.mtimeMs > newest.at)) {
      newest = { path, at: file.mtimeMs };
    }
  }
  return newest?.path;
}

/** The Claude Code log a warm source names now. */
export function sourceLog(projects: string, source: string): Found | undefined {
  let entry: Stats | undefined;
  try {
    entry = statSync(source, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }

  let log: string | undefined;
  // Project logs can outlive their folder. Only a missing source needs the suffix rule.
  if (entry?.isDirectory() || (!entry && !source.endsWith(".json"))) {
    log = newestLog(projects, source);
  } else if (entry?.isFile()) {
    try {
      const id = (JSON.parse(readFileSync(source, "utf8")) as { sessionId?: unknown }).sessionId;
      log = typeof id === "string" ? sessionLog(projects, id) : undefined;
    } catch {
      return undefined;
    }
  }
  return log ? { kind: kinds["claude-code"], root: projects, log } : undefined;
}
