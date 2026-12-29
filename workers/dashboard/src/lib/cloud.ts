// The dashboard's side of the Alto cloud: the person's
// assistant-ui sign-in, app tokens for app frames, bundle upload and
// download by hash, and share links.
//
// Everything goes through the dashboard's own worker (workers/dashboard/worker.ts):
// /api/auth/* (aui-auth, host-only cookies the page never reads) and
// /api/cloud/* (forwarded to the cloud with the access token). The Vite dev
// server passes both to that worker and a local cloud (scripts/dev/dev-backend.ts).

import { noAnswer } from "./cloud-refusal";
import type { HostFile } from "../runtime/live-workers/hosts";
import type { Publishing } from "../../../cloud/apps/publishing/mint";
import type { StorageUse } from "../../../cloud/files/storage/person-storage";
import { CLOUD } from "./live-workers/model";
import { dpopProof, dpopThumbprint, newDpopKey } from "../runtime/live-workers/host-client";
import { forgetKeys } from "../platform/storage/kept";
import { useSyncExternalStore } from "react";
import { SESSION_ANSWER_MS } from "../../startup";
import { GUEST_ID_HEADER } from "../../../../packages/protocol/src/cloud-headers";
import type { GuestMade, GuestMake, GuestRefusal } from "../../../../packages/protocol/src/guest-calls";
import { fileName } from "./shown-name";
import { forgetLeftDrafts } from "../files/drafts/drafts-left";
import { RETURN_ELSEWHERE, RETURN_HASH, PRESSED, TOLD, forgetPerson, pressedHere } from "../account/sign-in/sign-in";
import { noteSigningOut, notedHere, onSigningOut, signOutNoted } from "../account/sign-in/signing-out";
import { signedInFetch, CloudError, cloudJson, readSoon, cloudAnswer } from "../platform/cloud/request";
import { claimOpen } from "../files/drafts/cloud-drafts";
import { type CloudFolder, type CloudTrashed, dropCloudTreeCache, currentTree, type Enough, FOLDERS, waitForTree, cloudFile, cloudTree } from "../files/listing/cloud-tree";

export interface AccountUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

export type Account =
  | { status: "loading" }
  /** No sign-in here (a dev dashboard), or, `unreachable`, the sign-in couldn't be read just now (read again soon). */
  | { status: "unavailable"; unreachable?: true }
  /** `guest`: their browser has drafts made without an account, under this id (guest.ts). */
  | { status: "signed-out"; guest?: string }
  /** `guest`: this browser has such drafts still, which the person hasn't said a word about (files/drafts/GuestDraft.tsx asks). */
  | { status: "signed-in"; user: AccountUser; guest?: string };

/** Whether who is signed in couldn't be read: nobody is said to be signed out then. It is read again by itself. */
export const isUnread = (a: Account): boolean => a.status === "unavailable" && !!a.unreachable;
/** What a page that needs the account says then. */
export const UNREAD_WORDS = "Alto can't check your sign-in right now. It tries again by itself.";

/** The guest whose browser this is, while nobody is signed in. */
export const guestOf = (a: Account): string | undefined => (a.status === "signed-out" ? a.guest : undefined);

let account: Account = { status: "loading" };
const listeners = new Set<() => void>();
let loading: Promise<Account> | undefined;
let reading = false;
let readAt = 0;

const userOf = (a: Account) => (a.status === "signed-in" ? a.user.id : a.status === "signed-out" ? null : undefined);

/**
 * The other tabs of this origin hear who is signed in, as each tab reads it: a sign-out or a new sign-in in one leaves
 * the others' app tokens (minted for the person before) unused, and has them read the sign-in again. A tab that starts
 * signing out says so first ({ signingOut }): until a tab reads who is signed in after it (the signing-out tab's next
 * page, once the logout cleared the cookies), the others mint no app token, since the old sign-in still works.
 */
const accountChannel = globalThis.window?.altoHome?.changes ??
  (typeof BroadcastChannel === "function" ? new BroadcastChannel("alto-account") : undefined);
/** A sign-out under way in some tab: no app token is minted meanwhile (or for SIGN_OUT_MS at most). */
let signingOut: ReturnType<typeof setTimeout> | undefined;
const SIGN_OUT_MS = 60_000;
type SignIn = "signing-out" | "signed-in" | "signed-out";
let said: SignIn | undefined;
/** The first person signed in while this page is open. */
let firstHere: string | undefined;
const hearing = new Set<(now: SignIn) => void>();
/**
 * Calls `fn` with what an app may hear of the account while it is open: that the person signs out, in this tab or another,
 * while their pages are still there; and once it is read who is there then, somebody or nobody, whether that is another
 * than before or a sign-out that led nowhere.
 */
export const onSignIn = (fn: (now: SignIn) => void) => (hearing.add(fn), () => void hearing.delete(fn));
function say(now: SignIn) {
  if (said === now) return;
  said = now;
  tell(hearing, now);
}
/** Each hears it, whatever another does with it: one that throws is an error of its own, and never ends the read of the sign-in. */
function tell<T extends unknown[]>(all: Iterable<(...said: T) => void>, ...said: T) {
  for (const fn of all) {
    try {
      fn(...said);
    } catch (e) {
      reportError(e);
    }
  }
}
function holdForSignOut() {
  say("signing-out");
  forgetTokens();
  clearTimeout(signingOut);
  // A logout that never came back (its tab closed): read the sign-in again, and mint as it says.
  signingOut = setTimeout(endHold, SIGN_OUT_MS);
}
/** The sign-out is over, however it ended: who is signed in now is read again, and minting may go on. */
function endHold() {
  clearTimeout(signingOut);
  signingOut = undefined;
  forgetTokens();
  void loadAccount(true);
}
if (accountChannel) {
  accountChannel.onmessage = (e: MessageEvent<{ user?: unknown; signingOut?: unknown; guest?: unknown }>) => {
    if (e.data?.signingOut === true) return holdForSignOut();
    if (typeof e.data?.guest === "string") return beGuest(e.data.guest, false);
    const user = e.data?.user;
    if (typeof user !== "string" && user !== null) return;
    // Who is signed in now, as read after any sign-out.
    if (signingOut !== undefined || user !== userOf(account)) endHold();
  };
}

function set(next: Account) {
  const was = userOf(account);
  account = next;
  const now = userOf(next);
  // Someone else (or no one) is signed in now: app tokens minted before were another person's.
  if (now !== undefined && was !== now) {
    if (was !== undefined) forgetTokens();
    accountChannel?.postMessage({ user: now });
  }
  tell(listeners);
  if (now) firstHere ??= now;
  // Until a sign-out is over, a read may still find the sign-in that ends. For another person this page starts again
  // (next-person.ts), and its apps never hear of them.
  if (now !== undefined && signingOut === undefined && (!now || now === firstHere)) say(now ? "signed-in" : "signed-out");
}

/** This browser is a guest's from now on: its first draft was made, here or (`tell` false) in another tab. */
function beGuest(guest: string, tell = true) {
  if (account.status !== "signed-out" || account.guest === guest) return;
  set({ status: "signed-out", guest });
  loading = Promise.resolve(account);
  if (tell) accountChannel?.postMessage({ guest });
}

/** A sign-in that couldn't be read is read again by the next ask this long after. */
const SESSION_RETRY_MS = 3_000;
/** And by itself, waiting twice as long each time up to this: nothing on the page may ask again. */
const SESSION_RETRY_MAX_MS = 30_000;
let wait = SESSION_RETRY_MS;
let rereading: ReturnType<typeof setTimeout> | undefined;

async function readAccount(): Promise<Account> {
  // Of this read alone, whether it is answered or not: by the next, somebody else may have signed in.
  const pressed = pressedHere();
  try {
    // Home started the same bounded read in index.html. A backend call can be waiting on it (AUI-323).
    const res = await (globalThis.window?.altoHome?.session ?? signedInFetch("/api/auth/session", { cache: "no-store" }, SESSION_ANSWER_MS));
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.includes("json")) {
      // A server error is a moment's (a deploy); anything else means there's no sign-in here.
      const configured = (await res.clone().json().catch(() => null))?.error !== "sign-in-not-configured";
      return res.status >= 500 && configured ? { status: "unavailable", unreachable: true } : { status: "unavailable" };
    }
    const body = (await res.json()) as { user: AccountUser | null };
    const guest = res.headers.get(GUEST_ID_HEADER) ?? undefined;
    if (!body.user) return { status: "signed-out", ...(guest && { guest }) };
    // Before anything is asked for the person: a draft open in this tab, where they pressed Sign in just now, is theirs. The
    // others are asked about (files/drafts/GuestDrafts.tsx), those open in other tabs too: that sign-in may be anybody's.
    if (guest && pressed) await claimOpen(body.user);
    return { status: "signed-in", user: body.user, ...(guest && { guest }) };
  } catch {
    return { status: "unavailable", unreachable: true };
  }
}

/** The sign-in state: read once, again on loadAccount(true), and again soon after a read that couldn't reach it. */
export function loadAccount(force = false): Promise<Account> {
  const retry = !reading && account.status === "unavailable" && account.unreachable && Date.now() - readAt >= SESSION_RETRY_MS;
  if (loading && !force && !retry) return loading;
  if (force || retry) delete globalThis.window?.altoHome;
  reading = true;
  const run: Promise<Account> = readAccount().then((next) => {
    // A forced read (e.g. another tab signed out) supersedes even a response already in flight.
    if (loading !== run) return loading!;
    reading = false;
    readAt = Date.now();
    set(next);
    clearTimeout(rereading);
    if (next.status === "unavailable" && next.unreachable) {
      rereading = setTimeout(() => void loadAccount(true), wait);
      wait = Math.min(wait * 2, SESSION_RETRY_MAX_MS);
    } else wait = SESSION_RETRY_MS;
    return next;
  });
  loading = run;
  return run;
}

/** Calls `fn` each time the sign-in is read, until the page goes. */
export const onAccountChanged = (fn: () => void): void => void listeners.add(fn);

/**
 * Calls `fn` with the id of whoever is signed in, at once and each time it is another: what somebody before them left
 * here can go. A sign-in that only ended, and comes back as the same person, changes nothing.
 */
export const onPerson = (fn: (user: string) => void): void => {
  let last: string | undefined;
  const look = () => {
    if (account.status !== "signed-in" || account.user.id === last) return;
    last = account.user.id;
    fn(last);
  };
  look();
  onAccountChanged(look);
};

/** Calls `fn` as the sign-in state changes, read here or told by another tab; reads it when nothing has yet. */
export const onAccount = (fn: () => void) => {
  listeners.add(fn);
  void loadAccount();
  return () => void listeners.delete(fn);
};
/**
 * The sign-in state as last read, with no wait (a page that is closing can't await before its fetch). It never reads
 * again, not even after an unreachable read: callers that need a fresh answer use loadAccount().
 */
export const accountNow = () => account;

let lastPerson: string | null | undefined;
let changes = 0;
/**
 * Whoever is signed in, null for nobody. While the sign-in can't be read, whoever it was last: a moment out of reach is
 * no change of person. Undefined before the first read.
 */
export function personNow(): string | null | undefined {
  const now = account.status === "unavailable" && !account.unreachable ? null : userOf(account);
  if (now !== undefined && now !== lastPerson) {
    if (lastPerson !== undefined) changes++;
    lastPerson = now;
  }
  return lastPerson;
}
/** How often another person (or nobody) took the place of the one before in this page. The first read of who is signed in is no change. */
export const personChanges = (): number => (personNow(), changes);

/** The sign-in state, read once; a read that ends before the component subscribes is seen too. */
export function useAccount(): Account {
  return useSyncExternalStore(onAccount, accountNow);
}

/**
 * Signs out of Alto and of assistant-ui. A top-level POST to aui-auth's
 * /api/auth/logout, never a fetch: the worker revokes this sign-in's refresh
 * token (RFC 7009) and clears its cookies, then sends the browser to accounts'
 * end-session with the token's logout proof, which ends the accounts session
 * (and every app's refresh token under it) and comes back to
 * /api/auth/logout-complete, then the landing page. A fetch can't follow that redirect:
 * accounts' session cookie only goes along on a top-level navigation, so the
 * accounts session stayed and the next sign-in went straight through.
 * POST, because link prefetching runs a GET; same-origin, which aui-auth checks.
 */
export function signOut() {
  // The others hold their minting till this tab's next page reads the sign-in (signed out) and says so.
  holdForSignOut();
  accountChannel?.postMessage({ signingOut: true });
  // Until a page has read that they are (watchSignOut): this may find no network.
  const user = personNow();
  leaves = true;
  if (user) {
    noteSigningOut({ user, by: Date.now() });
    forgetLeftDrafts(user);
  }
  // The apps' device keys go with the sign-in (kept.ts): one small IndexedDB clear, in long before the logout's answer
  // replaces this page. Each is kept by person besides, so a key never reaches someone else's sign-in either way.
  void forgetKeys();
  forgetPerson();
  try {
    sessionStorage.removeItem(RETURN_HASH);
    sessionStorage.removeItem(PRESSED);
    sessionStorage.removeItem(TOLD);
    localStorage.removeItem(RETURN_ELSEWHERE);
  } catch {
    /* storage blocked */
  }
  const form = document.createElement("form");
  form.method = "post";
  form.action = "/api/auth/logout";
  form.hidden = true;
  document.body.append(form);
  // This device's notifications end with the sign-in (src/lib/push.ts), while the account can still drop them: at most
  // SIGN_OUT_PUSH_MS, then the logout goes on regardless. One that didn't end in time ends as the next page starts
  // signed out (startPush), and the account drops it when its next push answers 410.
  const pushEnded = import("./push").then((m) => m.endPushForSignOut()).catch(() => {});
  // What the account alone has on Home goes with it (home-sync.ts).
  const left = import("../shell/home/home-sync").then((m) => m.leaveHome()).catch(() => {});
  const opened = import("./last-opened").then((m) => m.forgetOpened()).catch(() => {});
  // And what was written to agents.
  try {
    localStorage.setItem(LEFT, JSON.stringify({ at: Date.now(), tries: 0 } satisfies Left));
  } catch {
    // Storage off: then there are no drafts either.
  }
  const written = forgetWritten();
  // The next page goes on with what this one has no time for.
  void forgetLeft(written).catch(() => {});
  const words = written.catch(() => {});
  void Promise.race([Promise.all([pushEnded, left, opened, words]), new Promise((r) => setTimeout(r, SIGN_OUT_PUSH_MS))]).then(() => form.submit());
}
const SIGN_OUT_PUSH_MS = 1_500;
/**
 * When somebody signed out, until what they left here is forgotten: that takes longer than their page has (agent-commands.ts,
 * a request that holds a lock; left-in-apps.ts, a page for each app). `apps`: those that didn't answer yet, after `tries`.
 */
const LEFT = "alto-signed-out";
interface Left {
  at: number;
  tries: number;
  apps?: string[];
}
/** An app that never answers (gone, or its sandbox from before it could) is asked this often, and this long. Its own next page clears it still. */
const LEFT_TRIES = 10;
const LEFT_MS = 30 * 24 * 3600_000;
const readLeft = (): Left | undefined => {
  const it = JSON.parse(localStorage.getItem(LEFT) ?? "null") as Left | number | null;
  return typeof it === "number" ? { at: it, tries: 0 } : (it ?? undefined);
};
const forgetWritten = (but?: string) => import("../agents/sessions/agent-commands").then((m) => m.forgetWords(but));
const forgetLeft = async (written?: Promise<void>) => {
  const left = readLeft();
  if (!left) return;
  // What was written to agents, once (`apps`: a pass has ended), and never that of who is here now: they may have written
  // it since. The page of the sign-out itself clears everybody's.
  const words = written ?? (left.apps ? undefined : forgetWritten(personNow() ?? undefined));
  const [, apps] = await Promise.all([words, import("./left-in-apps").then((m) => m.forgetInApps(left.at, left.apps))]);
  // Another sign-out since has a note of its own.
  if (readLeft()?.at !== left.at) return;
  // The network went meanwhile: no try either.
  const tries = left.tries + (navigator.onLine ? 1 : 0);
  if (apps.length && tries < LEFT_TRIES && Date.now() - left.at < LEFT_MS) localStorage.setItem(LEFT, JSON.stringify({ at: left.at, tries, apps } satisfies Left));
  else localStorage.removeItem(LEFT);
};
/** Signs out, as the person pressed: what open apps still save goes first (left-in-apps.ts). */
export const signOutPressed = (): void => void import("./left-in-apps").then((m) => m.signOutOnceSaved()).catch(signOut);
/** This page is on its way out of a sign-in. */
let leaves = false;
/** How long the tab where it was pressed has before the others do it: they stay as they are, for the same person to come back to, where it does. */
const OTHERS_MS = 5_000;
/** As a page starts, and as long as it is open: signs out whoever pressed Sign out, in any tab, once it is time (signing-out.ts). */
export function watchSignOut(): void {
  const began = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(timer);
    const now = personNow();
    const it = signOutNoted();
    if (!it || now === undefined) return;
    // They are signed out, or somebody else is here.
    if (it.user !== now) return void (account.status !== "unavailable" && noteSigningOut(undefined));
    const left = it.by + (notedHere() || it.by <= began ? 0 : OTHERS_MS) - Date.now();
    if (left > 0) return void (timer = setTimeout(look, left));
    if (account.status === "signed-in" && !leaves) signOut();
  };
  look();
  onSigningOut(look);
  onAccountChanged(look);
  // A page set aside had no timer.
  document.addEventListener("visibilitychange", look);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) leaves = false;
    look();
  });
}
/** As a page starts: does the rest of a sign-out. A sign-in that only ended leaves no mark. */
export const finishSignOut = (): void => {
  let ran = false;
  const go = () => {
    // Once in a page, and only with Alto itself in reach: without a network no app answers, and that is no try.
    if (ran || !inReach()) return;
    ran = true;
    void forgetLeft().catch(() => {});
  };
  void loadAccount().then(go);
  // The sign-in is read again, soon after a read that found no network, too.
  onAccountChanged(go);
  window.addEventListener("online", () => void loadAccount(true).then(go));
};
/** Alto has just said who is signed in, or that nobody is: not so without a network, or on one that answers for it (a hotel's sign-in page). */
const inReach = () => navigator.onLine && (account.status === "signed-in" || account.status === "signed-out");

// --- App tokens

interface AppToken {
  token: string;
  exp: number;
  user: string;
  /** How far the cloud's clock was ahead of this device's when it was minted (ms): proofs are dated by the cloud's. */
  ahead: number;
}
/**
 * This page's key for its app tokens (DPoP, RFC 9449): each token is bound to it, and the cloud takes one only with a
 * proof this key signed for that request. Its private half can't leave WebCrypto, and it lives as long as the page,
 * as the tokens do: a token copied out of the page is no use anywhere else.
 */
let tokenKey: Promise<{ key: CryptoKeyPair; jkt: string }> | undefined;
const keyOfTokens = () => (tokenKey ??= newDpopKey().then(async (key) => ({ key, jkt: await dpopThumbprint(key) })));

/**
 * The proof that goes with `t` on one request, `method` to `url`. Each is good once and lives a minute: sign it right
 * before the request that carries it, after anything slow (an upload).
 */
export async function appProof(t: AppToken, method: string, url: URL): Promise<string> {
  return dpopProof((await keyOfTokens()).key, method, url.href, t.token, Date.now() + t.ahead);
}

const tokens = new Map<string, AppToken>();
const pendingTokens = new Map<string, Promise<AppToken>>();
/** Bumped as tokens are forgotten: a token minted across a bump is not kept. */
let tokenEpoch = 0;
function forgetTokens() {
  tokenEpoch++;
  tokens.clear();
  pendingTokens.clear();
  dropCloudTreeCache();
}

/**
 * A guest's draft of `did`, made at the first change to a file that was in its page alone: the file's id. The answer has the
 * app's token too, so nothing more is asked before the page reaches the file. `once`: the same for the same file, so a
 * second ask finds the first's draft. Throws the cloud's refusal: guest-drafts, guest-limit, guest-off.
 */
export async function makeGuestDraft(did: string, name: string, hash: string, once: string): Promise<string> {
  const { jkt } = await keyOfTokens();
  const epoch = tokenEpoch;
  const res = await signedInFetch(
    "/api/cloud/guest/drafts",
    { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: did, class: name, hash, jkt, once } satisfies GuestMake) },
    DRAFT_MS,
  ).catch(() => {
    throw new CloudError("unreachable", noAnswer());
  });
  // A limit, or drafts being off, in the cloud's own words whatever its status (readRefusal takes a 503 for one that is down).
  const no = res.ok ? undefined : ((await res.clone().json().catch(() => null)) as { [K in keyof GuestRefusal]?: unknown } | null);
  if (typeof no?.error === "string" && no.error.startsWith("guest-")) throw new CloudError(no.error, String(no.message), { ...(typeof no.until === "number" && { until: no.until }) });
  const { id, guest, token, exp, lifetime } = await cloudAnswer<GuestMade>(res).catch((e: unknown) => {
    // Signed in meanwhile, in another tab.
    if (e instanceof CloudError && e.code === "signed-in") void loadAccount(true);
    throw e;
  });
  if (epoch === tokenEpoch) tokens.set(did, { token, exp, user: guest, ahead: lifetime ? (exp - lifetime) * 1000 - Date.now() : 0 });
  beGuest(guest);
  return id;
}
const DRAFT_MS = 15_000;

/** An app token for `did`, minted by the cloud for the signed-in person, or for a guest with a draft of it. */
export async function appToken(did: string, fresh = false): Promise<AppToken> {
  if (signingOut) throw new CloudError("signed-out", "Signing out of Alto.");
  const cached = tokens.get(did);
  if (!fresh && cached && cached.exp * 1000 - Date.now() > 120_000) return cached;
  if (!fresh) {
    const inflight = pendingTokens.get(did);
    if (inflight) return inflight;
  }
  let run: Promise<AppToken> | undefined;
  const epoch = tokenEpoch;
  run = (async () => {
    try {
      // Goes with the sign-in, which it may renew; bounded like the sign-in read, since every backend call waits on it.
      const res = await signedInFetch(
        "/api/cloud/token",
        { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: did, jkt: (await keyOfTokens()).jkt }) },
        SESSION_ANSWER_MS,
      ).catch(() => {
        throw new CloudError("unreachable", "Alto can't reach the cloud right now.");
      });
      const minted = await cloudAnswer<Omit<AppToken, "ahead"> & { lifetime?: number }>(res);
      // The cloud's clock, from the token it just dated: a device whose own is off still dates its proofs right.
      const t: AppToken = { ...minted, ahead: minted.lifetime ? (minted.exp - minted.lifetime) * 1000 - Date.now() : 0 };
      // Kept only while it is the signed-in person's (forgetTokens may have run while it was minted).
      if (epoch !== tokenEpoch || signingOut) throw new CloudError("signed-out", "The sign-in changed while this app's token was made.");
      if (account.status !== "signed-in" || account.user.id === t.user) tokens.set(did, t);
      return t;
    } catch (e) {
      if (e instanceof CloudError && e.code === "signed-out") void loadAccount(true);
      throw e;
    } finally {
      if (pendingTokens.get(did) === run) pendingTokens.delete(did);
    }
  })();
  pendingTokens.set(did, run);
  return run;
}

async function ownListing<T>(load: (user: string) => Promise<T>) {
  const acct = await loadAccount().catch(() => ({ status: "unavailable" as const, unreachable: true }));
  if (acct.status !== "signed-in") return { signedIn: false, unread: acct.status === "unavailable" && !!acct.unreachable, value: undefined };
  try {
    return { signedIn: true, unread: false, value: await load(acct.user.id) };
  } catch {
    return { signedIn: true, unread: true, value: undefined };
  }
}

export async function ownCloudFile(id: string) {
  const { value: file, unread } = await ownListing((user) => cloudFile(user, id));
  return { file, unread };
}

const hostFolders = (folders: CloudFolder[]): (CloudFolder & { host: typeof CLOUD })[] => folders.map((f) => ({ ...f, host: CLOUD }));

export async function ownCloudFolders() {
  const { value, unread } = await ownListing((user) => waitForTree(currentTree(user), FOLDERS));
  return { hostFolders: hostFolders(value?.folders ?? []), unread };
}

/**
 * The signed-in person's cloud tree, or an empty one (signed out, or when it can't be read just now: a lookup that must
 * tell "not there" from "not reached" reads cloudTree instead), with each file's
 * name, folder and address there by id, and its folders as a host's. `enough`: as cloudTree has it.
 */
export async function ownCloudTree(enough: Enough): Promise<{
  signedIn: boolean;
  /** The sign-in or the tree couldn't be read: empty says nothing of what is there. */
  unread: boolean;
  files: HostFile[];
  folders: CloudFolder[];
  named: Map<string, Pick<HostFile, "title" | "folder" | "path" | "draft" | "link">>;
  hostFolders: (CloudFolder & { host: typeof CLOUD })[];
  trash: CloudTrashed[];
}> {
  const { signedIn, unread, value } = await ownListing((user) => cloudTree(user, enough));
  const { files = [], folders = [], trash = [] } = value ?? {};
  return {
    signedIn,
    unread,
    files,
    folders,
    trash,
    named: new Map(files.map((f) => [f.id, { title: f.title, folder: f.folder, path: f.path, ...(f.draft ? { draft: true as const } : {}), ...(f.link ? { link: true as const } : {}) }])),
    hostFolders: hostFolders(folders),
  };
}

/** The person's handle (workers/cloud/identity/accounts/handles.ts), claimed the first time; null signed out. */
export async function myHandle(): Promise<string | null> {
  return (await cloudJson<{ handle?: string }>("/me")).handle ?? null;
}

export async function setMyHandle(handle: string): Promise<string> {
  const next = (await cloudJson<{ handle: string }>("/me/handle", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle }) })).handle;
  dropCloudTreeCache();
  return next;
}

/** What the person's files take in the Alto cloud, in bytes, and the most they may (null: no limit), and the same of the builds they uploaded (none from a cloud a version behind). */
export const myStorage = (): Promise<StorageUse & { builds?: StorageUse }> => cloudJson("/storage");

/** What the person published on alto.town, and under which name (workers/cloud/apps/publishing/mint.ts). */
export const publishing = (): Promise<Publishing> => cloudJson("/publish");

/** Publishes for `as` (Publishing `user`) `bytes` (a .wbn) as the next build of `app` (the name in its address), or as a new app, `once` a random number that stays the same when it is sent again: `published` is its DID. `name`: the public name, the first time. */
export async function publishApp(as: string, bytes: Uint8Array, app: { app: string } | { once: string }, name?: string): Promise<Publishing & { published: string }> {
  const q = new URLSearchParams({ as, ...app, ...(name !== undefined ? { name } : {}) });
  const now = await cloudJson<Publishing & { published: string }>(`/publish?${q}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes as BodyInit });
  // A new name is a new handle, which files' addresses start with.
  if (name !== undefined) dropCloudTreeCache();
  return now;
}

export const unpublishApp = (as: string, slug: string): Promise<Publishing> => cloudJson(`/publish?${new URLSearchParams({ as, app: slug })}`, { method: "DELETE" });

/** Who a handle names, to invite them: their id and what Alto shows of them. Throws CloudError "no-person". */
export function personByHandle(handle: string): Promise<{ id: string; handle: string; name?: string; image?: string }> {
  return readSoon(`/people/${encodeURIComponent(handle.trim().replace(/^@/, ""))}`, "Try again.");
}

/** Whose page a handle is (src/pages/Person.tsx), as personByHandle has them. One they had before answers with the `handle` they have now, if they made it public or it is the asker's own. */
export const personAt = (handle: string): ReturnType<typeof personByHandle> => readSoon(`/people/${encodeURIComponent(handle)}?past`, "Try again.");

/** A file someone shared with this person that waits on their answer (workers/cloud/worker.ts Invite). */
export interface Invite {
  app: string;
  id: string;
  role: "editor" | "viewer";
  by: string;
  /** The sender's handle, their verified account. */
  byHandle?: string;
  /** The file's name, as it shows. */
  title?: string;
  at: number;
  expiresAt: number;
}

/** The shares waiting on this person's answer: none where there is no cloud. */
export async function invites(): Promise<Invite[]> {
  return (await cloudJson<{ invites: Invite[] }>("/invites")).invites.map((i) => ({ ...i, title: fileName(i.title) }));
}

/** Accepts (the file is theirs as the role it names) or declines (gone for both sides) one invite. */
export async function answerInvite(i: Pick<Invite, "app" | "id">, accept: boolean): Promise<void> {
  await cloudJson("/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: i.app, id: i.id, accept }) }).catch((e: unknown) => {
    throw e instanceof TypeError ? new CloudError("unreachable", noAnswer()) : e;
  });
  // Accepted, the file is theirs now: the next /actors, Home's relist right after, must include it.
  dropCloudTreeCache();
  window.dispatchEvent(new Event(INVITE_ANSWERED));
}
/** An invite was answered here, on Home or from its notice: the other goes too. */
export const INVITE_ANSWERED = "alto:invite-answered";

export { CloudError } from "../platform/cloud/request";

export { dropCloudTreeCache, driveChange, filesOfApp, WHOLE, cloudFile } from "../files/listing/cloud-tree";
