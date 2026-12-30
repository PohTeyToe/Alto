import { personChanges, personNow, signOutUnderWay } from "../../account/session";
import { cloudTreeDrops, dropCloudTreeCache } from "../../files/listing/cloud-cache";
import { liveWorkerHost, type LiveWorkerEntry, type LiveWorkerHost } from "./hosts";

const LIVE_WORKERS_TTL_MS = 5_000;

type Reading = {
  current: () => boolean;
  answer: Promise<LiveWorkerEntry[] | undefined>;
  ended?: number;
};
const listings = new Map<string, Reading>();

/** After the person's own change to one of the app's files: its list is read again, and a list in flight isn't kept. */
export function dropLiveWorkersCache(did: string) {
  dropCloudTreeCache();
  for (const key of listings.keys()) if (key.endsWith(`\0${did}`)) listings.delete(key);
}

/** A write in any window, a new sign-in or a replacement host ends the reading, even while it waits for storage. */
export function listingCurrent(source: LiveWorkerHost | string): () => boolean {
  const drops = cloudTreeDrops();
  if (typeof source !== "string") return () => drops === cloudTreeDrops() && liveWorkerHost(source.id) === source;
  const changes = personChanges();
  return () => drops === cloudTreeDrops() && changes === personChanges() && personNow() === source && !signOutUnderWay();
}

/** A host's answer for an app, by cloud user or registered host, until it changes or expires. */
export async function cachedHostList(
  source: LiveWorkerHost | string,
  did: string,
  ask: () => Promise<LiveWorkerEntry[] | undefined>,
  keep: (entries: LiveWorkerEntry[], current: () => boolean) => Promise<void>,
): Promise<LiveWorkerEntry[] | undefined> {
  const key = `${typeof source === "string" ? source + "\0cloud" : source.id}\0${did}`;
  const changes = personChanges();
  const here = listingCurrent(source);
  let read = listings.get(key);
  if (!here()) return;
  if (!read || !read.current() || (read.ended !== undefined && Date.now() - read.ended >= LIVE_WORKERS_TTL_MS)) {
    const mine: Reading = {
      current: here,
      answer: ask().then(async (entries) => {
        if (entries && here()) await keep(entries, here);
        if (entries && here()) mine.ended = Date.now();
        return entries;
      }).finally(() => {
        if (mine.ended === undefined && listings.get(key) === mine) listings.delete(key);
      }),
    };
    listings.set(key, (read = mine));
  }
  const entries = await read.answer;
  if (here()) return entries?.slice();
  if (typeof source === "string" ? changes !== personChanges() : liveWorkerHost(source.id) !== source) return;
  const next = listings.get(key);
  if (!next || next === read || !next.current()) return;
  const latest = await next.answer;
  return next.current() ? latest?.slice() : undefined;
}
