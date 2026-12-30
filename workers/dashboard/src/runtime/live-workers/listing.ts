import { loadAccount } from "../../account/session";
import { CLOUD } from "../../../../../packages/protocol/src/live-workers";
import { homeIn, listOnHosts, liveWorkerHosts, type LiveWorkerEntry, type LiveWorkerList } from "./hosts";
import { noteHostApps, rememberHome } from "../../files/livefile/hosts";
import { withoutTryFiles } from "../../files/trying/try-list";
import { type BackendApp, declares } from "../backend/app";
import { cloudSide, tellAgreed } from "../backend/cloud";
import { cachedHostList, listingCurrent } from "./cache";

/** How long the cloud may take to say which files an app has: twice a host's own, as a signed-in read is sent twice. */
const CLOUD_LIST_MS = 20_000;

/** One host's LiveWorkers of an app; undefined when it didn't answer, so what is there isn't known. */
export interface HostList {
  host: string;
  entries: Promise<LiveWorkerEntry[] | undefined>;
}

export function otherHostLists(app: BackendApp, hosts = liveWorkerHosts()): HostList[] {
  return hosts.map((host) => ({
    host: host.id,
    entries: cachedHostList(host, app.did, () => host.list(app).catch(() => undefined), async (entries, current) => {
      await rememberHome(app.did, host.id, homeIn(entries), current).catch(() => {});
      await noteHostApps(host.id, new Map([[app.did, entries.length > 0]]), false, current).catch(() => {});
    }),
  }));
}

/** A request for the app alone also registers it for the person's next directory listing. */
export async function cloudWorkers(app: BackendApp, user: string, actors?: LiveWorkerEntry[]): Promise<LiveWorkerEntry[] | undefined> {
  if (!declares(app)) return [];
  const remember = (entries: LiveWorkerEntry[], current: () => boolean) => rememberHome(app.did, CLOUD, homeIn(entries), current).catch(() => {});
  if (actors) {
    const current = listingCurrent(user, app.did);
    if (!current()) return;
    await Promise.all([remember(actors, current), app.added && tellAgreed(app)]);
    return current() ? withoutTryFiles(actors) : undefined;
  }
  const entries = await cachedHostList(user, app.did, async () => {
    const listed = await listOnHosts(app, cloudSide(app), [], AbortSignal.timeout(CLOUD_LIST_MS)).catch(() => undefined);
    return listed && "entries" in listed && !listed.missing.length ? listed.entries : undefined;
  }, remember);
  return entries && withoutTryFiles(entries);
}

/** The user's LiveWorkers of this app, each host's as it answers, the cloud's first. */
export function liveWorkersByHost(app: BackendApp, hosts = liveWorkerHosts()): HostList[] {
  const entries = !declares(app) ? Promise.resolve([]) : loadAccount().then((acct) => {
    if (acct.status !== "signed-in") return acct.status === "unavailable" && acct.unreachable ? undefined : [];
    return cloudWorkers(app, acct.user.id);
  });
  return [{ host: CLOUD, entries }, ...otherHostLists(app, hosts)];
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
  /** Its title in Files when it was deleted. */
  title?: string;
  /** When it was deleted (ms). */
  deleted: number;
  /** Who can open it again once it is put back: how many people besides its owner, and anyone with a link that still works. An older cloud doesn't say. */
  people?: number;
  link?: true;
  /** Others may have work in it that only they can see, and it goes with it (#othersWork). */
  othersWork?: true;
}
