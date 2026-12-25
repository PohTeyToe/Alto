import { useCallback, useEffect, useState } from "react";
import { closeInSession, endSession, getSession, listSessions, openInSession, purgeSession, setPair, startSession, type AgentSessionView, type SessionFile } from "./agent-sessions";
import { PAIR_MARK, closesWith } from "../../../cloud/agent-sessions";
import { loadAccount } from "./cloud";
import { CLOUD, parseLiveWorkerId } from "./live-workers/model";
import { sessionHosts } from "./live-workers/saved-hosts";

/**
 * Two sessions that go together, one on each of two of the person's servers, so an agent can have files of both: the
 * page shows them as one list. Neither server reaches the other or has a key to it: this shell, signed in to both,
 * opens, closes and ends on each. They are a pair only while both say so, which only the person's own shell can make
 * them. A server is told of the other session its server's name and its id, and, when that is the cloud's, the person's Alto
 * account id (`as`). Nothing of what is in it: not its name, and of a file there that one here was opened with only a
 * mark (markOf).
 */
export interface Placed {
  where: string | undefined;
  session: AgentSessionView;
  /** In the cloud, reached through its pair: the Alto account it is of. The shell may be signed in to another by now. */
  as?: string;
}
export const placeOf = (where: string | undefined) => where ?? CLOUD;
const whereOf = (place: string) => (place === CLOUD ? undefined : place);
/** Where something is, in a sentence. `place`: a server as `where` names it, or as an id does (CLOUD). */
export const inPlace = (place: string | undefined) => (place === undefined || place === CLOUD ? "in Alto's cloud" : `on ${place}`);
/** Why a call to a server failed, in a sentence: its own words, or that it gave none. */
export const whyNot = (e: Error & { code?: string }) => (e.code ? e.message : "it didn't answer. Try again.");
/** What the cloud's session of a pair is called: the other one's name is private to its server. */
const NEUTRAL_NAME = "With a session on another server";

/** The pair is of another Alto account than the one signed in now: nothing of it is read or changed. */
export const OTHER_ACCOUNT = "other-user";
class PairError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const cloudAccount = async (): Promise<string> => {
  const account = await loadAccount();
  if (account.status !== "signed-in") throw new PairError("signed-out", "Sign in to Alto first.");
  return account.user.id;
};

/** What stands for a file open in session `id` on the other server: only this shell, which reads both, can match it. */
async function markOf(id: string, lw: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${id}\n${lw}`)));
  return `pair:${btoa(String.fromCharCode(...hash)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
}
/** `session` with each mark of a file open in `other` read as that file's id. */
async function unmarked(session: AgentSessionView, other: AgentSessionView): Promise<AgentSessionView> {
  if (!session.files.some((f) => f.with && PAIR_MARK.test(f.with))) return session;
  const marks = new Map(await Promise.all(other.files.map(async (f) => [await markOf(other.id, f.lw), f.lw] as const)));
  return { ...session, files: session.files.map((f) => (f.with && marks.has(f.with) ? { ...f, with: marks.get(f.with) } : f)) };
}

const goTogether = (a: Placed, b: Placed) =>
  a.session.pair?.id === b.session.id && a.session.pair.host === placeOf(b.where) && b.session.pair?.id === a.session.id && b.session.pair.host === placeOf(a.where) && b.session.ended === undefined;

/**
 * The session that goes with this one, as it is now; null: none (or it ended, or doesn't say the same). Throws when its
 * server doesn't answer, or the pair is another account's (OTHER_ACCOUNT): neither means there is none.
 */
export async function otherOf(of: Placed): Promise<Placed | null> {
  const { pair } = of.session;
  if (!pair) return null;
  const where = whereOf(pair.host);
  const as = where === undefined ? pair.as : undefined;
  if (as !== undefined && (await cloudAccount()) !== as) throw new PairError(OTHER_ACCOUNT, "it belongs to another Alto account. Sign in to that one to see it.");
  const session = await getSession(where, pair.id, as).catch((e: { code?: string }) => {
    if (e.code === "no-session" || e.code === "not-found") return null;
    throw e;
  });
  const other: Placed | null = session && { where, session, ...(as !== undefined && { as }) };
  return other && goTogether(of, other) ? seenFrom(other, of.session) : null;
}
/** `p` with what its files were opened with in the session that goes with it, as that one lists them now. */
const seenFrom = async (p: Placed, from: AgentSessionView): Promise<Placed> => ({ ...p, session: await unmarked(p.session, from) });

/** The person's servers that run sessions, but the one this session is on. */
export const otherPlaces = async (where: string | undefined): Promise<(string | undefined)[]> => [undefined, ...(await sessionHosts())].filter((w) => w !== where);

/** Ends a session made for a pair that came to nothing; the cloud's leaves nothing in Trash. */
const undo = async (p: Placed) => {
  await endSession(p.where, p.session.id, p.as).catch(() => {});
  if (p.where === undefined) await purgeSession(p.session.id).catch(() => {});
};

/**
 * The session on `where` that goes with `of`, made one now when there is none (`made`: a new one). `joins`: the live one
 * in the cloud the person was shown, which becomes it if it is still in no pair, so nothing is open twice.
 */
async function pairOn(of: Placed, where: string | undefined, joins?: string): Promise<Placed & { made?: true }> {
  const now = await otherOf(of);
  if (now && placeOf(now.where) === placeOf(where)) return now;
  if (now) throw new PairError("paired", `This session goes with one ${inPlace(now.where)} already.`);
  const as = where === undefined ? await cloudAccount() : undefined;
  // Asked first, before anything is made: a server from before pairs refuses it.
  await setPair(of.where, of.session.id, null).catch((e: Error & { code?: string }) => {
    throw e.code === "bad-request" ? new PairError("old-server", `${of.where ?? "Alto's cloud"} has to be updated before its sessions can go with one on another server.`) : e;
  });
  const shown = where === undefined && joins ? await getSession(undefined, joins, as).catch(() => undefined) : undefined;
  const joined = shown && shown.ended === undefined && !shown.pair ? shown : undefined;
  const to: Placed & { made?: true } = { where, session: joined ?? (await startSession(where, NEUTRAL_NAME, as)), ...(as !== undefined && { as }), ...(joined ? {} : { made: true as const }) };
  try {
    await setPair(where, to.session.id, { host: placeOf(of.where), id: of.session.id, ...(of.where === undefined && { as: await cloudAccount() }) }, as);
    await setPair(of.where, of.session.id, { host: placeOf(where), id: to.session.id, ...(as !== undefined && { as }) });
    return to;
  } catch (e) {
    // Half made is no pair.
    await (to.made ? undo(to) : setPair(where, to.session.id, null, as).catch(() => {}));
    throw e;
  }
}
/** The person's one live session in the cloud, in no pair, with one of `files` open. */
export async function openedInCloud(files: string[]): Promise<{ id: string; name: string } | undefined> {
  if (!files.length) return undefined;
  const { sessions } = await listSessions();
  const has = sessions.filter((s) => s.ended === undefined && !s.pair && s.files.some((f) => files.includes(f.lw)));
  return has.length === 1 ? { id: has[0]!.id, name: has[0]!.name } : undefined;
}

export interface ToOpen {
  app: string;
  lw: string;
  name: string;
  role: "editor" | "viewer";
}
/** Opens `files` beside `lw`, each on its own server; what one refuses is said, and the others open. `joins`: as for pairOn. */
export async function openBeside(of: Placed, lw: string, files: ToOpen[], joins?: string): Promise<{ opened: string[]; failed: string[] }> {
  const opened: string[] = [];
  const failed: string[] = [];
  const places = new Map<string, ToOpen[]>();
  for (const f of files) {
    const at = parseLiveWorkerId(f.lw)!.host;
    places.set(at, [...(places.get(at) ?? []), f]);
  }
  for (const [place, its] of places) {
    const here = place === placeOf(of.where);
    let to: Placed & { made?: true };
    try {
      to = here ? of : await pairOn(of, whereOf(place), joins);
    } catch (e) {
      failed.push(...its.map((f) => `${f.name} isn't open: ${whyNot(e as Error)}`));
      continue;
    }
    const beside = here ? lw : await markOf(of.session.id, lw);
    let any = false;
    for (const f of its) {
      if (!to.session.files.some((x) => x.lw === f.lw)) {
        const no = await openInSession(to.where, to.session.id, { ...f, with: beside }, to.as).then(() => undefined, whyNot);
        if (no !== undefined) {
          failed.push(`${f.name} isn't open: ${no}`);
          continue;
        }
      }
      any = true;
      opened.push(f.lw);
    }
    if (to.made && !any) {
      await setPair(of.where, of.session.id, null).catch(() => {});
      await undo(to);
    }
  }
  return { opened, failed };
}

/** The session that goes with `of`, before a change that has to reach both. An error: it can't be read, or not within 10 seconds. */
export const otherNow = (of: Placed): Promise<Placed | null | (Error & { code?: string })> =>
  of.session.pair && of.session.ended === undefined ? Promise.race([otherOf(of), new Promise<never>((_, late) => setTimeout(() => late(new Error("No answer.")), 10_000))]).catch((e: Error) => e) : Promise.resolve(null);

/**
 * Closes file `alias` of session `id` and every one that closes with it (closesWith), on either server: neither reaches
 * the other's. The one way to close a file: closeInSession alone closes on its own server and says nothing of the other.
 * `left`: what is, or may be, still open there, in sentences for the person.
 */
export async function closeFile(where: string | undefined, id: string, alias: string, as?: string): Promise<{ session: AgentSessionView; left: string[] }> {
  const read: Placed = { where, session: await getSession(where, id, as), ...(as !== undefined && { as }) };
  const other = await otherNow(read);
  const at = other && !(other instanceof Error) ? await seenFrom(read, other.session) : read;
  const f = at.session.files.find((x) => x.alias === alias);
  const left: string[] = [];
  const shut = async (p: Placed, o: SessionFile) => {
    await closeInSession(p.where, p.session.id, o.alias, p.as).catch((e: Error & { code?: string }) => e.code !== "not-open" && left.push(`${o.name} is still open ${inPlace(p.where)}: ${whyNot(e)}`));
  };
  if (f && other instanceof Error) {
    const names = closesWith(f, at.session.files).filter((x) => !x.kind).map((x) => x.name);
    if (names.length) left.push(`What was opened with ${names.join(" or ")} ${inPlace(at.session.pair?.host)} is still open: ${whyNot(other)}`);
  } else if (f && other && !(other instanceof Error)) {
    // Each server closes what was opened with a file there; what was opened with one across is this shell's to close.
    for (const o of closesWith(f, [...at.session.files, ...other.session.files])) if (o !== f) await shut(other.session.files.includes(o) ? other : at, o);
  }
  return { session: await closeInSession(where, id, alias, as), left };
}

/**
 * The session that goes with `of`, read with it: undefined while it is read, or when it couldn't be (`error`; then as last
 * read, if it was); null for none. `mine`: `of` with what its own files were opened with there.
 */
export function useOther(of: Placed | undefined): { other?: Placed | null; mine?: AgentSessionView; error?: Error & { code?: string }; again: () => void } {
  const [got, setGot] = useState<{ of: string; other?: Placed | null; error?: Error }>();
  const [n, setN] = useState(0);
  const session = of?.session;
  const key = session?.pair && session.ended === undefined ? `${session.id} ${session.pair.host} ${session.pair.id}` : "";
  // `of` as a page first had it names the pair; a later read of the same pair changes nothing here.
  useEffect(() => {
    if (!key || !of) return;
    let dead = false;
    const load = () =>
      void otherOf(of).then(
        (other) => !dead && setGot({ of: key, other }),
        (error: Error & { code?: string }) => !dead && setGot((was) => ({ of: key, ...(was?.of === key && was.other && error.code !== OTHER_ACCOUNT ? { other: was.other } : {}), error })),
      );
    load();
    const t = setInterval(load, 10_000);
    return () => ((dead = true), clearInterval(t));
  }, [key, n]);
  const again = useCallback(() => setN((x) => x + 1), []);
  const now = got?.of === key ? got : undefined;
  const read = key ? now?.other : of ? null : undefined;
  // Each as the other lists it now: a file opened since either was read is matched too.
  const [seen, setSeen] = useState<{ session: AgentSessionView; read: Placed; mine: AgentSessionView; other: Placed }>();
  useEffect(() => {
    if (!session || !read) return;
    let dead = false;
    void Promise.all([unmarked(session, read.session), seenFrom(read, session)]).then(([mine, other]) => !dead && setSeen({ session, read, mine, other }));
    return () => void (dead = true);
  }, [session, read]);
  const matched = seen && seen.session === session && seen.read === read ? seen : undefined;
  return { other: matched?.other ?? read, mine: matched?.mine ?? session, ...(key && now?.error ? { error: now.error } : {}), again };
}
