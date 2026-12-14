// The cloud's check of the sign-in behind each DBAT token (workers/cloud/dbat.ts DbatStore, ShellEntry.dbatMint): the
// kit's checkingSessions, with what the cloud can know of an accounts session.
import { checkingSessions, type DbatStoreLike } from "./dbat-record.ts";

/**
 * How long a sign-in proved live counts as live for a broker in another site's shell, whose requests carry no sign-in
 * to check (workers/dashboard/dbat.ts mint): past it, the broker's next token is login_required until the person signs
 * in again. In this host's own shell each token checks the sign-in itself.
 */
export const DBAT_SEEN_MS = 24 * 60 * 60 * 1000;

/** A person's DbatStore, as cloudDbatStore needs it. */
export type SeenStore = DbatStoreLike & {
  sidOf(kind: "broker" | "family", key: string): string | null | Promise<string | null>;
  endSession(sid: string): void | Promise<void>;
  seen(sid: string): void | Promise<void>;
  seenAt(sid: string): number | null | Promise<number | null>;
};

/**
 * A person's store with each token checking the sign-in it came from (the kit's checkingSessions), as the cloud can:
 * `current` is the sign-in this request carried, when it could carry one (this host's own shell: its broker's requests
 * are same-site), and null when that shell's request had none. A sign-in revoked at accounts can't renew, so the
 * request carries none or another, and the broker ends at that token. In another site's shell (`current` undefined) a
 * sign-in counts as live for DBAT_SEEN_MS after it last proved live here; one never seen (a broker from before this
 * record) counts as live, as before.
 */
export function cloudDbatStore(
  store: SeenStore,
  current: string | null | undefined,
  now = () => Date.now(),
): DbatStoreLike {
  return checkingSessions(store, async (sid) => {
    if (current !== undefined) {
      if (current !== sid) return false;
      await store.seen(sid);
      return true;
    }
    const at = await store.seenAt(sid);
    return at === null || now() - at < DBAT_SEEN_MS;
  });
}
