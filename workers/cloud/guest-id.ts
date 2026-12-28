// People without an account: who they are, and what they may have. A guest is an owner like any other, with an id that
// says so (guest_…), known only by the cookie the dashboard Worker keeps for their browser. They have draft files of two
// apps and nothing else: no handle, no file tree, no Home, no sharing (guest.ts keeps the drafts and deletes them).
// No platform imports: the dashboard Worker reads this too.
import { TokenError, signPlatformJwt, verifyPlatformJwt, type SigningKey, type VerifyingKey } from "./token";
import { randomId } from "./b64";
import type { InstanceTarget } from "./routing";

const MB = 1024 * 1024;

/** What people without an account may have, and what they may cost us. */
export const GUEST = {
  /** Drafts one guest has at once. */
  drafts: 3,
  /** Their drafts together. */
  bytes: 5 * MB,
  /** A draft may always grow to this, whatever the others hold: opening one writes a little. */
  floorBytes: 256 * 1024,
  /** A draft nobody opened for this long is deleted. */
  keepMs: 24 * 3600_000,
  /** How long a page left open counts as opening it, from when the draft was last changed: a forgotten tab keeps none for good. */
  tabMs: 7 * 24 * 3600_000,
  /** How long the cookie lasts, from the last time a draft of theirs was opened. */
  cookieS: 48 * 3600,
  /** New drafts from one address (ip: IPv4, or an IPv6 /64), and from an IPv6 /48, which one person may hold whole: a class or an office of 100 behind it each make one. What they cost has a limit of its own (GUEST_COST.share). */
  perAddress: { hour: 120, day: 150 },
  perBlock: { hour: 120, day: 150 },
  /** Guests' drafts there may be in all, and from how many on we hear of it. */
  live: 5000,
  alarmAt: 3000,
} as const;

/**
 * What guests' drafts may cost us in a day (UTC), all together: under $50, held by the code. In millionths of a dollar, by
 * Cloudflare's prices, read on Dec 27, 2026, a little too high rather than too low:
 *   developers.cloudflare.com/durable-objects/platform/pricing   requests $0.15 a million, 20 WebSocket messages as one;
 *     awake $12.50 a million GB-s, at 128 MB; rows written $1 a million, each index's too; rows read $0.001 a million; kept
 *     $0.20 a GB-month
 *   developers.cloudflare.com/workers/platform/pricing           requests $0.30 a million, CPU $0.02 a million ms
 *   developers.cloudflare.com/dynamic-workers/pricing            $0.002 for each started in a day
 * Not in it, as next to nothing: rows read, and what drafts keep (25 GB at most: $0.17 a day). A draft keeps its own account (app-runner.ts
 * #guestSpend) and asks GuestCount for `batch` more each time it has used that up, so what is counted is spent later.
 *
 * At `day` no draft is made and none is written to until the next day; a draft of an address that had `share` of it, or
 * that had `draft` itself, stops the same way, alone. It can then still be read for `read` more, and claimed always. So at
 * worst a day costs `day`, and for each of GUEST.live drafts $0.004 more: one that wasn't opened yet a `start` and a `read`,
 * one that was writing what it may write at once (runtime.ts GUEST_AT_ONCE x `row`). 29 + 5,000 x 0.004 = $49.
 */
export const GUEST_COST = {
  day: 29_000_000,
  alarmAt: 0.6,
  /** Of one address (an IPv6 /48): 5 %. Ten busy minutes are some 7,600: 190 people can draw that long. */
  share: 1_450_000,
  draft: 100_000,
  read: 2_000,
  batch: 1_000,
  /** Making one, and deleting it: some 50 rows. */
  make: 100,
  /** The first use of a draft on a day starts its Dynamic Worker. */
  start: 2_000,
  /** A second awake: 128 MB at $12.50 per million GB-s. */
  second: 1.6,
  /** A row the app changed: Cloudflare counts up to three for it, its indexes among them. */
  row: 4,
  /** A request: two Workers' and up to four objects' ($1.20 a million), and 90 ms of CPU. */
  request: 3,
  /** A WebSocket message: a twentieth of an object's request, and half a ms of CPU. */
  message: 0.02,
} as const;

/** When the day is over that a draft or the whole ran out of (UTC). */
export const nextDay = (now = Date.now()): number => (Math.floor(now / 86_400_000) + 1) * 86_400_000;
export const DAY_OVER = "Alto has given all it can today to people without an account. Sign in to keep your work and go on.";

/** The apps a guest may have drafts of, each with the class of its files. By DID; an app that moves keeps its place (did-alias.ts). */
export const GUEST_APPS: readonly { did: string; className: string; title: string; home?: true }[] = [
  { did: "did:web:alto-os.com:apps:canvas", className: "Canvas", title: "Untitled" },
  { did: "did:web:alto-os.com:apps:stickies", className: "Stickies", title: "Stickies", home: true },
];

const PREFIX = "guest_";
/** Whether an account's id is a guest's. No sign-in of accounts' ever counts as one (shell-entry.ts #person). */
export const isGuest = (user: string): boolean => user.startsWith(PREFIX);
export const newGuest = (): string => PREFIX + randomId(16);

/** The cookie's value: a token of the platform key's, so checking it reads no object. "alto-" as every token of ours an app must never see (token.ts isPlatformJwt). */
const GUEST_TYPE = "alto-guest+jwt";
/** One older than this is replaced as its guest opens something. */
const RENEW_S = 3600;

export const guestCookie = async (key: SigningKey, guest: string): Promise<string> => (await signPlatformJwt(key, GUEST_TYPE, { iss: "alto-cloud", sub: guest }, GUEST.cookieS)).token;

/** The guest a cookie's value names, and whether it is due to be replaced; undefined for one that isn't good. */
export async function guestOf(value: string | null | undefined, key: VerifyingKey): Promise<{ guest: string; old: boolean } | undefined> {
  if (!value) return undefined;
  try {
    const c = await verifyPlatformJwt(value, [key], GUEST_TYPE, GUEST.cookieS);
    if (c.iss !== "alto-cloud" || typeof c.sub !== "string" || !isGuest(c.sub)) return undefined;
    return { guest: c.sub, old: Date.now() / 1000 - c.iat > RENEW_S };
  } catch (e) {
    if (e instanceof TokenError) return undefined;
    throw e;
  }
}

/** What of a file a guest's app token reaches: the app's own code, and what its page reads of the file. All else is for people with an account. */
export const guestMay = (target: InstanceTarget, method: string): boolean =>
  target.call === undefined || target.call === "_rpc" || (method === "GET" && (target.call === "_info" || target.call === "_profiles" || target.call === "_members"));
