import { dropCloudTreeCache } from "../../files/listing/cloud-cache";
import { loadAccount } from "../../account/session";
import { CLOUD } from "../../lib/live-workers/model";
import { listOnHosts, liveWorkerHosts, type LiveWorkerEntry, type LiveWorkerList } from "./hosts";
import { noteHostApps, rememberHome } from "../../lib/live-files";
import { withoutTryFiles } from "../../lib/try-list";
import { type BackendApp, declares } from "../backend/app";
import { cloudSide } from "../backend/cloud";

const LIVE_WORKERS_TTL_MS = 5_000;
/** How long the cloud may take to say which files an app has: twice a host's own (host-client.ts), as a signed-in read is sent twice. */
const CLOUD_LIST_MS = 20_000;
/** Each host's own answer for an app, by host and app (the cloud's by person too): one that didn't answer isn't kept, and the others' are. */
const cachedLiveWorkers = new Map<string, { at: number; entries: LiveWorkerEntry[] }>();
const pendingLiveWorkers = new Map<string, Promise<LiveWorkerEntry[] | undefined>>();

/** After the person's own change to one of the app's files: its list is read again, and a list in flight isn't kept. */
export function dropLiveWorkersCache(did: string) {
  dropCloudTreeCache();
  for (const key of [...cachedLiveWorkers.keys(), ...pendingLiveWorkers.keys()]) {
    if (key.endsWith(`\0${did}`)) {
      cachedLiveWorkers.delete(key);
      pendingLiveWorkers.delete(key);
    }
  }
}

/** One host's LiveWorkers of an app; undefined when it didn't answer, so what is there isn't known. */
export interface HostList {
  host: string;
  entries: Promise<LiveWorkerEntry[] | undefined>;
}

/**
 * The user's LiveWorkers of this app, each host's as it answers: the cloud's first. `hosts`: the ones to ask besides the
 * cloud. The home file each names is remembered on this device (live-files.ts rememberHome). None is one made to try an
 * app on (try-list.ts).
 */
export function liveWorkersByHost(app: BackendApp, hosts = liveWorkerHosts()): HostList[] {
  const said = async (host: string, entries: LiveWorkerEntry[]) => {
    await rememberHome(app.did, host, entries.find((e) => e.home)?.id).catch(() => {});
    if (host !== CLOUD) await noteHostApps(host, { did: app.did, any: entries.length > 0 }).catch(() => {});
    return entries;
  };
  const cloud = async () => {
    if (!declares(app)) return [];
    const acct = await loadAccount();
    // Whether the person is signed in couldn't be read: what is there isn't known either.
    if (acct.status !== "signed-in") return acct.status === "unavailable" && acct.unreachable ? undefined : [];
    return kept(`${acct.user.id}\0${CLOUD}\0${app.did}`, async () => {
      const listed = await listOnHosts(app, cloudSide(app), [], AbortSignal.timeout(CLOUD_LIST_MS)).catch(() => undefined);
      return listed && "entries" in listed && !listed.missing.length ? said(CLOUD, listed.entries) : undefined;
    });
  };
  return [
    { host: CLOUD, entries: cloud().then((entries) => entries && withoutTryFiles(entries)) },
    ...hosts.map((h) => ({ host: h.id, entries: kept(`${h.id}\0${app.did}`, () => h.list(app).then((entries) => said(h.id, entries), () => undefined)) })),
  ];
}

/** A host's answer for an app, from the last few seconds or one on its way, else asked now. */
async function kept(key: string, ask: () => Promise<LiveWorkerEntry[] | undefined>): Promise<LiveWorkerEntry[] | undefined> {
  const hit = cachedLiveWorkers.get(key);
  if (hit && Date.now() - hit.at < LIVE_WORKERS_TTL_MS) return hit.entries.slice();
  let run = pendingLiveWorkers.get(key);
  if (!run) {
    const mine: Promise<LiveWorkerEntry[] | undefined> = ask()
      .then((entries) => {
        // Only an answer nothing changed under: a drop while it ran forgot it.
        if (entries && pendingLiveWorkers.get(key) === mine) cachedLiveWorkers.set(key, { at: Date.now(), entries });
        return entries;
      })
      .finally(() => {
        if (pendingLiveWorkers.get(key) === mine) pendingLiveWorkers.delete(key);
      });
    pendingLiveWorkers.set(key, (run = mine));
  }
  return (await run)?.slice();
}

/** The user's LiveWorkers of this app on every host, once each has answered or been given up on. `hosts`: the ones to ask besides the cloud. */
export async function listLiveWorkers(app: BackendApp, hosts = liveWorkerHosts()): Promise<LiveWorkerList> {
  const all = await Promise.all(liveWorkersByHost(app, hosts).map(async (h) => ({ host: h.host, entries: await h.entries })));
  return { entries: all.flatMap((h) => h.entries ?? []), missing: all.filter((h) => !h.entries).map((h) => h.host) };
}

/** This app's LiveWorkers in the user's cloud Trash ([] signed out, or when the app has none there); undefined when the cloud didn't answer. */
export async function listTrash(app: BackendApp): Promise<TrashEntry[] | undefined> {
  if (!declares(app)) return [];
  const acct = await loadAccount();
  if (acct.status !== "signed-in") return acct.status === "unavailable" && acct.unreachable ? undefined : [];
  try {
    const res = await cloudSide(app).fetch("/trash", { method: "GET", signal: AbortSignal.timeout(CLOUD_LIST_MS) });
    return res.ok ? ((await res.json()) as { actors: TrashEntry[] }).actors : undefined;
  } catch {
    return undefined;
  }
}

export interface TrashEntry {
  id: string;
  name: string;
  /** Its title in Files when it was deleted. */
  title?: string;
  /** When it was deleted (ms). */
  deleted: number;
  /** Who can open it again once it is put back: how many people besides its owner, and anyone with a link that still works. An older cloud doesn't say. */
  people?: number;
  link?: true;
  /** Others may have work in it that only they can see, and it goes with it (workers/cloud/runtime/runner/app-runner.ts #othersWork). */
  othersWork?: true;
}
