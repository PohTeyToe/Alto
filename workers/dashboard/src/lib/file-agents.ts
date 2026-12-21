// The shell's own agents for a file: the person's live agent sessions that have a tab's file open, and adding or
// removing one from Alto's UI (the tab's menu, Layout.tsx). The same calls an app's alto.agents makes (agent-start.ts),
// without its sheets: the person picks here, in Alto's own menu. A session started or joined here has the file open
// as editor and its agent hears it (its channel), as alto.agents.start and attach do.
import { useEffect, useState, useSyncExternalStore } from "react";
import { getApp, onAppsChanged, type InstalledApp } from "./apps";
import { getLiveFile, onLiveFilesChanged } from "./live-files";
import { parseLiveWorkerId } from "./live-workers/model";
import { isBuiltinId } from "./tab-ids";
import { attachInSession, closeInSession, listHosts, listSessions, onSessionsChanged, startOnHost, type AgentbaseHostView, type PlacedSession } from "./agent-sessions";
import { isFile, lastPick, seen, type AgentsFile, type AppAgentSession } from "./agent-start";

/** A tab's file that runs as a LiveWorker (on any host): its app and its LiveWorker. Sessions open only the cloud's (inCloud). */
export interface TabFile {
  app: InstalledApp;
  lw: string;
}

/** The file tab `id` runs, as a TabFile; undefined for a built-in tab, a file on this device only or a workspace. */
async function tabFile(id: string): Promise<TabFile | undefined> {
  if (isBuiltinId(id)) return undefined;
  const g = await getLiveFile(id);
  if (g?.kind !== "cloud" || !g.actor || g.actors) return undefined;
  const app = await getApp(g.app);
  return app ? { app, lw: g.actor } : undefined;
}

/** Each tab's file as last read, so a component that reads it next (the tab's menu) has it from its first paint. */
const lastFile = new Map<string, TabFile | null>();

/** The file tab `id` runs (tabFile), read again as apps and files change; null while there is none. */
export function useTabFile(id: string): TabFile | null {
  const [file, setFile] = useState<TabFile | null>(() => lastFile.get(id) ?? null);
  useEffect(() => {
    let gone = false;
    const sync = () =>
      void tabFile(id).then(
        (next = null) => {
          lastFile.set(id, next);
          if (!gone) setFile((was) => (was?.app === next?.app && was?.lw === next?.lw ? was : next));
        },
        () => {},
      );
    sync();
    const offApps = onAppsChanged(sync);
    const offFiles = onLiveFilesChanged(sync);
    return () => {
      gone = true;
      offApps();
      offFiles();
    };
  }, [id]);
  return file;
}

/** Only a file in the Alto cloud opens in a session (workers/cloud/agent-sessions-routes.ts). */
const inCloud = (file: TabFile | null): file is TabFile => !!file && parseLiveWorkerId(file.lw)?.host === "cloud";

/** The person's sessions and hosts, as last read: one read for every tab, again as a host says they changed. */
interface Known {
  sessions: PlacedSession[];
  hosts: AgentbaseHostView[];
}
let known: Known = { sessions: [], hosts: [] };
const listeners = new Set<() => void>();
let stopWatch: (() => void) | undefined;
let reading: Promise<void> | undefined;
let again = false;

/** Reads the sessions and hosts again (one read at a time; a change during it reads once more). */
function refresh(): Promise<void> {
  if (reading) {
    again = true;
    return reading;
  }
  reading = (async () => {
    try {
      const [sessions, hosts] = await Promise.all([listSessions(undefined), listHosts()]);
      known = { sessions, hosts };
      for (const l of listeners) l();
    } catch {
      // Unread now (signed out, offline): the next change or the slow read tells it.
    } finally {
      reading = undefined;
      if (again) {
        again = false;
        void refresh();
      }
    }
  })();
  return reading;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!stopWatch) {
    stopWatch = onSessionsChanged(() => void refresh());
    void refresh();
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size) return;
    stopWatch?.();
    stopWatch = undefined;
  };
}
const none = () => known;
const noop = () => () => {};

/** The person's sessions and hosts, watched while a tab with a file in the Alto cloud shows them. */
function useKnown(file: TabFile | null): Known {
  return useSyncExternalStore(inCloud(file) ? subscribe : noop, none, none);
}

const asFile = (f: TabFile): AgentsFile => ({ lw: f.lw });

/** What a tab's menu and mark show of its file's agents: the sessions with it open, the others, and the online hosts. */
export interface FileAgents {
  attached: AppAgentSession[];
  others: AppAgentSession[];
  hosts: AgentbaseHostView[];
}

export function useFileAgents(file: TabFile | null): FileAgents | null {
  const { sessions, hosts } = useKnown(file);
  if (!inCloud(file)) return null;
  const f = asFile(file);
  const has = (s: PlacedSession) => s.files.some((x) => isFile(x, f));
  return {
    attached: sessions.filter(has).map((s) => seen(s, hosts, f)),
    others: sessions.filter((s) => !has(s)).map((s) => seen(s, hosts, f)),
    hosts: hosts.filter((h) => h.online),
  };
}

/** The file open in session `id` (as editor at most), its agent hearing it too, as alto.agents.attach does. */
export async function addToSession(file: TabFile, id: string): Promise<void> {
  await attachInSession(id, { app: file.app.bundleId, lw: file.lw, role: "editor" });
  await refresh();
}

/**
 * A new session on `host` with the file open, as alto.agents.start makes one, named `name`: in the folder last picked
 * there (the start sheet's), else a new one in the host's folder. Its agent gets no first words; it hears the file.
 */
export async function startWithFile(file: TabFile, host: string, name: string): Promise<string> {
  const last = lastPick();
  const made = await startOnHost({ host, prompt: "", name, ...(last.host === host && last.folder ? { folder: last.folder } : {}), open: { app: file.app.bundleId, lw: file.lw, role: "editor" } });
  await refresh();
  return made.id;
}

/** The file closed in session `id`, as alto.agents.detach does: nothing else changes there. */
export async function removeFromSession(file: TabFile, id: string): Promise<void> {
  const f = asFile(file);
  const open = known.sessions.find((s) => s.id === id)?.files.find((x) => isFile(x, f));
  if (open) await closeInSession(undefined, id, open.alias);
  await refresh();
}
