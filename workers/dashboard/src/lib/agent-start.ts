// alto.agents, as the shell answers it for an app's frame (sandbox.ts cloudRequest, the "agents" entry of alto.apis):
// the person's agent sessions that have the frame's file open, and new ones started from it. The app never sees a
// host's id, a folder, a token or what the agent did: only each session's id, name, where it runs and how it is doing.
//
//   start   Alto's own sheet (PermissionPrompts' AgentStartDialog): the person picks one of their online hosts and a
//           folder there, and sees the session's name and its brief, the agent's first words. Start is POST /agents
//           with the file to open (workers/cloud/agent-sessions-routes.ts): it opens as editor at most, the agent hears
//           that file (its channel), and the session is the file's (startedBy). Cancel answers null.
//   attach  the file open in one of the person's live sessions (as editor at most), its agent hearing that file as well
//           as what it heard (its channel, a list). A session that has the file open already joins at once; any other
//           only through Alto's picker (AgentAttachDialog), which lists all the person's live sessions to the person
//           alone: the app learns only the one they pick (with an id, that one is picked first). Cancel answers null.
//   list    the person's live sessions with the file open, each with its agent's state on its host.
//   detach  the file closed in that session, nothing else (a session without it open: nothing to do).
//   end     only a session started from this file (startedBy), which Alto then deletes.
//
// Each call needs the "agents" grant first (sandbox.ts asks it once per app). The sheet remembers the last host and
// folder picked, on this device, to offer them first.
//
// The file is the one the frame runs, or in a frame that runs none (alto dev's), the one the page names (`file`: the
// LiveWorker it opened): then only a file of this app counts, and the cloud opens one only where the person has a
// role on it in this app's store (agent-sessions-routes.ts fileToOpen).
import type { InstalledApp } from "./apps";
import { authorLine } from "./publisher";
import { CloudError } from "./cloud";
import { attachInSession, closeInSession, endSession, listHosts, listSessions, PROVIDER_NAMES, SessionError, startOnHost, type AgentbaseHostView, type AgentSessionView, type HostSessionView } from "./agent-sessions";
import { promptQueue } from "./prompt-queue";
import { newApp, oldDid } from "../../app-moves";
import { shownName } from "./shown-name";
import type { Asker } from "./delete-question";

/** A session as an app sees it (@alto-os/sdk's AgentSession). */
export interface AppAgentSession {
  id: string;
  name: string;
  host: string;
  provider: string;
  state: "starting" | "working" | "idle" | "ended" | "error";
  startedHere: boolean;
}

/** A host session's state, in the app's words: a stopped agent can't answer either, so it reads as an error. */
const STATE: Record<HostSessionView["state"], AppAgentSession["state"]> = { starting: "starting", working: "working", idle: "idle", stopped: "error", ended: "ended", error: "error" };

/** The longest name and brief an app may hand the sheet (the name is cut to 80 where it is kept). */
const NAME_MAX = 80;
const BRIEF_MAX = 4000;

/** The sheet on screen for an app's alto.agents.start (PermissionPrompts shows it). */
export interface AgentStartPrompt extends Asker {
  id: number;
  name: string;
  brief?: string;
  /** Starts the session on the host and folder picked; throws what went wrong, which the sheet shows. */
  start: (pick: { host: string; folder?: string }) => Promise<AppAgentSession>;
  /** The sheet's answer: the session it started, or null when the person cancelled. */
  answer: (session: AppAgentSession | null) => void;
}

const prompts = promptQueue<AgentStartPrompt>();
export const currentAgentStartPrompt = prompts.current;
export const onAgentStartPrompts = prompts.on;
export const answerAgentStartPrompt = prompts.answer;

/** Alto's picker on screen for an app's alto.agents.attach (PermissionPrompts' AgentAttachDialog). */
export interface AgentAttachPrompt extends Asker {
  id: number;
  /** The person's live sessions, as they see them (never shown to the app), newest first. */
  sessions: AppAgentSession[];
  /** The one the app named, picked first. */
  picked?: string;
  /** Opens the file in the session picked; throws what went wrong, which the picker shows. */
  attach: (session: string) => Promise<AppAgentSession>;
  /** The picker's answer: the session joined, or null when the person cancelled. */
  answer: (session: AppAgentSession | null) => void;
}

const attachPrompts = promptQueue<AgentAttachPrompt>();
export const currentAgentAttachPrompt = attachPrompts.current;
export const onAgentAttachPrompts = attachPrompts.on;
export const answerAgentAttachPrompt = attachPrompts.answer;

/** The last host and folder picked in the sheet, on this device. */
const LAST_KEY = "alto-agent-start";
export function lastPick(): { host?: string; folder?: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}") as { host?: unknown; folder?: unknown };
    return { ...(typeof kept.host === "string" ? { host: kept.host } : {}), ...(typeof kept.folder === "string" ? { folder: kept.folder } : {}) };
  } catch {
    return {};
  }
}
const keepPick = (pick: { host: string; folder?: string }) => {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(pick));
  } catch {
    // Storage off: the sheet offers the first host next time.
  }
};

/** A session as the app sees it: where it runs and its agent's state from the person's hosts. */
function seen(s: AgentSessionView, hosts: AgentbaseHostView[], file: AgentsFile): AppAgentSession {
  const on = hosts.flatMap((h) => h.sessions.map((hs) => ({ h, hs }))).find((p) => p.hs.id === s.id);
  return {
    id: s.id,
    name: s.name,
    host: on?.h.name ?? "",
    provider: on ? (PROVIDER_NAMES[on.hs.provider] ?? on.hs.provider) : "",
    state: on ? STATE[on.hs.state] : "idle",
    startedHere: s.startedBy?.lw === file.lw && (!file.app || sameApp(s.startedBy.app, file.app)),
  };
}

/**
 * The file an alto.agents call is for: its LiveWorker, and `app` when the page named it (a frame that runs no file),
 * the app's DID a session's file must have to count as it.
 */
export interface AgentsFile {
  lw: string;
  app?: string;
}

/**
 * Whether the app a session keeps a file under is the app `did`: the session names it by the DID its data is kept
 * under (workers/cloud/did-alias.ts storageDid), which for a first-party app that moved to alto-os.com is its old one
 * (app-moves.ts).
 */
const sameApp = (kept: string, did: string) => {
  const moved = newApp(did);
  return kept === did || (moved !== undefined && kept === oldDid(moved));
};

/** Whether a session's file is `file`. */
const isFile = (f: AgentSessionView["files"][number], file: AgentsFile) => !f.kind && f.lw === file.lw && (!file.app || sameApp(f.app, file.app));

/** The person's live sessions with `file` open, newest first, and each one's view. */
async function sessionsWith(file: AgentsFile): Promise<{ view: AgentSessionView; seen: AppAgentSession }[]> {
  const [sessions, hosts] = await Promise.all([listSessions(undefined), listHosts()]);
  return sessions.filter((s) => s.files.some((f) => isFile(f, file))).map((s) => ({ view: s, seen: seen(s, hosts, file) }));
}
const sessionsOf = async (file: AgentsFile) => (await sessionsWith(file)).map((s) => s.seen);

/**
 * The file in session `id`, its agent hearing it: at once where it is open already, else only once the person picks a
 * session in Alto's picker (`id` picked first). The session joined, or null when they cancel.
 */
async function attach(app: InstalledApp, file: AgentsFile, id: string | undefined): Promise<AppAgentSession | null> {
  const join = async (sid: string) => seen(await attachInSession(sid, { app: app.bundleId, lw: file.lw, role: "editor" }), await listHosts().catch(() => []), file);
  if (id !== undefined && (await sessionsWith(file)).some((s) => s.seen.id === id)) return join(id);
  const [sessions, hosts] = await Promise.all([listSessions(undefined), listHosts()]);
  const all = sessions.map((s) => seen(s, hosts, file));
  // An id that isn't one of theirs answers as one they ended: the app learns nothing of other people's sessions.
  if (id !== undefined && !all.some((s) => s.id === id)) throw new CloudError("no-session", "No such session, or it ended.");
  const [session] = await attachPrompts.ask({ appName: shownName(app.name), icon: app.icon, appKey: app.key, publisher: authorLine(app), sessions: all, ...(id !== undefined ? { picked: id } : {}), attach: join });
  return session;
}

/** Alto's sheet for a new session from `file`: the session the person started there, or null. */
async function askToStart(app: InstalledApp, file: AgentsFile, name: string, brief: string | undefined): Promise<AppAgentSession | null> {
  const start = async (pick: { host: string; folder?: string }) => {
    const made = await startOnHost({ host: pick.host, prompt: brief ?? "", name, ...(pick.folder ? { folder: pick.folder } : {}), open: { app: app.bundleId, lw: file.lw, role: "editor" } });
    keepPick(pick);
    // Its host and state as the person's hosts say them now: just asked to start, it is starting.
    return seen(made, await listHosts().catch(() => []), file);
  };
  const [session] = await prompts.ask({ appName: shownName(app.name), icon: app.icon, appKey: app.key, publisher: authorLine(app), name, ...(brief ? { brief } : {}), start });
  return session;
}

/** Why a call to Alto's agent sessions failed, as the app's CloudError. */
const asCloudError = (e: unknown) => (e instanceof SessionError ? new CloudError(e.code, e.message) : e);

/** One alto.agents call from the frame of `app` on `file` (a LiveWorker in the Alto cloud), granted "agents". */
export async function agentsCall(app: InstalledApp, file: AgentsFile, msg: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    if (msg.type === "alto:agents-list") return { sessions: await sessionsOf(file) };
    // The session a call names (`session`; the message's `id` names the request).
    if (msg.type === "alto:agents-end") {
      const id = typeof msg.session === "string" ? msg.session : "";
      if (!(await sessionsOf(file)).find((s) => s.id === id)?.startedHere) throw new CloudError("forbidden", `${shownName(app.name)} can end only the sessions it started from this file.`);
      await endSession(undefined, id);
      return {};
    }
    if (msg.type === "alto:agents-attach") {
      if (msg.session !== undefined && typeof msg.session !== "string") throw new CloudError("bad-request", "alto.agents.attach: id is a session's id, as alto.agents gave it.");
      return { session: await attach(app, file, msg.session) };
    }
    if (msg.type === "alto:agents-detach") {
      const id = typeof msg.session === "string" ? msg.session : "";
      const open = (await sessionsWith(file)).find((s) => s.seen.id === id)?.view.files.find((f) => isFile(f, file));
      if (open) await closeInSession(undefined, id, open.alias);
      return {};
    }
    const name = typeof msg.name === "string" && msg.name.trim() ? msg.name.trim().slice(0, NAME_MAX) : shownName(app.name);
    if (msg.brief !== undefined && (typeof msg.brief !== "string" || msg.brief.length > BRIEF_MAX)) throw new CloudError("bad-request", `alto.agents.start: brief is text, at most ${BRIEF_MAX} characters.`);
    const brief = typeof msg.brief === "string" && msg.brief.trim() ? msg.brief : undefined;
    return { session: await askToStart(app, file, name, brief) };
  } catch (e) {
    throw asCloudError(e);
  }
}
