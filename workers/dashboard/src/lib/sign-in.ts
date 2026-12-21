// Starting the Alto Cloud sign-in, shared by the shell and the landing page (explore/), so it imports nothing.

export const RETURN_HASH = "alto:return-hash";

/**
 * Leaves this page, once: Safari starts a navigation for each tap, so a second tap while the first is on its way (a
 * double tap, or one more while accounts redirects back) started a second sign-in, which cut off the first after it
 * had signed in. Taps count again when the page comes back (Back, from the back-forward cache) or the way out was
 * stopped.
 */
let leaving = false;
addEventListener("pageshow", () => (leaving = false));
export function leave(url: string) {
  if (leaving) return;
  leaving = true;
  setTimeout(() => (leaving = false), 10_000);
  location.assign(url);
}

/** Starts the Alto Cloud sign-in (assistant-ui accounts); comes back to `path` (the #fragment survives in sessionStorage). */
export function signIn(path = location.pathname + location.search + location.hash) {
  const url = new URL(path, location.origin);
  try {
    if (url.hash) sessionStorage.setItem(RETURN_HASH, JSON.stringify({ path: url.pathname + url.search, hash: url.hash }));
  } catch {
    /* storage blocked: the fragment is lost */
  }
  leave(`${ownJar() ? "/api/auth/handoff/start" : "/api/auth/login"}?return=${encodeURIComponent(url.pathname + url.search)}`);
}

/**
 * An installed app with cookies of its own, apart from the browser's, where a sign-in finds no Google session: Safari's
 * (any Home Screen web app on iPhone and iPad, and a Mac's Dock web apps). It signs in through Safari instead
 * (workers/dashboard/handoff.ts), and says so to a host it signs in to (live-workers/host-client.ts authorizeUrl,
 * alto_own_jar). Chrome's installed apps share the browser's cookies, and a tab is the browser.
 */
export function ownJar(): boolean {
  const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ua = navigator.userAgent;
  return standalone && /AppleWebKit\//.test(ua) && !/(Chrome|Chromium|Edg)\//.test(ua);
}

/** The installed app's hand-off page (workers/dashboard/handoff.ts): it finishes a hand-off Safari finished, or says it ended. */
const HANDOFF_PAGE = "/api/auth/handoff";

let checking: Promise<string | undefined> | null = null;

/**
 * One check of the installed app's sign-in through Safari (workers/dashboard/handoff.ts): its cookie marks one pending
 * (the hand-off itself is in an HttpOnly one). Ready (Safari finished it): the app goes to take it. Ended: the hand-off's
 * own page says so; anywhere else nothing shows, as the answer cleared the marker. The state, or undefined when none is
 * pending here or the check didn't get through. Checks at once share one request.
 */
export function checkHandoff(): Promise<string | undefined> {
  const onPage = location.pathname === HANDOFF_PAGE;
  if (!onPage && !/(^|;\s*)(__Host-)?alto\.handoff\.pending=1/.test(document.cookie)) return Promise.resolve(undefined);
  checking ??= (async () => {
    try {
      const res = await fetch(`${HANDOFF_PAGE}/status`, { cache: "no-store", credentials: "same-origin" });
      const { state } = (await res.json()) as { state?: string };
      if (state === "ready" || (state === "ended" && onPage)) leave(HANDOFF_PAGE);
      return state;
    } catch {
      return undefined; // offline: the next return checks again
    } finally {
      checking = null;
    }
  })();
  return checking;
}

/**
 * Finishes an installed app's sign-in through Safari wherever the app is when it comes back: iOS often starts a Home
 * Screen app over at its start page, so the hand-off's own page may be gone. Checks now, and each time the page is
 * shown again (iOS freezes a Home Screen app's timers while it is away).
 */
export function resumeHandoff() {
  void checkHandoff();
  addEventListener("pageshow", () => void checkHandoff());
  addEventListener("focus", () => void checkHandoff());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void checkHandoff());
}

/** After sign-in: puts back the #fragment the redirect dropped (a share link's key). */
export function restoreReturnHash() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RETURN_HASH) ?? "null") as { path: string; hash: string } | null;
    sessionStorage.removeItem(RETURN_HASH);
    if (saved && saved.path === location.pathname + location.search && !location.hash) {
      history.replaceState(history.state, "", saved.path + saved.hash);
    }
  } catch {
    /* nothing saved */
  }
}
