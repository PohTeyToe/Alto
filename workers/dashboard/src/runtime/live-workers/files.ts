import type { BackendApp } from "../backend/app";
import { actorCall } from "./calls";

/** The build the backend of `app`'s file `id` runs, as its host says; undefined when it doesn't. */
export async function runningBuild(app: BackendApp, id: string): Promise<{ version: string; build?: number } | undefined> {
  const res = await actorCall(app, id, "_info", "GET");
  if (!res.ok) return undefined;
  const { running } = (await res.json()) as { running?: { version?: unknown; build?: unknown } };
  return typeof running?.version === "string" ? { version: running.version, ...(typeof running.build === "number" && { build: running.build }) } : undefined;
}

/**
 * A file's name as the file itself gives it: its LiveWorker's title() method, through the host's RPC route.
 * Undefined when the class has none, the host refuses, or it takes over 5 s. The shell
 * shows it and keeps no copy.
 */
export async function fileTitle(app: BackendApp, id: string): Promise<string | undefined> {
  try {
    const res = await actorCall(app, id, "_rpc", "POST", { method: "title", args: [] }, AbortSignal.timeout(5000));
    if (!res.ok) return undefined;
    const out = (await res.json().catch(() => null)) as { result?: unknown } | null;
    const title = typeof out?.result === "string" ? out.result.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    return title || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The person's conversations in Chat by name, as their file `id` lists them, the last added to first: its LiveWorker's
 * titles(). None when the build it runs has no such method, or no answer comes in 5 s: the rest of what can be linked to
 * doesn't wait on Chat.
 */
export async function chatNames(app: BackendApp, id: string): Promise<{ id: string; title: string }[]> {
  try {
    const res = await actorCall(app, id, "_rpc", "POST", { method: "titles", args: [] }, AbortSignal.timeout(5000));
    const { result } = (res.ok ? await res.json() : {}) as { result?: { id: string; title: string }[] };
    return result ?? [];
  } catch {
    return [];
  }
}

/** How long New waits to hear whether a draft is still blank before it makes another. */
const BLANK_MS = 2_500;

/** Whether the cloud is sure nobody ever changed draft `id`, and that only this browser opened it (app-runner.ts #blank); undefined when it didn't say. */
export async function isBlank(app: BackendApp, id: string): Promise<boolean | undefined> {
  try {
    const res = await actorCall(app, id, "_blank", "GET", undefined, AbortSignal.timeout(BLANK_MS));
    const body = (await res.json()) as { blank?: unknown; error?: unknown };
    // Gone, or in Trash: nothing to hand out, and the next draft is asked about.
    return res.ok ? body.blank === true : res.status === 404 && body.error === "no-actor" ? false : undefined;
  } catch {
    return undefined;
  }
}
