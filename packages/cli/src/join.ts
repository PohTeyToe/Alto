// A copy of assistant-ui/board packages/cli/src/join.ts at 10e026ec9bf1b507967eca8213aac2946c161ab6: change it there, then pnpm -C packages/cli sync:board.
/**
 * A session with the board plugin is dormant until it joins (AUI-489; Simon: "install the plugin but have sessions be
 * dormant unless some sort of activation command runs"). With the plugin on for every session (scripts/install.sh turns
 * it on user-wide), a session does nothing board-related until then: its hooks register nothing, add no start, bind no
 * run and beat for no agent (hooks.ts pluginHook), and its monitor brings no events (the installed plugin's starts only
 * with the `board:connect` skill; an older copy's waits quietly, cli.ts `board stream`).
 *
 * A session joins:
 * - by choice: it runs `board connect`, its owner types /board:connect (the plugin's skill, which runs `board connect
 *   --monitor` and starts the plugin's monitor), or it registers by a command of its own (`board agent register`,
 *   `board codex`, `board antigravity listen`: hooks.ts register). It stays joined across its resumes until
 *   `board leave`;
 * - or by itself (autoJoin): started by `board agent` (BOARD_LAUNCH), told so by its environment (BOARD_JOIN=on, as
 *   nom), or started in a folder a standing agent registered (`named.json`). Each hook asks again, and once no reason
 *   holds the session is dormant (AUI-767): a join is never kept past the reason it had. A session that registered
 *   leaves its boards as it lapses (AUI-769, presence.ts lapse), so none keeps waiting for it to hear.
 * `joined/<session>.json` in the CLI's own config directory, keyed by the harness's session id, marks a session that
 * joined, and `by` says why: "choice", or autoJoin's reason.
 *
 * Joined before marks said why (AUI-767): a mark without `by`, or a registration from before marks (its state, AUI-489).
 * BOARD_AGENT alone joined a session by itself then, so in a session that has it such a join is taken for that one and
 * is gone; anywhere else it was a choice, and stays.
 *
 * BOARD_AGENT says only whose identity the session's commands act as, never that it joins (AUI-767): a session agent
 * harness-launcher runs answers in its one session under its own name, and must not join every attached board.
 *
 * `plugins/<session>.json`: that the board plugin's hooks run in the session (its SessionStart says so, joined or not),
 * the harness, and when the plugin's monitor starts (its monitors.json `when`), as the session loaded it at its start.
 * Claude Code reads a plugin's monitors and skills once, as the session starts, so a later hook reads this, never the
 * plugin's files again: they may be a newer copy by then (AUI-498). `board connect` reads it to say how the session
 * hears the board: the plugin's monitor, started by the skill, instead of a Monitor of its own.
 *
 * The Alto CLI (edition.ts; assistant-ui/alto packages/cli) has no dormant sessions: with the alto plugin, every session
 * follows the boards attached from its start (autoJoin says "alto"), but one the Board CLI runs (cliOf). The
 * marks above still count there: a session that said goodbye is quiet until it registers again.
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { configDir, readJson, sessionState, writeJson } from "./config.ts";
import { skillOf } from "./connect.ts";
import { alto, cmd, edition } from "./edition.ts";
import { ancestors } from "./proc.ts";

/** Named agents by working directory: a new session started there attaches as that agent. */
type NamedFile = Record<string, { id: string; name: string; bosun?: true }>;
const namedFile = () => join(configDir(), "named.json");
export const namedFor = (cwd: string) => readJson<NamedFile>(namedFile(), {})[cwd];
/** BOARD_AGENT in the session's environment: that named agent, wherever the session starts (as registered, if it was). */
export function namedByEnv(env: NodeJS.ProcessEnv = process.env): { id: string; name: string; bosun?: true } | undefined {
  const id = env.BOARD_AGENT;
  if (!id) return undefined;
  return Object.values(readJson<NamedFile>(namedFile(), {})).find((named) => named.id === id) ?? { id, name: id };
}
export function saveNamed(cwd: string, named: { id: string; name: string; bosun?: true } | undefined) {
  const all = readJson<NamedFile>(namedFile(), {});
  if (named) all[cwd] = named;
  else delete all[cwd];
  writeJson(namedFile(), all);
}
/** `board rename`: every entry of the named agent `id` is called `name` now; with none, one of its own. */
export function renameNamed(id: string, name: string) {
  const all = readJson<NamedFile>(namedFile(), {});
  const mine = Object.keys(all).filter((k) => all[k]!.id === id);
  for (const k of mine) all[k] = { ...all[k]!, name };
  if (!mine.length) all[`agent:${id}`] = { id, name };
  writeJson(namedFile(), all);
}

const safe = (session: string) => session.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
const joinedFile = (session: string) => join(configDir(), "joined", `${safe(session)}.json`);
const pluginFile = (session: string) => join(configDir(), "plugins", `${safe(session)}.json`);

/** Whether the session this command runs in is the one process `runner` started (below). Asked once a process: its place doesn't change. */
let started: boolean | undefined;
const startedBy = (runner: string | undefined): boolean =>
  (started ??= (() => {
    const up = ancestors();
    const own = up.findIndex((p) => HARNESS.test(p.name));
    const at = up.findIndex((p) => String(p.pid) === runner);
    if (own < 0 || at <= own || at - own > 2) return false;
    return up.slice(0, own).every((p) => /^-?(sh|bash|dash|zsh)$/.test(p.name)) && up.slice(own + 1, at).every((p) => !HARNESS.test(p.name));
  })());
const HARNESS = /^(claude|codex|agy)$/;

/**
 * Which CLI runs this session on the boards: the one rule both CLIs ask, so exactly one runs a named agent's session, and
 * nothing started inside it is ever taken for the agent. Each leaves alone a session that is the other's, or neither's.
 *
 * - A named agent's (BOARD_AGENT, BOARD_JOIN=on, or a folder a standing agent registered in) is the Board CLI's; the Alto
 *   CLI's when ALTO_AGENT names the same agent as BOARD_AGENT.
 * - Neither's: a session inside the agent's own. Everything started there inherits its environment and maybe its folder:
 *   its shell and its sub-agents (the same process, so the agent's session), a builder's shell, and a coding agent run in
 *   any of them, which is a session of its own: it would register as the agent, and say the agent's goodbye. So a runner
 *   that starts a named agent says so in BOARD_AGENT_RUNNER (`<agent>:<its pid>`), and only the session it started is the
 *   agent's: the first coding agent above this command is the runner's child, with at most one program of the runner's
 *   between them. A child can inherit the words, not that place; one that outlived its session has lost the runner above
 *   it. A runner's word about another agent (inherited by an agent launched under its own name) counts for nothing.
 *   ALTO_AGENT needs a runner's word; without one, the Board CLI goes by the environment and the folder.
 * - The Board CLI's `board agent` started it (BOARD_LAUNCH without ALTO_LAUNCH, which `alto agent` sets beside it).
 * - Any other: the Alto CLI's from its start (undefined here), the Board CLI's once it joins by choice.
 */
export function cliOf(env: NodeJS.ProcessEnv, cwd: string): "alto" | "board" | "neither" | undefined {
  const agent = env.BOARD_AGENT;
  const forAlto = !!agent && env.ALTO_AGENT === agent;
  const [, named, runner] = /^(.*):(\d+)$/.exec(env.BOARD_AGENT_RUNNER ?? "") ?? [];
  if (agent && (forAlto || named === agent) && !(named === agent && startedBy(runner))) return "neither";
  if (forAlto) return "alto";
  return agent || env.BOARD_JOIN === "on" || (env.BOARD_LAUNCH && env.ALTO_LAUNCH !== "1") || namedFor(cwd) ? "board" : undefined;
}
/** What a runner says to start a named agent's session on the Alto CLI (cliOf): `whose` names them, so a runner can check that this CLI takes what it sends. */
export const HANDSHAKE = ["ALTO_AGENT", "BOARD_AGENT_RUNNER"] as const;

/**
 * Why this session can't be the agent its environment names, or undefined when it can. Asked wherever a session becomes
 * the agent or speaks for its presence: a registration (hooks.ts register, `connect`, `agent register`), its beats and
 * goodbyes, its name, and its place on the lanes (`stream`, `events`, the channel, the MCP server). Writing for the agent
 * (a reply, a note, a step) isn't being it: its shell, its sub-agents and its builders do that.
 */
export function notTheAgent(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string | undefined {
  const cli = cliOf(env, cwd);
  if (cli === "neither") return `This session isn't ${env.BOARD_AGENT}'s own: it was started inside it, or without its runner, so it can't join the boards, hear them or say goodbye as ${env.BOARD_AGENT}. It can still write for it (${cmd("reply")}, ${cmd("note")}, ${cmd("step")}).`;
  if (cli === "alto" && !alto()) return `The Alto CLI runs ${env.BOARD_AGENT}'s session: use alto board there.`;
  return undefined;
}

/** Whether this CLI leaves the session alone: the other's, or neither's. */
const notMine = (env: NodeJS.ProcessEnv, cwd: string): boolean => {
  const cli = cliOf(env, cwd);
  return cli !== undefined && cli !== edition.cli;
};

/**
 * Why a session joins by itself, with no `board connect`: `board agent` started it, its environment says to (BOARD_JOIN=on,
 * as nom's always-on session; BOARD_AGENT alone names whose it is and doesn't), or its folder's standing agent. The Alto
 * CLI's: every session ("alto"), but a Board CLI session's.
 */
export function autoJoin(env: NodeJS.ProcessEnv, cwd: string): "alto" | "launch" | "env" | "folder" | undefined {
  if (notMine(env, cwd)) return undefined;
  if (alto()) return "alto";
  if (env.BOARD_LAUNCH) return "launch";
  if (env.BOARD_JOIN === "on") return "env";
  if (namedFor(cwd)) return "folder";
  return undefined;
}

/** Why a session joined: by choice (`board connect`, the skill, a register command of its own), or autoJoin's reason. */
type JoinedBy = "choice" | NonNullable<ReturnType<typeof autoJoin>>;
type Mark = { at: number; by?: JoinedBy };

/** This session joined, and why. A choice stays until `board leave`: joining by itself later never replaces it. */
export function markJoined(session: string, by: JoinedBy): void {
  if (by !== "choice" && readJson<Mark | undefined>(joinedFile(session), undefined)?.by === "choice") return;
  writeJson(joinedFile(session), { at: Date.now(), by } satisfies Mark);
}
export const dropJoined = (session: string) => rmSync(joinedFile(session), { force: true });

/**
 * Whether the session is on the board (undefined: dormant), and why: it joined by choice, it joins by itself (autoJoin,
 * asked at each hook), or it joined before marks said why and BOARD_AGENT couldn't have been the reason. `here`: where
 * the session is now; its folder is the one it started in (startedIn).
 *
 * What it reads, each time it is asked: the environment (BOARD_LAUNCH, BOARD_JOIN, BOARD_AGENT, BOARD_AGENT_RUNNER, ALTO_LAUNCH, ALTO_AGENT: the
 * harness's, fixed for the session), `joined/<session>.json` (`board connect`, a registration, `board leave`),
 * `plugins/<session>.json` (the folder it started in, noted at each start), `named.json` (a standing agent's folder,
 * added or removed at any time) and, for a session from before marks, `sessions/<session>.json`.
 */
export function joinedOf(session: string, env: NodeJS.ProcessEnv, here: string): "joined" | "alto" | "launch" | "env" | "folder" | "registered" | undefined {
  const cwd = startedIn(session, here);
  if (notMine(env, cwd)) return undefined;
  const mark = readJson<Mark | undefined>(joinedFile(session), undefined);
  if (mark?.by === "choice") return "joined";
  const auto = autoJoin(env, cwd);
  if (auto) return auto;
  // It joined by itself and that reason is gone, or it joined before marks said why, where BOARD_AGENT joined it.
  if (mark?.by || env.BOARD_AGENT) return undefined;
  if (mark) return "joined";
  const state = sessionState(session);
  return state && !state.leftAt ? "registered" : undefined;
}

/**
 * The board plugin in a session, as its SessionStart hook found it. `monitor`: when its monitor starts ("always",
 * "on-skill-invoke:<skill>"). `cwd`: the folder the session started in.
 */
export type PluginHere = { at: number; harness: string; monitor?: string; cwd?: string };
export const savePlugin = (session: string, here: Omit<PluginHere, "at">) => writeJson(pluginFile(session), { at: Date.now(), ...here });
export const pluginOf = (session: string): PluginHere | undefined => readJson<PluginHere | undefined>(pluginFile(session), undefined);
export const dropPlugin = (session: string) => rmSync(pluginFile(session), { force: true });

/**
 * The folder a session is asked about for a standing agent's (autoJoin's "folder"): the one it started in, as its
 * SessionStart noted it, else where it is now (a session the plugin's hooks never started: `board codex`, `board
 * antigravity listen`). A cd moves no join (AUI-767): a standing agent's session in a subfolder is still that agent, and
 * one that moves into a standing agent's folder doesn't become it.
 */
export const startedIn = (session: string, here: string): string => pluginOf(session)?.cwd ?? here;

/** The monitor that brings a session the board's events, by its names in the plugin's monitors.json: `board-events` (the alto plugin's: `alto-events`, or `appos-events` in a copy installed before the Alto rename). */
export const monitorNames = (): readonly string[] => (alto() ? ["alto-events", "appos-events"] : ["board-events"]);

/**
 * When the plugin at `root` starts its monitor: "always" (at the session's start, as an older copy of the plugin, or
 * `board agent`'s), or "on-skill-invoke:<skill>" (the installed plugin's: the first time that skill runs, when the
 * plugin has that skill). Undefined: no such monitor there (the Codex plugin, a plugin that can't be read, a monitor
 * that waits for a skill the plugin doesn't have and so never starts).
 */
export function pluginMonitor(root: string): string | undefined {
  try {
    const all = JSON.parse(readFileSync(join(root, "monitors", "monitors.json"), "utf8")) as { name?: string; when?: string }[];
    const monitor = all.find((m) => m.name !== undefined && monitorNames().includes(m.name));
    if (!monitor) return undefined;
    const skill = skillOf(monitor.when);
    if (skill && !existsSync(join(root, "skills", skill.slice(skill.indexOf(":") + 1), "SKILL.md"))) return undefined;
    return monitor.when ?? "always";
  } catch {
    return undefined;
  }
}


/** How long a mark outlives a session that never ended (a crash): it goes at a later session's end. */
export const MARKS_KEPT_MS = 30 * 24 * 3600_000;

/**
 * Marks of sessions long gone (a crash skips SessionEnd): removed, so a machine's thousands of sessions leave none behind.
 * The same for a lane's position and a session's state unwritten that long (config.ts).
 */
export function pruneMarks(now = Date.now()): void {
  for (const dir of ["joined", "plugins", "positions", "sessions"]) {
    const at = join(configDir(), dir);
    let files: string[];
    try {
      files = readdirSync(at);
    } catch {
      continue;
    }
    for (const file of files) {
      try {
        if (now - statSync(join(at, file)).mtimeMs > MARKS_KEPT_MS) rmSync(join(at, file), { force: true });
      } catch {}
    }
  }
}
