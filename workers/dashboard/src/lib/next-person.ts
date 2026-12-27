// A page of Alto is one person's: what it shows is theirs, in every open app, tab and panel. When somebody else signs in
// on this browser, from another tab, this page loads again, once, so nothing of the person before them stays in it. What
// they typed is by then with their account, or kept by its app on this device, as at any reload.
//
// Signed out alone isn't that: the same person may come back, to what is still open here. A sign-in that can't be read is
// nobody's either. A page loaded again takes whoever is signed in then for its own, so tabs never reload each other in
// turn.
import { accountNow, onAccountChanged } from "./cloud";
import { workInFlight } from "./work";

const AGAIN_MS = 1000;

export function startOverForNextPerson(): void {
  /** Whose page this is: the first person known here. */
  let mine: string | undefined;
  let waiting = false;
  const other = () => {
    const account = accountNow();
    if (account.status !== "signed-in") return false;
    mine ??= account.user.id;
    return account.user.id !== mine;
  };
  const go = () => {
    waiting = false;
    if (!other()) return;
    if (!workInFlight()) return location.reload();
    // A recording, an answer of the AI or an upload ends first, as before an update (pwa.ts).
    waiting = true;
    setTimeout(go, AGAIN_MS);
  };
  const look = () => void (!waiting && other() && go());
  look();
  onAccountChanged(look);
}
