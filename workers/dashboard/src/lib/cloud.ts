// The dashboard's side of the Alto cloud: the person's
// assistant-ui sign-in, app tokens for app frames, bundle upload and
// download by hash, and share links.
//
// Everything goes through the dashboard's own worker (workers/dashboard/worker.ts):
// /api/auth/* (aui-auth, host-only cookies the page never reads) and
// /api/cloud/* (forwarded to the cloud with the access token). The Vite dev
// server passes both to that worker and a local cloud (scripts/dev/dev-backend.ts).
import type { EndedWhy } from "../../../cloud/agents/sessions/protocol";
import { limited, takenBack } from "./answer-limit";
import { bundleHash } from "../../../../packages/app-bundle/src/swbn/verify";
import { uploadParts } from "../../../../packages/app-bundle/src/swbn/parts";
import { startWork } from "./work";
import { HttpRangeSource } from "../../../../packages/app-bundle/src/swbn/range";
import { BUNDLE_MAX_BYTES } from "../../../../packages/app-bundle/src/swbn/updates";
import { bundleUrl } from "./bundle-url";
import { noAnswer, readRefusal } from "./cloud-refusal";
import type { AppRef, HostFile } from "../runtime/live-workers/hosts";
import type { Publishing } from "../../../cloud/apps/publishing/mint";
import type { StorageUse } from "../../../cloud/files/storage/person-storage";
import { CLOUD, type Role } from "./live-workers/model";
import { dpopProof, dpopThumbprint, newDpopKey } from "../runtime/live-workers/host-client";
import { signedOutOf } from "../runtime/live-workers/saved-hosts";
import { FILE_KEY_HEADER } from "../files/livefile/protocol";
import { forgetKeys } from "../platform/storage/kept";
import { useSyncExternalStore } from "react";
import { SESSION_ANSWER_MS } from "../../startup";
import { GUEST_ID_HEADER } from "../../../../packages/protocol/src/cloud-headers";
import type { GuestClaim, GuestClaimed, GuestDelete, GuestDrafts, GuestMade, GuestMake, GuestRefusal } from "../../../../packages/protocol/src/guest-calls";
import { fileName } from "./shown-name";
import { forgetLeftDrafts } from "../files/drafts/drafts-left";
import { RETURN_ELSEWHERE, RETURN_HASH, PRESSED, TOLD, forgetPerson, pressedHere } from "../account/sign-in/sign-in";
import { noteSigningOut, notedHere, onSigningOut, signOutNoted } from "../account/sign-in/signing-out";
import { ShellError } from "./shell-error";

/** How long a signed-in request waits for its answer to start before it is sent again. */
const SIGNED_IN_ANSWER_MS = 10_000;

/**
 * A request that goes with the sign-in may renew it: the answer carries the new sign-in cookies, and the refresh
 * token the browser still holds is spent at accounts. If that answer never arrives (a dropped connection, a Mac going
 * to sleep), the browser keeps the spent token, and the next request sends it; accounts takes a spent token as stolen
 * once its 60-second grace is over and ends every Alto sign-in the person has (LIFE-3042: a Board tab's update check
 * on Nov 24, which asked again 95 s later). So the answer's start is waited for SIGNED_IN_ANSWER_MS, and a request
 * that got none, or no connection, is sent once more at once, inside the grace, where the same token gets the same
 * answer. Only the wait for the headers is timed: a large bundle may take as long as it takes to arrive.
 */
export async function signedInFetch(url: string, init: RequestInit = {}, answerMs = SIGNED_IN_ANSWER_MS): Promise<Response> {
  const once = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException("No answer in time.", "TimeoutError")), answerMs);
    try {
      return await fetch(url, { ...init, credentials: "same-origin", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await once();
  } catch {
    return once();
  }
}

interface AccountUser {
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

/** How long a sign-in waits for the drafts open as it was made. */
const CLAIM_MS = 6_000;
/**
 * Gives the signed-in person these drafts, made in this browser without an account (LiveWorker ids): the ones that are theirs
 * now. Safe to ask again. Throws the cloud's refusal: guest-claimed, another account has them.
 */
export async function claimDrafts(user: AccountUser, ids: readonly string[]): Promise<number> {
  const post = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [...ids], tz: Intl.DateTimeFormat().resolvedOptions().timeZone } satisfies GuestClaim), signal: AbortSignal.timeout(CLAIM_MS) };
  const lists = await import("./live-files");
  try {
    let { moved, left } = await cloudJson<GuestClaimed>("/guest/claim", post);
    // Cut off midway: asked again, it goes on. What is left then is asked about, or done by the cloud itself.
    if (left) ({ moved, left } = await cloudJson<GuestClaimed>("/guest/claim", post).catch(() => ({ moved, left })));
    await lists.draftsClaimed(user, moved);
    return moved.length;
  } catch (e) {
    if (e instanceof CloudError && e.code === "guest-claimed") await lists.draftsLeft(ids);
    throw e;
  }
}

/** Deletes these drafts for good, signed in or not. */
export async function deleteDrafts(ids: readonly string[]): Promise<void> {
  await cloudJson("/guest/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [...ids] } satisfies GuestDelete) });
  await (await import("./live-files")).draftsLeft(ids);
}

/** The drafts open in this page go to the person who just signed in. One that gets no answer, or that the Discord gate refused, is asked about later with the others. */
async function claimOpen(user: AccountUser): Promise<void> {
  try {
    const { openDrafts } = await import("./live-files");
    const ids = await openDrafts();
    if (ids.length) await claimDrafts(user, ids);
  } catch (e) {
    if (e instanceof CloudError && e.code === "guest-claimed") (await import("./say")).say("Another account already has the drafts made in this browser.", true);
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

// --- Bundles


export class CloudError extends ShellError {
  constructor(
    readonly code: string,
    message: string,
    /** Sent to the app's frame next to the code (version, build, hash). */
    readonly details: Record<string, unknown> = {},
    /** The cloud decided it, and not for who asks (the sign-in, their storage): it says the same however soon it is asked again. */
    readonly final = false,
  ) {
    super(message);
  }
}

export async function cloudJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  return cloudAnswer<T>(await fetch(`/api/cloud${path}`, { credentials: "same-origin", cache: "no-store", ...init }));
}

/** The same, limited (answer-limit.ts): who has a way in to the person's files, and who a handle is. */
const readSoon = <T>(path: string, then = "Reload the page to try again."): Promise<T> =>
  limited("read", () => new CloudError("unreachable", `The Alto cloud didn't answer. ${then}`), async (signal, heard) => {
    const res = await fetch(`/api/cloud${path}`, { credentials: "same-origin", cache: "no-store", signal });
    heard();
    return cloudAnswer<T>(res);
  });

async function cloudAnswer<T>(res: Response): Promise<T> {
  const type = res.headers.get("content-type") ?? "";
  // A page where JSON should be: no cloud on this shell ("unavailable"), or with a server error, one that is down.
  if (!type.includes("json")) throw new CloudError(res.status >= 500 ? "unreachable" : "unavailable", `The Alto cloud didn't answer as expected (${res.status}). Try again.`);
  const body = (await res.json()) as T;
  if (!res.ok) {
    const { code, message, answered } = readRefusal(res.status, body, "unreachable");
    throw new CloudError(code, message, {}, answered && ![401, 403, 507].includes(res.status));
  }
  return body;
}

/** Whether this person may add the app (workers/cloud/apps/store/offers.ts): a CloudError when not. */
export const askOffered = (did: string): Promise<unknown> => cloudJson(`/offers?${new URLSearchParams({ app: did })}`);

// Keyed by app and hash, as the cloud keeps bundles: two apps can share one hash.
const uploaded = new Set<string>();
/** What the cloud said to an upload of a build it won't take, by app and hash, and when: this page doesn't send it again for REFUSED_MS. */
const refusedUploads = new Map<string, { said: CloudError; at: number }>();
const REFUSED_MS = 5 * 60_000;
// A redial while the bundle is still going up waits on that upload instead of sending it again.
const uploading = new Map<string, Promise<void>>();

/** A bundle the shell doesn't keep (an app its host serves): its hash, and its bytes when a host must be sent them. */
export interface LazyBundle {
  hash: string;
  load: () => Promise<ArrayBuffer>;
  /** Where its host serves it by range: one over 32 MB goes to the cloud from there in parts, never loaded whole. */
  url?: string;
}

/**
 * Sends the bundle at `url` to the cloud in parts if it is over 32 MB (packages/app-bundle/src/swbn/parts.ts), read by range a part
 * at a time; the cloud checks it whole against its signature. False for a smaller one, or a host that doesn't say the
 * size by range: that one goes whole.
 */
async function uploadBig(base: string, url: string, hash: string): Promise<boolean> {
  const probe = await fetch(url, { headers: { range: "bytes=0-0" }, credentials: "omit" }).catch(() => undefined);
  // A server that ignores Range is already sending the whole bundle. We only need its headers here.
  void probe?.body?.cancel().catch(() => {});
  const size = Number(/\/(\d+)$/.exec((probe?.status === 206 && probe.headers.get("content-range")) || "")?.[1]);
  if (!(size > BUNDLE_MAX_BYTES)) return false;
  const source = new HttpRangeSource(url);
  const out = await uploadParts<{ hash: string }>(
    (method, query, body) => cloudJson(`${base}/parts?${query}`, { method, body: body as BodyInit }),
    (start, end) => source.read(start, end),
    size,
  ).finally(() => source.stop());
  if (out.hash !== hash) throw new CloudError("bad-hash", "The bundle does not match its hash.");
  return true;
}

/** Forgets that the cloud holds this bundle: it answered bundle-unknown, so the next ensureUploaded asks it again. */
export function forgetUploaded(did: string, hash: string): void {
  uploaded.delete(`${did} ${hash}`);
}

/** Builds being asked about, by app and hash. */
const asking = new Map<string, Promise<boolean>>();
/** Whether the cloud holds this build. It says so to anyone, so it can be asked before who is signed in is known. */
export function cloudHolds(did: string, hash: string): Promise<boolean> {
  const key = `${did} ${hash}`;
  if (uploaded.has(key)) return Promise.resolve(true);
  let asked = asking.get(key);
  if (!asked) {
    asked = cloudJson(`/bundles/${encodeURIComponent(did)}/${hash}/info`)
      .then(
        () => (uploaded.add(key), true),
        (e: unknown) => (e instanceof CloudError && e.code === "not-found" ? false : Promise.reject(e)),
      )
      .finally(() => asking.delete(key));
    asking.set(key, asked);
  }
  return asked;
}

/** Makes sure the cloud holds this bundle (it verifies it); uploads only if unknown. A lazy bundle is fetched only then. */
export async function ensureUploaded(did: string, bundle: ArrayBuffer | LazyBundle): Promise<string> {
  const hash = bundle instanceof ArrayBuffer ? await bundleHash(bundle) : bundle.hash;
  const key = `${did} ${hash}`;
  if (uploaded.has(key)) return hash;
  const refused = refusedUploads.get(key);
  if (refused && Date.now() - refused.at < REFUSED_MS) throw refused.said;
  let pending = uploading.get(key);
  if (!pending) {
    const base = `/bundles/${encodeURIComponent(did)}`;
    // A page reload would cut it off (work.ts).
    const endWork = startWork();
    pending = (async () => {
      if (await cloudHolds(did, hash)) return;
      try {
        if (bundle instanceof ArrayBuffer || !bundle.url || !(await uploadBig(base, bundle.url, hash))) {
          const body = bundle instanceof ArrayBuffer ? bundle : await bundle.load();
          await cloudJson(base, { method: "POST", body, headers: { "content-type": "application/octet-stream" } });
        }
      } catch (e) {
        if (e instanceof CloudError && e.final) refusedUploads.set(key, { said: e, at: Date.now() });
        throw e;
      }
      uploaded.add(key);
    })().finally(() => {
      uploading.delete(key);
      endWork();
    });
    uploading.set(key, pending);
  }
  await pending;
  return hash;
}

/** A bundle the cloud stores, by hash; checked against the hash before it is used. */
export async function fetchCloudBundle(did: string, hash: string): Promise<ArrayBuffer> {
  const res = await fetch(bundleUrl(did, hash), { credentials: "omit" });
  if (!res.ok) throw new CloudError("not-found", "The Alto cloud has no build with that hash.");
  const bytes = await res.arrayBuffer();
  if ((await bundleHash(bytes)) !== hash) throw new CloudError("bad-hash", "The bundle does not match its hash.");
  return bytes;
}

export async function cloudBundleInfo(did: string, hash: string): Promise<{ version: string; build?: number } | undefined> {
  try {
    return await cloudJson<{ version: string; build?: number }>(`/bundles/${encodeURIComponent(did)}/${hash}/info`);
  } catch {
    return undefined;
  }
}

/**
 * The newest build of an app the cloud holds (anyone who ran it uploaded it), if any. None for a store-only app asked
 * about by someone who isn't a member: the answer has no hash (workers/dashboard/worker.ts storeOnlyLatest).
 */
export async function latestCloudBundle(did: string): Promise<{ version: string; build?: number; hash: string; did?: string } | undefined> {
  return latestCloudBundleOrThrow(did).catch(() => undefined);
}

/** latestCloudBundle, but a cloud that couldn't answer throws: undefined only when it holds no build of `did` (404). */
export async function latestCloudBundleOrThrow(did: string): Promise<{ version: string; build?: number; hash: string; did?: string } | undefined> {
  const res = await fetch(`/api/cloud/bundles/${encodeURIComponent(did)}/latest`, { credentials: "same-origin", cache: "no-store" });
  if (res.status === 404) return undefined;
  const latest = await cloudAnswer<{ version: string; build?: number; hash?: string; did?: string }>(res);
  return latest.hash ? { ...latest, hash: latest.hash } : undefined;
}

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

/** The guest's drafts, as the cloud has them. */
export const guestDrafts = async (): Promise<NonNullable<GuestDrafts>["drafts"]> => (await readSoon<GuestDrafts>("/guest"))?.drafts ?? [];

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

/** A folder in the person's cloud files (workers/cloud/files/drive/tree.ts). `parent` is "" at the top. */
export interface CloudFolder {
  id: string;
  name: string;
  parent: string;
  /** How its picture looks (alto-ui/folder). */
  color?: string;
  icon?: string;
}

const CLOUD_TREE_TTL_MS = 5_000;
/** A file in the person's cloud Trash, of any app (GET /actors' `trash`): `app`, where to get it on a device without it. */
export interface CloudTrashed {
  id: string;
  title?: string;
  deleted: number;
  app: AppRef;
  people?: number;
  link?: true;
  othersWork?: true;
}

/** An agent session in the person's Trash (GET /actors' `trashedSessions`): it is no app's. */
export type TrashedSession = { id: string; name: string; deleted: number; why?: EndedWhy };

type CloudTree = { files: HostFile[]; folders: CloudFolder[]; trash: CloudTrashed[]; /** Null: they couldn't be read. */ sessions: TrashedSession[] | null };

/** The tree as far as it is read: the folders and trashed sessions at once, then each app's files as its store answers. */
export interface CloudTreeSoFar extends CloudTree {
  /** The apps the person has files of, by DID. */
  apps: ReadonlySet<string>;
  /** Each DID those have had, to the one in `apps`: an app in none has no files here. Unset where the cloud didn't say. */
  dids?: ReadonlyMap<string, string>;
  /** The ones still being asked. */
  waiting: ReadonlySet<string>;
  /** The ones whose store didn't answer: what is there isn't known. */
  silent: ReadonlySet<string>;
}

/** One reading of the tree, which every caller of its time joins. */
interface TreeRead {
  user: string;
  /** Undefined until the folders are in. */
  now?: CloudTreeSoFar;
  byId?: Map<string, HostFile>;
  /** Every app's. Throws when the tree, or an app's store, didn't answer. */
  whole: Promise<CloudTree>;
  /** When it ended, whole. */
  at?: number;
  /** Who hears of each part. */
  heard: Set<() => void>;
}
let treeRead: TreeRead | undefined;

/** Counts the drops below: a listing kept from before the last one is no longer how things are (files/listing/hosts.ts currentRound). */
let treeDrops = 0;
export const cloudTreeDrops = () => treeDrops;

/** What a file or a folder is called, or where it is, was changed, in any window (driveChange): what goes by the tree reads it again. */
export const DRIVE_CHANGED = "alto:drive-changed";
const treeChannel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("alto-cloud-tree");
function dropTree() {
  treeDrops++;
  treeRead = undefined;
}
treeChannel?.addEventListener("message", (e: MessageEvent<{ changed: boolean }>) => {
  dropTree();
  // A hidden window reads it once it is looked at (drive-entry.ts).
  if (e.data.changed && document.visibilityState === "visible") window.dispatchEvent(new Event(DRIVE_CHANGED));
});

/** Drops the short-lived `/api/cloud/actors` tree memo after a file, folder, handle, or sign-in change, in every window. */
export function dropCloudTreeCache(): void {
  dropTree();
  treeChannel?.postMessage({ changed: false });
}

/** A line of GET /actors?parts (workers/cloud/files/drive/list.ts): the first has the folders, the agent sessions in Trash (null: unread) and the apps, each other one an app's files. */
type TreeLine = { folders: CloudFolder[]; trashedSessions: TrashedSession[] | null; apps: string[]; dids?: Record<string, string[]> } | { app: string; files: HostFile[]; trash: CloudTrashed[] } | { app: string; silent: true };
/** The cloud gives up on a store before this: with nothing heard for so long, the connection is gone. */
const TREE_QUIET_MS = 20_000;

async function readTree(got: (tree: CloudTreeSoFar) => void): Promise<void> {
  const abs = <T extends { app: AppRef }>(f: T): T => {
    const src = new URL(f.app.src, location.origin).href;
    // The newest build the cloud holds of the file's app: it needn't be asked whether it holds it (ensureUploaded).
    uploaded.add(`${f.app.did} ${src.split("/").pop()}`);
    return { ...f, app: { ...f.app, src } };
  };
  // It goes with the sign-in, which it may renew: given up on only as signedInFetch does.
  const res = await signedInFetch("/api/cloud/actors?parts", { cache: "no-store" });
  if (!res.ok || !res.body || !res.headers.get("content-type")?.includes("ndjson")) {
    // A refusal, or a cloud from before the parts, for the minutes a deploy takes.
    const { files, folders, trash, trashedSessions } = await cloudAnswer<{ files: HostFile[]; folders?: CloudFolder[]; trash?: CloudTrashed[]; trashedSessions?: TrashedSession[] | null }>(res);
    return got({ files: files.map(abs), folders: folders ?? [], trash: (trash ?? []).map(abs), sessions: trashedSessions ?? null, apps: new Set(files.map((f) => f.app.did)), waiting: new Set(), silent: new Set() });
  }
  let tree: CloudTreeSoFar | undefined;
  const take = (line: TreeLine) => {
    if ("folders" in line) tree = { files: [], folders: line.folders, trash: [], sessions: line.trashedSessions, apps: new Set(line.apps), ...(line.dids ? { dids: new Map(Object.entries(line.dids).flatMap(([app, all]) => all.map((did) => [did, app] as const))) } : {}), waiting: new Set(line.apps), silent: new Set() };
    else if (tree) {
      const waiting = new Set(tree.waiting);
      waiting.delete(line.app);
      tree = "silent" in line ? { ...tree, waiting, silent: new Set([...tree.silent, line.app]) } : { ...tree, waiting, files: [...tree.files, ...line.files.map(abs)], trash: [...tree.trash, ...line.trash.map(abs)] };
    }
  };
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const quiet = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new CloudError("unreachable", noAnswer())), TREE_QUIET_MS)));
    const { value, done } = await Promise.race([reader.read(), quiet])
      .catch((e: unknown) => {
        void reader.cancel().catch(() => {});
        throw e;
      })
      .finally(() => clearTimeout(timer));
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) take(JSON.parse(line) as TreeLine);
    if (tree) got(tree);
  }
  // Cut off on its way.
  if (!tree || tree.waiting.size) throw new CloudError("unreachable", noAnswer());
}

/** The reading of the person's tree going on now, or a whole one from the last few seconds; else a new one. */
function currentTree(user: string): TreeRead {
  const had = treeRead?.user === user ? treeRead : undefined;
  if (had && (had.at === undefined || Date.now() - had.at < CLOUD_TREE_TTL_MS)) return had;
  const heard = new Set<() => void>();
  const read: TreeRead = {
    user,
    heard,
    whole: readTree((now) => {
      // Each part appends files. Only single file lookups need the index.
      if (read.byId) {
        for (let i = read.now?.files.length ?? 0; i < now.files.length; i++) {
          const file = now.files[i]!;
          if (!read.byId.has(file.id)) read.byId.set(file.id, file);
        }
      }
      read.now = now;
      for (const hear of [...heard]) hear();
    }).then(
      () => {
        if (read.now!.silent.size) throw filesUnread();
        read.at = Date.now();
        return read.now!;
      },
    ),
  };
  // One that failed isn't kept: the next caller asks again.
  read.whole.catch(() => {
    if (treeRead === read) treeRead = undefined;
  }).finally(() => heard.clear());
  return (treeRead = read);
}

/** The person's tree as it comes: `now()` is undefined until the folders are in, `got` hears of each part, and `whole` settles once every app is in. */
export function cloudTreeSoFar(user: string, got?: () => void): { now(): CloudTreeSoFar | undefined; whole: Promise<unknown> } {
  const read = currentTree(user);
  if (got && read.at === undefined) read.heard.add(got);
  return { now: () => read.now, whole: read.whole };
}

/** What of the tree a caller needs, so that it doesn't wait for the other apps' stores. */
export type Enough = (tree: CloudTreeSoFar) => boolean;
const FOLDERS: Enough = () => true;
/** Every app's: for a caller that shows them all. */
export const WHOLE: Enough = () => false;
/** The DID the tree has an app by, whichever of its own this device runs it as: null when the person has no files of it, undefined where the cloud didn't say. */
export const appIn = (t: CloudTreeSoFar, did: string): string | null | undefined => (t.apps.has(did) ? did : t.dids ? (t.dids.get(did) ?? null) : undefined);
/** One app's files. */
export const filesOfApp = (did: string): Enough => (t) => {
  const app = appIn(t, did);
  return app === null || (app !== undefined && !t.waiting.has(app) && !t.silent.has(app));
};

function waitForTree(read: TreeRead, enough: Enough): Promise<CloudTree> {
  if (read.at !== undefined || enough === WHOLE) return read.whole;
  if (read.now && enough(read.now)) return Promise.resolve(read.now);
  return new Promise<CloudTree>((resolve, reject) => {
    const look = () => {
      if (!read.now || !enough(read.now)) return;
      read.heard.delete(look);
      resolve(read.now);
    };
    read.heard.add(look);
    read.whole.then(resolve, reject);
  });
}

/** A hit can return before other stores answer. A miss needs the whole tree. */
export async function cloudFile(user: string, id: string): Promise<HostFile | undefined> {
  const read = currentTree(user);
  if (!read.byId) {
    read.byId = new Map();
    for (const file of read.now?.files ?? []) if (!read.byId.has(file.id)) read.byId.set(file.id, file);
  }
  const files = read.byId;
  await waitForTree(read, () => files.has(id));
  return files.get(id);
}

/**
 * The signed-in person's cloud LiveWorkers of every app, each with its app (src: its newest build here), its name
 * and folder, and their folders, as soon as it has `enough`. Throws when it can't be read (ownCloudTree's
 * empty tree is no answer to a lookup).
 */
export async function cloudTree(user: string, enough: Enough): Promise<CloudTree> {
  const tree = await waitForTree(currentTree(user), enough);
  return { files: tree.files.slice(), folders: tree.folders.slice(), trash: tree.trash.slice(), sessions: tree.sessions && tree.sessions.slice() };
}

/** Who is in a shared cloud file, its owner first: the first few, of `peopleCount` (GET /api/cloud/actors/people). */
export interface FilePeople {
  people: { name: string; image?: string; role: Role; you?: true }[];
  peopleCount: number;
}
/** What is known of the people in the person's shared cloud files, by the file's id. */
export interface PeopleRead {
  user: string;
  drops: number;
  began: number;
  ended?: number;
  /** The last answer's until this one comes. */
  files: Record<string, FilePeople>;
}
let peopleRead: PeopleRead | undefined;
/** After this long (the cloud answers in 2 s) the people aren't said to be on their way any more: the next listing has them. */
const PEOPLE_WAIT_MS = 3_000;

/**
 * Who is in the signed-in person's shared cloud files, as far as it is known now; asks when it isn't, or no longer is.
 * Never waited for (`peopleComing`): a listing goes on without it, and one that failed, or a cloud without the route, names nobody.
 */
export function cloudPeople(user: string): PeopleRead {
  const had = peopleRead?.user === user ? peopleRead : undefined;
  if (had && had.drops === treeDrops && (had.ended === undefined || Date.now() - had.ended < CLOUD_TREE_TTL_MS)) return had;
  const read: PeopleRead = { user, drops: treeDrops, began: Date.now(), files: had?.files ?? {} };
  void (async () => {
    read.files = (await cloudAnswer<{ files: PeopleRead["files"] }>(await signedInFetch("/api/cloud/actors/people", { cache: "no-store" }))).files;
  })()
    .catch(() => {})
    .finally(() => (read.ended = Date.now()));
  return (peopleRead = read);
}
export const peopleComing = (read: PeopleRead): boolean => read.ended === undefined && Date.now() - read.began < PEOPLE_WAIT_MS;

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

/**
 * What to say when an answer needs what is on the hosts that didn't answer (`missing`, LiveWorkerList), or that refused this
 * shell's sign-in: it names them, for Alto's own pages only. An app gets other words (sandbox.ts told).
 */
export const filesUnread = (missing: readonly string[] = [CLOUD]) => {
  const signedOut = missing.filter(signedOutOf);
  const off = missing.filter((h) => !signedOut.includes(h));
  const names = off.map((h) => (h === CLOUD ? "the Alto cloud" : h));
  const said = [
    signedOut.length && `You're signed out of ${new Intl.ListFormat("en").format(signedOut)}.`,
    off.length && `Alto can't reach ${names.join(" or ")} right now. Try again ${off.includes(CLOUD) ? "in a moment" : `when ${names.length > 1 ? "they're" : "it's"} on`}.`,
  ];
  return new CloudError("unreachable", said.filter(Boolean).join(" "));
};

/**
 * The file a path names (/<handle>/<folders>/<name>), for someone who may open it. Throws CloudError "not-found".
 * `hash`: the newest build of its app the cloud holds, as latestCloudBundle says it: so it needn't be asked whether it
 * holds that one (ensureUploaded).
 */
export async function resolvePath(path: string): Promise<{ app: string; id: string; role: string; hash?: string }> {
  const at = await cloudJson<{ app: string; id: string; role: string; hash?: string }>(`/path?p=${encodeURIComponent(path)}`);
  if (at.hash) uploaded.add(`${at.app} ${at.hash}`);
  return at;
}

/** One change to the person's cloud files (workers/cloud/files/drive/tree.ts): rename, move, mkdir, folder, rmdir. Throws the cloud's refusal. */
export async function driveChange(op: Record<string, unknown>): Promise<{ file?: { name: string; folder: string }; folder?: CloudFolder }> {
  dropTree();
  try {
    return await cloudJson("/drive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(op) });
  } finally {
    dropTree();
    treeChannel?.postMessage({ changed: true });
    window.dispatchEvent(new Event(DRIVE_CHANGED));
  }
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

/** One of the person's agents in a file: what it is, where, and the file it reaches. */
export interface FileAgent {
  id: string;
  app: string;
  lw: string;
  /** The file's name. */
  file: string;
  name: string;
  /** What a CLI said it is and where it runs, when it signed in with a code. */
  device?: string;
  via: "mcp" | "cli" | "git";
  role: "owner" | "editor" | "viewer";
  resource: string;
  at: number;
  used?: number;
}

/** The Accounts page: the person's agents in files on the Alto cloud, newest first. */
export async function fileAgents(): Promise<FileAgent[]> {
  return (await readSoon<{ agents: FileAgent[] }>("/oauth/agents")).agents;
}

/** Ends one of them: its tokens are refused from the next request on, and what it has open closes. */
export async function endFileAgent(a: Pick<FileAgent, "app" | "lw" | "id">): Promise<void> {
  await takenBack("The Alto cloud", () => cloudJson("/oauth/agents", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: a.app, lw: a.lw, id: a.id }) }));
}

/** Another site's shell the person let open their apps with their account here. */
export interface AllowedShell {
  origin: string;
  at: number;
}
export const allowedShells = async (): Promise<AllowedShell[]> => (await readSoon<{ shells: AllowedShell[] }>("/shells")).shells;
/** Takes that back: the shell gets no more tokens for the person's apps, and has to ask again. */
export async function removeShell(origin: string): Promise<void> {
  await takenBack("The Alto cloud", () => cloudJson("/shells", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ origin }) }));
}

/** The provider's host a cloud file's sign-in goes to, as the cloud keeps it (its /dbcr start's `flow`), never as the app says. */
export const signInPage = async (app: string, flow: string): Promise<string> => (await cloudJson<{ host: string }>(`/sign-in-page?${new URLSearchParams({ app, flow })}`)).host;

/** A notice from the cloud (workers/cloud/worker.ts Notice): `path`, a file's address, opens it when tapped. */
export interface CloudNotice {
  app: string;
  title: string;
  body?: string;
  at: number;
  /** One notice per key: a newer one takes its place, and a push's notification closes once its notice is gone (src/lib/push.ts). */
  key?: string;
  path?: string;
  /** Alto's line for an app the person never answered about notifications: what it sent shows once they allow it. */
  held?: true;
  /** Alto's own words, not the app's. */
  own?: true;
  /** What somebody typed, which stands apart from Alto's words. */
  said?: { label: string; text: string }[];
  /** What an admin of Alto changed, first until the person puts it away. */
  unseen?: true;
}

export const notifications = async (): Promise<CloudNotice[]> => (await noticesNow()).notifications;
/** With until when they were looked at: one after `read` is new. */
export const noticesNow = (): Promise<{ notifications: CloudNotice[]; read?: number }> => cloudJson("/notifications");
/** The person looked at their notices up to this one. */
export const readNotices = (at: number): Promise<unknown> => cloudJson("/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ at }) });
/** The person put it away: it goes from all their devices. */
export const dropNotice = ({ app, at, key, held }: CloudNotice): Promise<unknown> => cloudJson("/notifications", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ app, at, key, held }) });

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

// --- Share links: /a/<app DID>/<LiveWorker id>?h=<bundle hash>#k=<invite key>

export function shareLink(did: string, liveWorker: string, hash: string | undefined, key: string): string {
  return `${liveWorkerLink(did, liveWorker, hash)}#k=${key}`;
}

/** A link that opens the app on a LiveWorker, for people who already hold a role in it: a share link without a key. */
export function liveWorkerLink(did: string, id: string, hash?: string): string {
  return `${location.origin}/a/${encodeURIComponent(did)}/${encodeURIComponent(id)}${hash ? `?h=${hash}` : ""}`;
}

/** The app path a share link lands on: the SDK reads it (alto.liveWorkers.launched()). */
export function liveWorkerStartPath(liveWorker: string, key: string): string {
  return `/#alto-actor=${encodeURIComponent(liveWorker)}&k=${key}`;
}

// --- Live files: /f/<id>#k=<key> (src/files/livefile/protocol.ts)
//
// Opening one takes no sign-in: the link is the capability. Making one does. The key stays on this device and
// in the link's #fragment; requests carry it in a header, never in a URL.

/** Makes an ownerless live file of app `did` holding `data`. */
export async function createLiveText(did: string, data: string, hash?: string): Promise<{ id: string; key: string }> {
  return cloudJson<{ id: string; key: string }>("/files", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ app: did, data, ...(hash ? { hash } : {}) }),
  });
}

/** A live file's app and build hint (and its text), checked with its key. */
export async function liveFileInfo(id: string, key: string): Promise<{ app: string; hash: string | null; rev: number; data: string }> {
  return cloudJson(`/files/${id}`, { credentials: "omit", headers: { [FILE_KEY_HEADER]: key } });
}
