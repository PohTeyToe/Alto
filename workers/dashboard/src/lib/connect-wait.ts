// "Connect <host>" for a host the browser kept out (dbat.ts reachHost): how long the shell waits for its broker after.

/**
 * What the broker said once Continue's step is done: `signedIn` resolves when it went (true: the broker is framed
 * again) or didn't (false), however long the person takes. Only then does `listen` start waiting for the broker's
 * word, for at most `waitMs`.
 */
export async function wordAfterSignIn<W>(signedIn: Promise<boolean>, listen: (said: (word: W) => void) => void, waitMs: number): Promise<W | "closed" | "timeout"> {
  if (!(await signedIn)) return "closed";
  return new Promise((done) => {
    const timer = setTimeout(() => done("timeout"), waitMs);
    listen((word) => {
      clearTimeout(timer);
      done(word);
    });
  });
}
