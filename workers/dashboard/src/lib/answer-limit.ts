// How long a call to a server is waited for. Every call of the Agents page to one is limited here (agent-sessions.ts,
// connections-account.ts, saved-hosts.ts hostLogins): a new one is too, and one that may take longer says so.

/** How long a server may say nothing: longer than it gives an app to list its files (BESIDE_MS). */
const SILENT_MS = 15_000;
/** How long one may take in all, however its answer trickles. */
const WHOLE_MS = 60_000;

/**
 * `read`: given up after SILENT_MS without a word, or WHOLE_MS in all. `log`: a big read (an agent's log, up to 2 MiB a
 * page), waited for as long as it comes. `change`: the server may work before it says a word, so WHOLE_MS alone.
 * `closing`: a change that takes access away, which the person waits to know of: limited as a read.
 */
export type Asked = "read" | "log" | "change" | "closing";

/**
 * What `ask` answers, or `late()` once the limit is reached. `heard`: as the answer begins, and with each piece of it.
 * Given up on, a read is stopped. A change isn't until its answer begins, since a server may drop one midway when its
 * asker is gone: it may be done all the same.
 */
export function limited<T>(asked: Asked, late: () => Error, ask: (signal: AbortSignal, heard: () => void) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = new AbortController();
    let begun = asked === "read" || asked === "log";
    let over = false;
    const giveUp = () => {
      over = true;
      clear();
      reject(late());
      if (begun) stop.abort();
    };
    let silent: ReturnType<typeof setTimeout> | undefined;
    const whole = asked === "log" ? undefined : setTimeout(giveUp, WHOLE_MS);
    const clear = () => (clearTimeout(silent), clearTimeout(whole));
    const wait = () => {
      clearTimeout(silent);
      if (asked !== "change") silent = setTimeout(giveUp, SILENT_MS);
    };
    wait();
    const heard = () => {
      begun = true;
      if (over) stop.abort();
      else wait();
    };
    ask(stop.signal, heard).then(resolve, reject).finally(clear);
  });
}

/**
 * A press on the Accounts page that takes somebody's way in away (`from`: where): limited as `closing`, and out of reach
 * is no answer either. It is then not known whether they are out, which is what is said.
 */
export function takenBack(from: string, ask: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const unsure = () => new Error(`${from} didn't answer, so this may still have its access. Try again.`);
  return limited("closing", unsure, (signal) =>
    ask(signal).catch((e: unknown) => {
      throw e instanceof TypeError ? unsure() : e;
    }),
  );
}
