// alto.agents, as the shell answers it for an app's frame (sandbox.ts cloudRequest, the "agents" entry of alto.apis):
// the person's agent sessions that have the frame's file open, and new ones started from it. The app never sees a
// host's id, a folder, a token or what the agent did: only each session's id, name, where it runs and how it is doing.
//
//   start   Alto's own sheet (PermissionPrompts' AgentStartDialog): the person picks one of their online hosts and a
//           folder there, and sees the session's name and its brief, the agent's first words. Start is POST /agents
//           with the file to open (workers/cloud/agent-sessions-routes.ts): it opens as editor at most, the agent hears
//           that file (its channel), and the session is the file's (startedBy). Cancel answers null.
//   list    the person's live sessions with the file open, each with its agent's state on its host.
//   end     only a session started from this file (startedBy), which Alto then deletes.
//
// Each call needs the "agents" grant first (sandbox.ts asks it once per app). The sheet remembers the last host and
// folder picked, on this device, to offer them first.
import type { InstalledApp } from "./apps";
import { authorLine } from "./publisher";
import { CloudError } from "./cloud";
import { endSession, listHosts, listSessions, PROVIDER_NAMES, SessionError, startOnHost, type AgentbaseHostView, type AgentSessionView, type HostSessionView } from "./agent-sessions";
import { promptQueue } from "./prompt-queue";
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
function seen(s: AgentSessionView, hosts: AgentbaseHostView[], lw: string): AppAgentSession {
  const on = hosts.flatMap((h) => h.sessions.map((hs) => ({ h, hs }))).find((p) => p.hs.id === s.id);
  return {
    id: s.id,
    name: s.name,
    host: on?.h.name ?? "",
    provider: on ? (PROVIDER_NAMES[on.hs.provider] ?? on.hs.provider) : "",
    state: on ? STATE[on.hs.state] : "idle",
    startedHere: s.startedBy?.lw === lw,
  };
}

/** The person's live sessions with the file `lw` open, newest first. */
async function sessionsOf(lw: string): Promise<AppAgentSession[]> {
  const [sessions, hosts] = await Promise.all([listSessions(undefined), listHosts()]);
  return sessions.filter((s) => s.files.some((f) => !f.kind && f.lw === lw)).map((s) => seen(s, hosts, lw));
}

/** Alto's sheet for a new session from the file `lw`: the session the person started there, or null. */
async function askToStart(app: InstalledApp, lw: string, name: string, brief: string | undefined): Promise<AppAgentSession | null> {
  const start = async (pick: { host: string; folder?: string }) => {
    const made = await startOnHost({ host: pick.host, prompt: brief ?? "", name, ...(pick.folder ? { folder: pick.folder } : {}), open: { app: app.bundleId, lw, role: "editor" } });
    keepPick(pick);
    // Its host and state as the person's hosts say them now: just asked to start, it is starting.
    return seen(made, await listHosts().catch(() => []), lw);
  };
  const [session] = await prompts.ask({ appName: shownName(app.name), icon: app.icon, appKey: app.key, publisher: authorLine(app), name, ...(brief ? { brief } : {}), start });
  return session;
}

/** Why a call to Alto's agent sessions failed, as the app's CloudError. */
const asCloudError = (e: unknown) => (e instanceof SessionError ? new CloudError(e.code, e.message) : e);

/** One alto.agents call from the frame of `app` on the file `lw` (a LiveWorker in the Alto cloud), granted "agents". */
export async function agentsCall(app: InstalledApp, lw: string, msg: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    if (msg.type === "alto:agents-list") return { sessions: await sessionsOf(lw) };
    if (msg.type === "alto:agents-end") {
      const id = typeof msg.id === "string" ? msg.id : "";
      if (!(await sessionsOf(lw)).find((s) => s.id === id)?.startedHere) throw new CloudError("forbidden", `${shownName(app.name)} can end only the sessions it started from this file.`);
      await endSession(undefined, id);
      return {};
    }
    const name = typeof msg.name === "string" && msg.name.trim() ? msg.name.trim().slice(0, NAME_MAX) : shownName(app.name);
    if (msg.brief !== undefined && (typeof msg.brief !== "string" || msg.brief.length > BRIEF_MAX)) throw new CloudError("bad-request", `alto.agents.start: brief is text, at most ${BRIEF_MAX} characters.`);
    const brief = typeof msg.brief === "string" && msg.brief.trim() ? msg.brief : undefined;
    return { session: await askToStart(app, lw, name, brief) };
  } catch (e) {
    throw asCloudError(e);
  }
}
