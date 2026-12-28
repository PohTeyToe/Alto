/**
 * How long an app's page stays, hidden, after its tab closed: the app's own autosave (Markdown's, Frame's, half a
 * second after the last edit) runs and commits while its frame is alive.
 */
export const LINGER_MS = 1200;
/** How long it then has to go: one that hangs in its last handler goes with its frame. */
const GO_MS = 1000;
const going = new WeakMap<HTMLIFrameElement, Promise<void>>();

/**
 * Takes an app's frame out of the page, the one way for all of them: hidden at once, it goes to about:blank first and is removed as
 * that is there, GO_MS later at the latest. Safari runs a page's pagehide as its frame is removed, but drops whatever that sends
 * once it has waited for anything; as a page that leaves, it gets that out. The page can't object: its sandbox has no
 * allow-modals (sandbox-frame.ts SANDBOX_FLAGS), so its beforeunload asks nobody. Settles once the frame is gone.
 */
export function leaveFrame(iframe: HTMLIFrameElement): Promise<void> {
  const before = going.get(iframe);
  if (before) return before;
  const gone = new Promise<void>((done) => {
    const out = () => {
      clearTimeout(timer);
      iframe.removeEventListener("load", out);
      iframe.remove();
      done();
    };
    const timer = setTimeout(out, GO_MS);
    // Taken out already, with what it was in.
    if (!iframe.isConnected) return out();
    iframe.addEventListener("load", out);
    iframe.style.display = "none";
    iframe.src = "about:blank";
  });
  going.set(iframe, gone);
  return gone;
}

/**
 * Every app's page here leaves, as it would with Alto's own: each gets out what it still has to send, with the sign-in it is
 * for. Settles once all have; whoever waits says for how long. Their frames stay, empty (goWithoutFrames).
 */
export const appsLeave = (): Promise<unknown> =>
  Promise.all(
    // An app's frame is sandboxed. Alto's own, which gives them their tokens, isn't, and stays as it is.
    [...document.querySelectorAll<HTMLIFrameElement>("iframe[sandbox]")].map(
      (frame) =>
        new Promise((left) => {
          frame.addEventListener("load", left, { once: true });
          frame.src = "about:blank";
        }),
    ),
  );

/** How long the page has to go before it is told again, and twice as long each time: sooner would cut a slow way out short, and a sign-out's works once. */
const AGAIN_MS = 10_000;
/**
 * Alto's own page goes, by `go`, whatever its apps' pages do: the browser asks each frame before it leaves, so one that hangs would
 * hold that up. So the frames go first, at once: only for a page whose apps have had their time to save (a sign-out), or whose person
 * is gone (the next one's start). And Chrome can drop it without a word where a frame that was on its way out still
 * hangs (as of Chrome 161), so it goes again, by `then`, until this page is gone.
 */
export function goWithoutFrames(go: () => void, then = go): void {
  for (const frame of document.querySelectorAll("iframe")) {
    const { parentNode, nextSibling } = frame;
    frame.remove();
    // Back at its place with nothing in it: React may still look for it there.
    frame.removeAttribute("src");
    parentNode?.insertBefore(frame, nextSibling);
  }
  let timer: ReturnType<typeof setTimeout>;
  const again = (ms: number) => void (timer = setTimeout(() => (then(), again(2 * ms)), ms));
  // Not as the browser brings it back.
  window.addEventListener("pagehide", () => clearTimeout(timer), { once: true });
  go();
  again(AGAIN_MS);
}
