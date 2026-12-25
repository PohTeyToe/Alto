// The first open of an app from a link or an address: until the person presses in it, it gets what a web page gets,
// and no more. The one place that says so.
//
// An app whose record a link made (InstalledApp.fromLink "new") runs and shows, on this device, but whatever makes a
// file, runs its server with its network, puts a question to the person or shows another app inside it waits, silently,
// for their first press in its frame (sandbox.ts launch, backend.ts serveBackend). The press is kept on the record
// ("pressed"), so it is asked of nobody again. An app the person added themselves (the App Store, an install question,
// their own files, a build made here) has no mark, and waits for nothing. One a link or another app brought is only opened
// until they add it (brought.ts).
//
// Who the person is waits for more than a press: their name, picture and handle reach an app's backend only after
// their yes for that app, which the cloud keeps (workers/cloud/people.ts). Adding the app is one, told from here
// (backend.ts tellAgreed).
import { getApp, onAppsChanged, updateApp, type InstalledApp } from "./apps";
import { CLOUD, parseLiveWorkerId } from "./live-workers/model";

export const unpressed = (app: Pick<InstalledApp, "fromLink"> | undefined): boolean => app?.fromLink === "new";

/** The person adds the app themselves, whatever brought it here first: no mark, as for any app they add. */
export const addedByPerson = (appId: string): Promise<void> => updateApp(appId, { fromLink: undefined, brought: undefined }, { notify: true, when: (app) => !!(app.fromLink || app.brought) });

/** The person pressed in Alto for the app: opened it from Alto's own pages, joined one of its files or accepted an invite to one. As good as a press in it. */
export const pressedInAlto = (appId: string): Promise<void> => updateApp(appId, { fromLink: "pressed" }, { when: unpressed });

/** When the person last clicked or typed in the shell's own page: that press is the shell's, though the browser counts it for every frame. */
let shellInput = -Infinity;
if (typeof window !== "undefined") {
  const heard = () => (shellInput = performance.now());
  for (const type of ["pointerdown", "pointerup", "touchend", "keydown"]) window.addEventListener(type, heard, { capture: true, passive: true });
}
/** How long a browser counts a press at most (transient activation), and a little more. */
const ACTIVATION_MS = 5_500;
const LOOK_MS = 150;

/** Whether `iframe` is the one frame of the page the person can see, so a press in a frame was in it. */
const alone = (iframe: HTMLIFrameElement) =>
  [...document.querySelectorAll("iframe")].filter((f) => f.offsetWidth > 0 && f.offsetHeight > 0 && !f.closest("[inert]") && f.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false).every((f) => f === iframe);

/**
 * Whether the person's last press was in `iframe`: the page has transient activation, no press of the shell's own can
 * be what gave it, and the frame has the focus. A frame can take the focus by itself, never the activation. On a touch
 * screen Safari gives a tapped frame no focus: with none in any frame, the press was in the only one there is to see.
 */
export function pressedIn(iframe: HTMLIFrameElement): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return (activation?.isActive ?? true) && performance.now() - shellInput > ACTIVATION_MS && (document.activeElement === iframe || (document.activeElement?.tagName !== "IFRAME" && alone(iframe)));
}

/** Whether this browser says of a message whether the person just pressed in the frame it is from. */
export const TELLS_PRESS = typeof MessageEvent !== "undefined" && "userActivation" in MessageEvent.prototype;
/** Longer than one press keeps a frame active in any browser: active for longer, the person pressed again. */
const ONE_PRESS_MS = 6000;

/** One press of the person's in an app's own frame. Two within ONE_PRESS_MS are one: a browser only says that there was one lately. */
export class Press {
  readonly began: number;
  /** When it still counted, last. */
  last: number;
  #spent = false;
  constructor(now: number) {
    this.began = this.last = now;
  }
  /**
   * Uses it up to open one app: true once, however many asked on it and however long that took. Signing counts by itself
   * (sign-words.ts): the same press may do both, as a Send that opens something does.
   */
  spend(): boolean {
    return !this.#spent && (this.#spent = true);
  }
}

/** The person's presses in one app's frame, from when it opened (framePresses). */
export interface FramePresses {
  /** Told of each message from the frame. */
  hear(event: MessageEvent): void;
  /** Once a press made just now would be known: at once where the browser says so itself, else after two looks. */
  settled(): Promise<void>;
  /** The press that still counts, to keep while what it asked for is made ready: none, there was none. */
  now(): Press | undefined;
  /** The last one, however long ago. */
  latest(): Press | undefined;
  stop(): void;
}

/**
 * The one place that says whether the person pressed in this very app, for what follows without another question. The
 * page's activation and the focus don't tell: a press in Alto (the one that opened the app) or in another app counts for
 * the whole page, and a frame can take the focus itself. So a press is known by the browser's own word: Alto's script in
 * the app's page posts alto:pressed with includeUserActivation on each press (workers/sandbox/src/inject.ts), and the
 * browser says of any message sent that way whether the person just pressed in the frame it is from. The page can repeat
 * it, never make it up. Windows of one app count as one, and a press in an app that a page has inside itself
 * (@alto-os/host) counts for that page too; one Alto shows over it (embeds.ts) is a frame beside it, and doesn't.
 *
 * Where the browser says nothing of the kind (Safari, Firefox): the frame is the only one to be seen, and no press was
 * counting at least once since it was, and since the last one in Alto. In doubt there was none.
 */
export function framePresses(iframe: HTMLIFrameElement): FramePresses {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  let press: Press | undefined;
  const pressed = () => {
    const now = performance.now();
    if (!press || now - press.began > ONE_PRESS_MS) press = new Press(now);
    else press.last = now;
  };
  /** When no press was counting, last; none since the frame is the only one. */
  let none = -Infinity;
  let seen = false;
  const timer = !TELLS_PRESS && activation && setInterval(() => {
    if (!alone(iframe)) none = -Infinity;
    // To be safe, not in the first seconds of Alto's page: it never heard a press from before it loaded.
    else if (!activation.isActive && performance.now() > ACTIVATION_MS) none = performance.now();
    // Seen twice, to be safe: by then Alto's own listener has heard a press that was in Alto.
    const maybe = activation.isActive && none > shellInput;
    if (maybe && seen) pressed();
    seen = maybe;
  }, LOOK_MS);
  return {
    // The word is from when the message was sent, and a page can hold its own up by flooding the shell: heard after the
    // press ran out, it would count as another. A press in the frame counts for this page too, and as long.
    hear: (event) => void (activation?.isActive && (event as MessageEvent & { userActivation?: { isActive: boolean } | null }).userActivation?.isActive === true && pressed()),
    settled: () => new Promise((resolve) => (timer ? void setTimeout(resolve, 2 * LOOK_MS + 50) : resolve())),
    now: () => (press && performance.now() - press.last <= ACTIVATION_MS ? press : undefined),
    latest: () => press,
    stop: () => clearInterval(timer || undefined),
  };
}

/** Settles at the person's next press in `iframe`: one from before this was asked doesn't count. Rejects with `signal`'s reason. */
export function nextPress(iframe: HTMLIFrameElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let fresh = false;
    const end = () => (clearInterval(timer), signal.removeEventListener("abort", gone));
    const gone = () => (end(), reject(signal.reason));
    const timer = setInterval(() => {
      if (!pressedIn(iframe)) fresh = true;
      else if (fresh) (end(), resolve());
    }, LOOK_MS);
    if (signal.aborted) gone();
    else signal.addEventListener("abort", gone);
  });
}

/**
 * Settles at the person's first press in `iframe`, which runs `app`, or in the app anywhere else (another tab, another
 * window), and keeps it. Rejects with `signal`'s reason.
 */
export function firstPress(iframe: HTMLIFrameElement, app: Pick<InstalledApp, "id">, signal: AbortSignal): Promise<void> {
  // Kept first: what waited reads the record.
  const here = nextPress(iframe, signal).then(() => updateApp(app.id, { fromLink: "pressed" }, { when: unpressed, notify: true }).catch(() => {}));
  const elsewhere = new Promise<void>((resolve) => {
    const look = () =>
      void getApp(app.id).then((now) => {
        if (now && !unpressed(now)) resolve();
      });
    const off = onAppsChanged(look);
    signal.addEventListener("abort", off);
    // Pressed since the caller read the record.
    look();
  });
  return Promise.race([here, elsewhere]);
}

/** The requests of an unpressed app's page that don't wait: it starts, reads its own files and signs its own calls. */
const PASSIVE = new Set([
  "alto:hello",
  "alto:removed-done",
  "alto:move-file",
  "alto:files-list",
  "alto:files-recent",
  "alto:check-update",
  "alto:dbat-broker",
  "alto:agents-unwatch",
  // Only from a press as it is, so none waits for one.
  "alto:sign-in",
  "alto:share-sheet",
  "alto:agents-show",
  "alto:drafts-open",
]);

/**
 * Whether a page's request waits for the first press. Its build is told at once, but for its server's calls when it
 * lists hosts; where its token comes from too, but for another host than this Alto's, whose token names the person as
 * that host knows them. `file`: the frame's own, which a request that names none means.
 */
export function waitsForPress(app: Pick<InstalledApp, "network">, msg: { type: string; to?: unknown }, file: string | undefined): boolean {
  const to = msg.to === undefined ? file : msg.to;
  if (msg.type === "alto:dbat-broker" && (parseLiveWorkerId(to)?.host ?? CLOUD) !== CLOUD) return true;
  if (msg.type === "alto:dbat-build") return msg.to === "server" && !!app.network?.length;
  return !PASSIVE.has(msg.type);
}
