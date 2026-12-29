// The file an address of Alto's (a file's own, or /chat) opened the last time, for the person signed in. Opened again, its
// frame starts as soon as it is known who that is, while the cloud is asked what the address names, as ever. It starts out
// of sight, as a press's does (opening.ts), and only the cloud's word that it is this person's file there shows it: else
// it goes. An app removed here, or a file this device no longer has, starts nothing.
//
// Kept on this device, one person's at a time, until they sign out (account/sign-in/sign-out.ts signOut).
import { appWithBundleId } from "../apps/records/store";
import { accountNow, appToken, loadAccount } from "../account/session";
import { deviceStore } from "../platform/storage/device-store";
import { appHash } from "../apps/bundles/bytes";
import { listLiveFiles, type LiveFile } from "../files/livefile/records";
import { cancelPreload, keepOpening, preload } from "./opening";
import { cloudHolds } from "../apps/install/cloud-bundles";

/** A file: its LiveWorker and its app's DID. */
interface At {
  did: string;
  actor: string;
}
/** The most that are kept: the ones opened last. */
const MOST = 50;

const last = deviceStore<{ user?: string; at: Readonly<Record<string, At>> }>("alto:last-opened", (kept) => {
  const { user, at } = (kept ?? {}) as { user?: unknown; at?: unknown };
  return typeof user === "string" && at && typeof at === "object" ? { user, at: at as Record<string, At> } : { at: {} };
});

const person = () => {
  const account = accountNow();
  return account.status === "signed-in" ? account.user.id : undefined;
};

/** The address `key` opens `at` now for who is signed in; none: nothing. */
export function noteOpened(key: string, at: At | undefined): void {
  const user = person();
  if (!user) return;
  last.change((was) => {
    const { [key]: had, ...rest } = was.user === user ? was.at : {};
    if (had?.actor === at?.actor && had?.did === at?.did && was.user === user) return was;
    return { user, at: Object.fromEntries([...Object.entries(rest), ...(at ? [[key, at] as const] : [])].slice(-MOST)) };
  });
}

/** Signed out: nothing of the person's stays. */
export const forgetOpened = (): void => last.change(() => ({ at: {} }));

/** This device's file `key` opened the last time for who is signed in. */
async function lastOpened(key: string): Promise<LiveFile | undefined> {
  const kept = last.read();
  const at = kept.user !== undefined && kept.user === person() ? kept.at[key] : undefined;
  return at && (await listLiveFiles()).find((g) => g.actor === at.actor && g.did === at.did);
}

/** Whether somebody was signed in here the last time: who it is now, nobody knows yet. */
export const wasSignedIn = (): boolean => last.read().user !== undefined;

/**
 * Starts that file's frame out of sight, at `path` of its app, once it is known that the same person is signed in.
 * `opens(actor)` says which file it is after all: its open takes the frame, and any other file's goes. `stop`: none opens.
 */
export function startAsLast(key: string, path?: string): { opens(actor: string | undefined): void; stop(): void } {
  let over = false;
  let started: { file: LiveFile; release: () => void } | undefined;
  void (async () => {
    // Every call to the file goes with its app's token, which the cloud gives to whoever is signed in: asked for beside that.
    const at = last.read().at[key];
    if (at) {
      void appToken(at.did).catch(() => {});
      // And names its build, which the cloud must hold.
      void appWithBundleId(at.did).then(async (app) => app && cloudHolds(at.did, await appHash(app))).catch(() => {});
    }
    await loadAccount();
    const file = await lastOpened(key);
    if (over || !file) return;
    preload(file.id, path);
    started = { file, release: keepOpening(file.id) };
  })().catch(() => {});
  const opens = (actor: string | undefined) => {
    over = true;
    if (!started) return;
    started.release();
    if (started.file.actor !== actor) cancelPreload(started.file.id);
    started = undefined;
  };
  return { opens, stop: () => opens(undefined) };
}
