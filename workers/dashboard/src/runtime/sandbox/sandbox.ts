import { frameVisibility } from "./frame-visibility";
import { drawn, drawsWith, leavesKeyboard, NOT_DRAWN, NOT_IN_PICTURE, PICTURE_ALLOW, PICTURE_FLAGS } from "./picture";
import { openSettings } from "../../shell/settings/open";
import { getApp, noteShown, onAppsChanged, sandboxTrust, updateApp, type InstalledApp, type VerifiedSummary } from "../../lib/apps";
import { authorLine } from "../../lib/publisher";
import { asTrust, canOpenCached, PUBLISHER_REQUIRED, type Trust } from "../../../../../packages/app-bundle/src/swbn/identity";
import { backendApp, serveBackend, tellAgreed, uploadedBuild, warmBackend } from "../../lib/backend";
import { appHash, isHosted, readHosted, saveHosted, takeRead } from "../../lib/hosted";
import { checkLoadedBuild } from "./loaded-build";
import { hex, sha256, sha256Hex } from "../../../../../packages/app-bundle/src/swbn/digest";
import { accountNow, CloudError, loadAccount, onAccount, onSignIn, resolvePath, signInPage } from "../../lib/cloud";
import { fileHost } from "../../../../../packages/sdk/src/dbat.ts";
import { cleanText } from "../../lib/shown-name";
import { CLOUD, parseLiveWorkerId, type Role } from "../../lib/live-workers/model";
import { cloudWord, liveWorkerHost } from "../live-workers/hosts";
import { fileAppErrorReport, fileAppPerfReport, fileShellCount, fileShellError, noLongerOpens, reportOpenRefusal } from "../../lib/error-filing";
import { getLiveFile, liveFilesOf, liveFileTitle, type LiveFile } from "../../lib/live-files";
import { beginsInPage, DEVICE, fileShown, findFile, hostLabel, keepsFilesOnHosts, makeBegun, moveToHost } from "../../lib/files";
import { findOwnFile } from "../../files/app-scope";
import { saveTab } from "../../files/drafts/drafts";
import { noHosts, sandboxed, sandboxFile } from "../../files/picker/picker";
import { liveFileToOpen, listedApp, PERMISSIONS } from "../../files/library";
import { ADD, openedOther, OTHER } from "../../apps/catalog/other-apps";
import { CHAT_ENTRY, isBrowseApp, isExploreApp } from "../../lib/public-apps";
import { watchAiGateway } from "../../account/roles-account";
import { giveTold } from "../../agents/assistant/told";
import { onStoreShown, toldTo } from "../../lib/store-shown";
import { watchInstalled } from "../../apps/install/app-install";
import { openApp } from "../../lib/files";
import { tellRefused } from "../../lib/guest";
import { DAY_OVER } from "../../../../../packages/protocol/src/guest-calls";
import { startWork } from "../../lib/work";
import { assistantNow, closeChat, toggleChat, type Front } from "../../agents/assistant/assistant";
import { appDids, watchAgents, type AgentsWatch } from "../../agents/sessions/agent-start";
import { modelAnswers } from "../../apps/drafts/draft-writes";
import { liveFileUrl } from "../../files/livefile/protocol";
import { serveLiveFile } from "../../files/livefile/serve";
import { logFromMessage, markRunning, pushLog } from "../../lib/logs";
import { appForLaunch, noteOpen, updateNow } from "../../apps/updates/updates";
import { whenQuiet } from "../../apps/updates/build-moves";
import { externalUrl, openPage } from "../../lib/external-link";
import { linkedPage } from "../../shell/shell-paths";
import { firstPress, framePresses, mayBePressed, type Press, pressedIn, pressedInAlto, TELLS_PRESS, unpressed, waitsForPress } from "../../lib/first-open";
import { keepOnBuild } from "./frame-build";
import { askDropChats, askLink, askMineChats, askReadChats, askStart } from "../../lib/press-question";
import { say } from "../../lib/say";
import { newTryFile, triedInCloud } from "../../lib/try-files";
import { alreadyOffered } from "../../apps/install/offered";
import { PRODUCT_NAME } from "../../name";
import { appVisible } from "../../lib/pwa";
import { PROVIDER_REFUSALS } from "../../../../cloud/integrations/connections/connections";
import { UNREACHABLE } from "../../lib/ai-budget";
import { whose } from "../permissions/grant-outbox";
import { askToConnect, askToRaiseLimit, askToSetUpAi, frameAllowFor, grantsOf, isCapability, isProvider, mayAsk, PROVIDERS, refreshAccountGrants, requestPermission, type Capability } from "../permissions/permissions";
import { declares, notDeclared, type Api } from "../../../../../packages/app-bundle/src/swbn/manifest";
import { CapabilityError } from "../capabilities/errors";
import { ADD_PAUSED, addCancelled, mayAct, mayAdd, RATE_LIMITED, isShellAction } from "../../shell/shell-actions";
import { ConnectionError, connectionCall, connectionList, loadCloudProvider, removeConnection, requestConnection } from "../../account/connections/connections-account";
import { askInstead } from "../../lib/ai-instead";
import { serveAi } from "../capabilities/ai";
import { identitySummary } from "../../../../../packages/app-bundle/src/swbn/verify";
import { onThemeChanged, theme } from "../../lib/theme";
import { checkHostedHead, watchKeys, createSandboxFrame, confirmTrust, directOpenUrl, type BootErrorData, type BootLoadedData, type SandboxFrameOptions } from "./sandbox-frame";
import type { StoreBoot } from "../../lib/store-boot";
import type { BlankError } from "../../../../sandbox/src/blank";
import { ask as askKept, askKey, keep, keepKey } from "../../platform/storage/kept";
import { bootTarget, runsOn } from "../../lib/origins";
import { SDK_REQUESTS, mustDeclare, READ_ONLY } from "./sdk-requests";
import { Signs, signWords } from "./sign-words";
import { serveEmbeds, type EmbeddedSelection, type EmbedOf, type EmbedShell } from "./embeds";
import { placeGoneIn } from "../../apps/updates/place-gone";
import { fileToEmbed } from "./embed-file";
import { addShellPart, askToLeave } from "../../lib/dbcr";
import { hostSignIn } from "./sign-in-start";
import { CHUNK_FAILED, waited } from "../../lib/stale-chunks";
import { takeOpenStart } from "../../lib/opening";
import { sandboxOrigin, NO_APP_HOST } from "./origin";
import { trackFrame } from "./erase";
import { openShare } from "../../files/sharing/open-share";
import { ownFile, told, cloudRequest } from "./sdk-handler";

/**
 * Whose an app's device key is here (kept.ts keepKey): the person signed in to Alto, "" on a shell with no one
 * signed in; null while the sign-in can't be read (the page then keeps its own and tells the shell nothing).
 */
async function keyOwner(): Promise<string | null> {
  const a = await loadAccount();
  if (a.status === "signed-in") return a.user.id;
  return a.status === "loading" || (a.status === "unavailable" && a.unreachable) ? null : "";
}

const NEEDS_GESTURE = "Settings opens only from the person's click or key press in the app, within a few seconds of it.";
const LINKS_QUIET = "Alto already asks the person about a link, or they said no twice in a row: it asks again a minute after that.";
const NEEDS_OPEN_GESTURE = "A web page opens only from the person's click or key press in the app, within a few seconds of it.";
const NEEDS_SIGN_IN_GESTURE = "Alto's sign-in opens only from the person's click or key press in the app, within a few seconds of it.";
const NEEDS_REDIRECT_GESTURE = "A sign-in takes the tab only from the person's click or key press in the app.";
/** How long after the person's click in the app its sign-in may still take the tab (sandbox's tappedAt). */
const TAP_MS = 2 * 60_000;

const NEEDS_SHARE_GESTURE = "The Share sheet opens only from the person's click or key press in the app, within a few seconds of it.";
const NEEDS_DRAFT_GESTURE = "alto.drafts.open shows a draft only from the person's click or key press in the app, within a few seconds of it.";
const NEEDS_SHOW_GESTURE = "alto.agents.show opens Agents only from the person's click or key press in the app, within a few seconds of it.";

/**
 * Whether the person just clicked or typed in `iframe`: this page has transient user activation (a click or key press
 * in a frame gives it to every frame above, for a few seconds) and the focus is in that frame, not elsewhere in the
 * shell; on a touch screen Safari moves no focus, and first-open.ts pressedIn tells. A browser without
 * navigator.userActivation goes by the focus alone.
 *
 * Good enough for what the person then sees and can refuse. A press in the shell counts too, once the frame has the
 * focus, and a frame can take that itself: what must follow a press in this very app goes by first-open.ts
 * framePresses.
 */
function clickedIn(iframe: HTMLIFrameElement): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return ((activation?.isActive ?? true) && document.activeElement === iframe) || pressedIn(iframe);
}

/** The most listeners alto.onInstalled keeps for one frame. */
const WATCHES_MAX = 8;

/** How long a draft made without an account may not answer before anything is said. */
const LATE_MS = 10_000;

/** True when the origin belongs to this app alone, so what it holds is ours. */
function isPrivateOrigin(origin: string, key: string) {
  return new URL(origin).hostname.split(".")[0] === key;
}

/** How an open reached the app. */
type OpenPath =
  | "direct" // iframe pointed straight at the app; no boot page
  | "boot-cached" // boot page, bundle already in the sandbox
  | "boot-transfer" // boot page, bundle sent over postMessage
  | "boot-range"; // boot page, signed bundle read from its URL (streamed when cold, by range for gaps)

export interface OpenTiming {
  ms: number;
  path: OpenPath;
}

export type LocationHandler = (path: string, step: { push: boolean; state: unknown; owned?: boolean; leaving: boolean; from?: [number, number]; by?: number }) => boolean | void;

interface LaunchHandlers {
  onError: (message: string, code?: string) => void;
  /** The app's own document has loaded; safe to show the frame. */
  onAppLoaded: (timing: OpenTiming) => void;
  /** The frame must be hidden again (a direct open fell back to booting). */
  onHide: () => void;
  /**
   * The app's page moved (load, pushState, hash change). `step`: a step the shell takes into its own history, with the
   * page's history state, once the shell owns the page's history (alto:own-history). `owned`: whether the page says
   * the shell owns it now (undefined from an older sandbox). `leaving`: it goes to `path`, another page of the app's,
   * which reports next. `from`: how far the page it left was scrolled. `by`: the app's own history.go(by).
   * True when a step was added for it.
   */
  onLocation?: LocationHandler;
  /** The count the app wants on its tab (alto.setBadge), a whole number, 0 or more; 0 as each launch or reboot starts. */
  onBadge?: (count: number) => void;
  /** The app asked for a fresh launch (alto.restart()): a new frame, with the grants as they are now. */
  onRestart?: () => void;
  /** The sandbox verified the app's signature and identity. */
  onIdentity?: (identity: VerifiedSummary) => void;
  /**
   * What the app's backend calls found about the person's access to the file this frame runs: signed out, the
   * sign-in not readable just now, not a member of its LiveWorker, or (null) an answer that clears what the last one
   * found. A refusal from another LiveWorker than the file's says nothing about the file. `unread`: the file never
   * opened here, and won't as things are, so whatever the app draws isn't it. `start`: starts an app a link brought, for the person's press in Alto (needs-start).
   */
  onAccess?: (problem: AccessProblem | null, unread: boolean, start: () => Promise<void>) => void;
  /**
   * The frame is shown outside a tab (Developer's preview): a file of its own the app opens or makes
   * (alto.files.open(address), newLiveFile(), openLiveFile()) comes here, by its live file's id, not to a tab.
   */
  onOpenFile?: (id: string) => void;
  /** What the app says is selected in it (alto.setSelection); null for nothing, and once its page goes. */
  onSelection?: (selection: EmbeddedSelection | null) => void;
  /**
   * The app has painted something; Explore, only once its list is drawn (it asks for the person's rows then), and false
   * when it stopped at an error of its own, with nothing left to see.
   */
  onDrawn?: (drawn: boolean) => void;
  /**
   * The app threw and its page stayed empty (workers/sandbox/src/blank.ts): the error, or null once the page shows
   * something after all. Never while the shell still owes the app an answer: it may be waiting for that.
   */
  onBlank?: (error: BlankError | null) => void;
  /** The frame is the assistant's, in its panel: its key was pressed there, which closes the panel. */
  onAssistantKey?: () => void;
}

/**
 * sign-in-required: signed out, and the app's server (its route handlers) answered so: it runs only signed in.
 * needs-account: signed out, and the app asked for a file, which it keeps in accounts alone (files.ts keepsFilesOnHosts).
 * needs-start: a link brought the app, and it asked for a file before the person's first press (first-open.ts).
 * missing: the file was deleted or never was there; no-answer: its host didn't answer. Both only of a file not read yet.
 */
export type AccessProblem = "signed-out" | "sign-in-required" | "unreachable" | "no-answer" | "not-member" | "missing" | "needs-account" | "needs-start";
/** What keeps a file not read yet from opening until something changes; the rest passes, and an app may show what it kept of the file meanwhile. */
const SHUT = new Set<AccessProblem | null>(["signed-out", "not-member", "missing"]);
/** What an app asks for a file with: alto.files.open() and create(), and alto.newLiveFile(). */
const WANTS_FILE = new Set(["alto:files-open", "alto:files-new", "alto:new-grain"]);

interface LaunchOptions {
  /**
   * The frame is covered while it loads, not hidden, so it paints (AppView's panes): it shows once its page has painted
   * and released its holds (alto.delayShow()). Otherwise at its page's load, as a hidden frame doesn't paint.
   */
  paints?: boolean;
  /** A first Store install can already have boot.html loading in this iframe. */
  early?: StoreBoot;
  /** Land on this path instead of the primary document. */
  startPath?: string;
  /** Remember what the sandbox holds (installed apps only). Default true. */
  persist?: boolean;
  /** Whoever opens it draws what needs-account and needs-start say over the frame, with their button. Without it neither is found while the app waits for its first press, and a browser that isn't sure of one keeps asking (askStarted). A file request refused as signed out finds needs-account either way. */
  covers?: boolean;
  /** The live file (file) this frame runs; the SDK reads it (alto.liveFile()). */
  liveFile?: LiveFile;
  /** The frame is a page another app shows (src/runtime/sandbox/embeds.ts): who, the selection there, and where its height goes. */
  embed?: EmbedOf;
  /** The frame only draws (picture.ts): whatever else its app asks for isn't there. */
  picture?: boolean;
  /** Nor does it keep the keyboard. */
  untouched?: boolean;
  /** The frame is the assistant's, in its panel: what it hears of what is in front (assistant.ts). No other frame has it. */
  front?: Front;
  /** Keeps the hosting tab awake while background work (AI stream, voice capture, prompts/pickers) runs. */
  hold?: () => () => void;
  /** Whether the person can see the frame now. Default: whenever the window shows. */
  looked?: () => boolean;
  /**
   * Settles once the person sees the frame: a frame that loads behind what shows (a hover or a press warming it up,
   * src/lib/opening.ts, or a tab launched in the background) puts no question to them till then (permission prompts,
   * and shell actions, shell-actions.ts: tabs, pickers, dialogs, sign-in, Alto's delete and fork questions), so pointing at an app never asks anything. Such a call waits;
   * one a grant already answers doesn't, but AI, the microphone and connections, which wait even where they are allowed. A frame stopped unseen ends the waits: each is refused ("closed"), so its
   * awake hold goes too. Default: seen.
   */
  seen?: Promise<void>;
}

/** Grace window after iframe removal so cross-process `pagehide` writes (`alto:backend`, `alto:live-file`) finish before ports close. */
const PAGEHIDE_FLUSH_MS = 1500;

/**
 * How a frame outside a tab's pane is doing: shown or not, or not opening and why. `placeGone`: it went with the caret or
 * the menu the person had in it, and a page of the app `name` comes next (the table in frame-focus.ts).
 */
type InBox = { loaded(on: boolean): void; fail(why: string): void; placeGone?(name: string): void };

/**
 * `app` in a frame of its own in `box`, with its grants, kept on its build: a page another app shows (`embed`), or with
 * none a file to use, which a permission it is given starts again (`restart`).
 */
function frameIn(
  box: HTMLElement,
  app: InstalledApp,
  embed: EmbedOf | undefined,
  on: InBox & { restart?(): void; key?(): void },
  { hold, ...opts }: Pick<LaunchOptions, "startPath" | "liveFile" | "hold" | "front" | "persist" | "picture" | "untouched">,
) {
  const { picture } = opts;
  const onAccess = picture || opts.front ? (_: AccessProblem | null, unread: boolean) => unread && on.fail("Alto can't open this file here.") : undefined;
  const handlers: LaunchHandlers = {
    onError: on.fail,
    onAppLoaded: () => on.loaded(true),
    onHide: () => on.loaded(false),
    onRestart: on.restart,
    onAssistantKey: on.key,
    onAccess,
  };
  return keepOnBuild(app, (target, grants, counted) => {
    const frame = document.createElement("iframe");
    frame.referrerPolicy = "no-referrer";
    frame.title = picture && opts.liveFile ? liveFileTitle(opts.liveFile, target) : target.name;
    if (picture) frame.tabIndex = -1;
    frame.allow = picture ? PICTURE_ALLOW : frameAllowFor(target.permissions, embed ? { ...grants, clipboard: undefined } : grants, target.apis);
    box.append(frame);
    const liveFile = opts.liveFile && { ...opts.liveFile, did: target.bundleId };
    try {
      return { frame, stop: launch(frame, target, handlers, { ...opts, liveFile, embed, hold: picture ? undefined : counted }) };
    } catch (error) {
      frame.remove();
      throw error;
    }
  }, { hold, gone: handlers.onHide, placeGone: on.placeGone, shows: !!picture, failed: (error) => on.fail(told(error).message) });
}

/** The live file `find` names, opened in `box` as its tab runs it, with the person's role: Browse's file to use or app to try, and the assistant's home file. */
async function openToUse(box: HTMLElement, find: () => Promise<LiveFile | undefined>, on: InBox & { key?(): void }, opts: Pick<LaunchOptions, "hold" | "front">): Promise<() => void> {
  let ended = false;
  let stop = () => {};
  const run = async () => {
    const liveFile = await find();
    const target = liveFile && (await appForLaunch(liveFile.app));
    if (!target) throw new CloudError("no-file", "That file is gone.");
    const restart = () => {
      stop();
      on.loaded(false);
      run().catch((e: unknown) => on.fail(told(e).message));
    };
    const end = await frameIn(box, target, undefined, { ...on, restart }, { ...opts, liveFile });
    if (ended) end();
    else stop = end;
  };
  await run();
  return () => {
    ended = true;
    stop();
  };
}

/** The assistant's panel (agents/assistant/AssistantPanel.tsx): the app's home file in `box`, found or made as opening the app does, hearing `front`. `on.file`: its live file; `on.key`: the assistant's key was pressed in it. Answers what takes it away. */
export async function showAssistant(box: HTMLElement, appId: string, front: Front, on: InBox & { file(id: string): void; key(): void }): Promise<() => void> {
  const id = await openApp(appId);
  if (!id) throw new CloudError("cancelled", "Nothing was opened.");
  on.file(id);
  return openToUse(box, () => getLiveFile(id), on, { hold: startWork, front });
}

/** A copy of the app `key` names (listedApp), here or not yet added (openedOther), to try, in `box`, on a file that is nobody's (picker.ts sandboxFile, try-files.ts): in Library, and in the panel beside Explore (apps/catalog/ExploreInfo.tsx). Answers what takes it away. */
export async function tryApp(box: HTMLElement, key: string, on: InBox, hold: LaunchOptions["hold"]): Promise<() => void> {
  const tried = key.startsWith(OTHER) ? await openedOther(key) : await listedApp(key);
  if (sandboxed(tried)) return openToUse(box, async () => sandboxFile(tried), on, { hold });
  if (!triedInCloud(tried)) throw new CloudError("unsupported", `${tried.name} has no copy to try.`);
  // They pressed Try a copy: as good as a press in it.
  await pressedInAlto(tried.id);
  const { file, end } = await newTryFile(tried);
  try {
    const stop = await openToUse(box, async () => file, on, { hold });
    return () => {
      stop();
      end();
    };
  } catch (e) {
    end();
    throw e;
  }
}

/** What Browse puts before a file's key, in place of an address, for the file to use and not only see. `opensHere` in alto.files.all() says this shell has it. */
const USE = "use:";
/** And before a file's key, for the file only to see, whatever its app says of other apps showing its files. `previews` in alto.files.all() says this shell has it. */
const SEE = "see:";
/** And before a file's key, for the file as SEE has it but as a picture of itself, for one of many small ones: a page drawn small, which no press reaches. `pictures` in alto.files.all() says this shell has it. */
const PICTURE = "pic:";
/** How many of those Browse shows at once beside its other pages, and how wide each one's page is before it is drawn as wide as its slot (px). */
const PICTURES = 24;
const PICTURE_WIDTH = 480;
/** How many of them start at once: each is an app starting, and the page under them stays quick. */
const PICTURES_STARTING = 4;
/** And before an app's key, for a copy of the app to try, on a file that is nobody's (picker.ts sandboxFile, try-files.ts). `sandbox` on an app in alto.files.all() says this shell has it. */
const TRY = "try:";

/**
 * How Alto shows another app's page in `app`'s frame (embeds.ts): an app installed here, launched in a frame of its
 * own with its grants, on the app's file the person opened last here (none: the page runs without one; never a new
 * one). A file (alto.embedFile) is the cloud's file at its address, for the person here (embed-file.ts), in the app
 * that opens it, as opening the address gets that app (ShareOpen's appForLink); it runs on this device's live file for
 * it, else on one made for this frame alone, kept nowhere: shown in another app, it isn't opened, so it isn't in Recent.
 * Browse alone opens one to use (USE), the file as its own tab runs it, with the person's role, to see (SEE), as Home shows one, small (PICTURE), or an app to try (TRY). Browse is Alto's own, by
 * its DID, as Home is, so it asks the file's app nothing and can't be the app whose trick a click is (embeds.ts).
 * A page that didn't show goes to `app`'s log.
 */
function embedShell(app: InstalledApp, hold?: () => () => void): EmbedShell<InstalledApp> {
  /** What `show` starts in `box`, which says it when the person's place in it is gone (place-gone.ts). */
  const shownIn = async <On extends Omit<InBox, "placeGone">>(box: HTMLElement, show: (on: On & InBox) => Promise<() => void>, on: On) => {
    const place = placeGoneIn(box);
    const stop = await show({ ...on, placeGone: place.gone });
    return () => {
      place.end();
      stop();
    };
  };
  return {
    ...(isBrowseApp(app.bundleId) && { most: 4 + PICTURES }),
    async find(did) {
      // By its DID, or one it moved from or is to move to (did-moves.ts): the page names the app as it knew it.
      const listed = (await (await import("../../lib/did-moves")).movedApp(did)).app;
      return (listed && (await appForLaunch(listed.id))) ?? null;
    },
    async mount(box, target, path, embed, on) {
      void noteShown(app.id, target.bundleId).catch(() => {});
      return shownIn(box, async (on) => frameIn(box, target, embed, on, { startPath: path, liveFile: (await liveFilesOf(target.id))[0], hold }), on);
    },
    async openFile(box, address, embed, on) {
      if (isBrowseApp(app.bundleId) && address.startsWith(USE)) {
        const id = await liveFileToOpen(address.slice(USE.length));
        return shownIn(box, (on) => openToUse(box, async () => (id === undefined ? undefined : getLiveFile(id)), on, { hold }), on);
      }
      if (isBrowseApp(app.bundleId) && address.startsWith(SEE)) {
        const f = await findFile(address.slice(SEE.length));
        if (!f) throw new CloudError("no-file", "That file is gone.");
        const { appId, liveFile } = fileShown(f);
        // Its app's icon stays, which Browse has under it.
        if (!drawn(f.app.bundleId)) return () => {};
        // The cloud holds a file of its own to reading. One on this device alone is its app's to write, so a press never reaches it.
        box.inert = !liveFile.actor;
        return showFileIn(box, appId, liveFile, on, true);
      }
      if (isBrowseApp(app.bundleId) && address.startsWith(PICTURE)) return pictureIn(box, address.slice(PICTURE.length), on);
      if (isBrowseApp(app.bundleId) && address.startsWith(TRY)) {
        return shownIn(box, (on) => tryApp(box, address.slice(TRY.length), on, hold), on);
      }
      const file = await fileToEmbed(address, {
        origin: location.origin,
        resolve: resolvePath,
        app: async (at) => {
          const { appForLink } = await import("../../pages/ShareOpen");
          const got = await appForLink(at.app, at.hash, address, alreadyOffered(at), true);
          return (await appForLaunch(got.id)) ?? null;
        },
      });
      if ("refused" in file) {
        on.refuse(file.refused);
        return () => {};
      }
      const target = file.app;
      void noteShown(app.id, target.bundleId).catch(() => {});
      const kept = (await liveFilesOf(target.id)).find((g) => g.actor === file.actor);
      const liveFile: LiveFile = kept ?? { id: crypto.randomUUID(), app: target.id, did: target.bundleId, kind: "cloud", actor: file.actor, from: "file", createdAt: Date.now() };
      return shownIn(box, (on) => frameIn(box, target, embed, on, { liveFile, hold }), on);
    },
    cleanText,
    report: (text) => pushLog(app.id, { level: "error", text, time: Date.now() }),
  };
}

let starting = 0;
const toStart: (() => void)[] = [];
const startNext = () => {
  while (starting < PICTURES_STARTING && toStart.length) toStart.shift()!();
};
/** Runs `start` in its turn, after this. `done`, once it has started or isn't wanted any more, lets the next one start. */
function inTurn(start: () => void): { done(): void } {
  let state: "waiting" | "starting" | "done" = "waiting";
  const go = () => {
    state = "starting";
    starting++;
    start();
  };
  toStart.push(go);
  queueMicrotask(startNext);
  return {
    done() {
      if (state === "starting") starting--;
      else if (state === "waiting") toStart.splice(toStart.indexOf(go), 1);
      state = "done";
      startNext();
    },
  };
}

/** The file with this key in `box`, small, as Home draws one as a widget. One that can't be shown leaves the slot as it is, with what Browse has there. */
function pictureIn(box: HTMLElement, key: string, on: { loaded(on: boolean): void }): () => void {
  const page = document.createElement("div");
  Object.assign(page.style, { width: `${PICTURE_WIDTH}px`, transformOrigin: "0 0", opacity: "0", transition: "opacity 300ms ease" });
  Object.assign(box.style, { overflow: "hidden", pointerEvents: "none", borderRadius: "10px 10px 0 0" });
  box.inert = true;
  box.append(page);
  const fit = () => {
    const k = box.clientWidth / PICTURE_WIDTH || 1;
    Object.assign(page.style, { height: `${box.clientHeight / k}px`, transform: `scale(${k})` });
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(box);
  fit();
  let failed = false;
  let gone = false;
  let stop: (() => void) | undefined;
  const say = (shown: boolean) => {
    if (gone) return;
    if (shown) turn.done();
    // One that failed can still draw its page, which says why in the app's place.
    on.loaded(shown && !failed);
    page.style.opacity = shown && !failed ? "1" : "0";
  };
  const fail = () => ((failed = true), turn.done(), say(false));
  const start = async () => {
    const f = await findFile(key);
    if (gone) return;
    if (!f) return fail();
    const { appId, liveFile } = fileShown(f);
    const off = await showFileIn(page, appId, liveFile, { loaded: say, fail });
    if (gone) off();
    else stop = off;
  };
  // One that says nothing for long doesn't hold up the rest.
  let late: ReturnType<typeof setTimeout> | undefined;
  const turn = inTurn(() => {
    late = setTimeout(() => turn.done(), 8000);
    void start().catch(fail);
  });
  return () => {
    gone = true;
    clearTimeout(late);
    turn.done();
    sizes.disconnect();
    stop?.();
  };
}

/**
 * A file on Home, itself (a file shown as a widget, files/browser/FileWidgets.tsx), or in Browse to see: the file in its own app, in a frame of
 * its own in `box`, run as a file another app shows is (embedShell's openFile): read-only whoever's it is, never moved
 * to a host, and without the clipboard. Both are Alto's own pages, so it asks the file's app nothing: alto.embeddableFiles
 * is an app's say over what other apps show. `liveFile`: this device's live file for it, or one made for this frame
 * alone, kept nowhere, so showing a file doesn't open it. It only draws (picture.ts). `reads`: the person may press and
 * scroll in it (Info), so `box` is as its caller sets it. Answers what takes the frame away.
 */
export async function showFileIn(box: HTMLElement, appId: string, liveFile: LiveFile, on: { loaded(on: boolean): void; fail(why: string): void }, reads = false): Promise<() => void> {
  const app = await appForLaunch(appId);
  if (!app) {
    on.fail("Its app is gone.");
    return () => {};
  }
  if (!drawn(app.bundleId)) {
    on.fail(NOT_DRAWN);
    return () => {};
  }
  const embed: EmbedOf = { by: { did: `did:web:${location.hostname}`, name: PRODUCT_NAME }, selection: { get: () => null, subscribe: () => () => {} }, onSize: () => {}, role: "viewer" };
  if (reads) return frameIn(box, app, embed, on, { liveFile, persist: false, picture: true });
  // No press is meant for it, nor a key.
  box.inert = true;
  return frameIn(box, app, embed, on, { liveFile, persist: false, picture: true, untouched: true });
}

/**
 * Opens the app in `iframe`.
 *
 * If the app's private sandbox origin already holds this exact bundle, the
 * iframe goes straight to the app's URL and the service worker serves it.
 * Otherwise it loads the boot page, which skips the bundle transfer when the
 * stored hash matches. Either way the frame stays hidden until the app shows:
 * at its first paint after DOMContentLoaded (with `paints`, a pane), else once
 * its document has loaded. Returns a cleanup function.
 */
/** How often an app's badge changes on its tab at most (alto.setBadge). */
const BADGE_MS = 250;

/** The moves to a gone build's newest going on now (launch's moveOn), by app and build. */
const movesGoing = new Map<string, Promise<boolean>>();

export function launch(
  iframe: HTMLIFrameElement,
  app: InstalledApp,
  { onError: shown, onAppLoaded, onHide, onLocation, onBadge, onRestart, onIdentity, onAccess, onOpenFile, onSelection, onDrawn, onBlank, onAssistantKey }: LaunchHandlers,
  { startPath, persist = true, covers = false, liveFile, embed, picture = false, untouched = false, front, early, paints = false, hold, looked = () => document.visibilityState === "visible", seen: shows = Promise.resolve() }: LaunchOptions = {},
): () => void {
  // Settles once the person sees the frame (LaunchOptions.seen); stopped unseen, it is refused, ending every wait on it.
  let unseen = (_: Error) => {};
  const seen = new Promise<void>((resolve, reject) => {
    unseen = reject;
    void shows.then(resolve);
  });
  seen.catch(() => {});
  const abort = new AbortController();
  // An app a link brought waits for the person's first press in it for whatever needs one (first-open.ts).
  const waiting = unpressed(app);
  /** The person's presses in this app. */
  const presses = framePresses(iframe);
  /** Ends the wait on the person's yes to Alto, also where it can't be kept. */
  let saidYes = () => {};
  const pressed = waiting ? Promise.race([firstPress(presses, app, abort.signal), new Promise<void>((done) => (saidYes = done))]) : Promise.resolve();
  pressed.catch(() => {});
  /**
   * The one way to wait for that press. In a browser that doesn't say where a press was, one here may not be sure (another
   * app is in sight too): then Alto asks, so that no wait is without an end the person can see. After a no, a press asks
   * again a minute later at the earliest.
   */
  const started = (): Promise<void> => {
    if (waiting && !TELLS_PRESS && !settled && !disposed) unsure ??= setInterval(askStarted, 500);
    return pressed;
  };
  let unsure: ReturnType<typeof setInterval> | undefined;
  let quietUntil = 0;
  let settled = false;
  /** When the frame's page last told of a press (alto:pressed). It may make that up, so it leads to a question at most. */
  let toldAt = -Infinity;
  void pressed.then(() => ((settled = true), clearInterval(unsure)), () => {});
  /** The person said in Alto that the app may start: over its page (AppView) or to Alto's question. It starts also where that can't be kept. */
  const startNow = async () => {
    await pressedInAlto(app.id, true).catch(() => say(`${app.name} started, but Alto couldn't keep that on this device. It asks again the next time you open it.`, true));
    saidYes();
  };
  const askStarted = () => {
    // It is said over the page already (covers), and no press reaches it there.
    if (picture || problem === "needs-start" || problem === "needs-account") return;
    if (performance.now() < quietUntil || !(pressedIn(iframe) || mayBePressed(toldAt))) return;
    quietUntil = Infinity;
    void presses.settled()
      .then(() => showing(async () => {
        // Pressed here for sure, started elsewhere or closed meanwhile.
        const now = await getApp(app.id);
        if (disposed || settled || presses.latest() || !unpressed(now) || !(await askStart(app.id))) return;
        await startNow();
      }))
      .catch(() => {})
      .finally(() => (quietUntil = performance.now() + 60_000));
  };
  let stopMove: (() => void) | undefined;
  // A press in a file someone shared with the person is their yes to its app knowing who they are, as Join is: a sure
  // one, so with none it isn't told.
  const file = app.fromLink && !embed && parseLiveWorkerId(liveFile?.actor)?.host === CLOUD ? liveFile!.actor : undefined;
  if (file) void presses.next(abort.signal).then(() => currentApp()).then((a) => tellAgreed(backendApp(a), file)).catch(() => {});
  // Its hosts are allowed from then on, for a page that was told its build before.
  if (waiting && app.network?.length) void pressed.then(() => currentApp()).then((a) => uploadedBuild(backendApp(a))).catch(() => {});
  // A file on this device it began on moves to the person's host after that, as a first open's does before the page
  // loads. The frame starts again on it, so only where nobody sees: once its pane or the window is out of sight and
  // nothing in it waits to be saved. Else the next open moves it (alto:hello), or Share, which needs it there. One that
  // began in its page is made in it, with no new start (files.ts makeBegun).
  const local = !embed && app.movesIn && liveFile?.kind === "local" && !liveFile.live && !(liveFile.unmade && beginsInPage(app)) ? liveFile.id : undefined;
  const moveIn = async (): Promise<string | undefined> => {
    if (!local || !onRestart || disposed) return undefined;
    const [a, file] = await Promise.all([currentApp(), getLiveFile(local)]);
    const actor = file?.kind === "local" ? await moveToHost(a, local) : file?.actor;
    if (actor && !disposed) onRestart();
    return actor;
  };
  if (waiting && local) {
    void pressed.then(() => {
      if (!disposed) stopMove = whenQuiet({ frames: () => [iframe], working: () => capPorts.size > 0 || looked(), looked, move: () => void moveIn().catch(() => {}) });
    }, () => {});
  }
  /**
   * Runs `act`, which puts something of the shell's before the person (a dialog, a sheet, a tab, its words) for this
   * app: once they see the frame, and within the app's limit (shell-actions.ts). Every message that does so goes through
   * here, or, where it needs the person's press in the frame, through refusal below: nothing else asks mayAct.
   */
  const showing = async <T>(act: () => T | Promise<T>): Promise<T> => {
    await seen;
    if (!mayAct(app.id)) throw new CloudError("rate-limited", RATE_LIMITED);
    return act();
  };
  /** Why what the app asks for isn't opened now: no press of the person's in its frame (`needs` says so), or over its limit. Synchronous, so the press still counts for the browser. */
  const refusal = (pressed: boolean, needs: string): { error: string; message: string } | undefined =>
    !pressed ? { error: "needs-user-gesture", message: needs } : !mayAct(app.id) ? { error: "rate-limited", message: RATE_LIMITED } : undefined;
  /** Whether the person sees the frame, once they do; false when it stopped before. */
  const shownYet = () => seen.then(() => true, () => false);
  // requestPermission, but a question waits till the person sees the frame (seen); an answer they gave doesn't.
  const ask = async (a: InstalledApp, cap: Capability) => {
    if (!(await grantsOf(a.bundleId))[cap] && !(await shownYet())) return false;
    return requestPermission(a, cap);
  };
  // Every way this frame can't open the app is a refusal the person didn't choose: shown, and filed under the app.
  const onError = (message: string, code?: string) => {
    reportOpenRefusal(app, code, message, liveFile?.actor);
    shown(message, code);
  };
  // Set once the app is placed (src/lib/origins.ts): an app still on an old label is put on its origin first, where it
  // starts fresh. Until then no message is the app's.
  let origin = "";
  // The frame's alto.agents.watch: its sessions, posted to it alone as they change, until it stops watching or closes.
  let unwatchAgents: (() => void) | undefined;
  const agentsWatch: AgentsWatch = {
    watch: (file, first) => {
      unwatchAgents?.();
      unwatchAgents = watchAgents(file, first, (sessions) => frame.post({ type: "alto:agents", sessions }));
    },
    unwatch: () => {
      unwatchAgents?.();
      unwatchAgents = undefined;
    },
  };
  const start = takeOpenStart();
  let disposed = false;
  let path: OpenPath = "boot-cached";
  let hash = app.hash;
  // The build this frame runs is gone from its host (its feed keeps only its newest builds): the app moves to the
  // feed's newest whatever its update setting (an app set to ask or off kept a build that no longer exists, so there is
  // nothing left to ask: its setting holds for the next update), with every check an update makes (updates.ts
  // updateNow), and its frame relaunches there. One move per build: a build moved to that is gone too, or a feed with
  // nothing newer, shows the error instead of booting again. True once it moved.
  const moves = new Map<string | undefined, Promise<boolean>>();
  const moveOn = () => {
    const from = app.bundleHash;
    let move = moves.get(from);
    if (!move) {
      // Frames of one app that find its build gone at once (two of its files) share one move: a second ask would be
      // within updateNow's wait, answer none, and fail its frame.
      const key = `${app.id} ${from}`;
      move = movesGoing.get(key);
      if (!move) {
        move = isHosted(app) && !app.followsUrl ? updateNow(app.id).then(async (r) => r.status === "updated" && (await getApp(app.id))?.bundleHash !== from, () => false) : Promise.resolve(false);
        movesGoing.set(key, move);
        void move.finally(() => movesGoing.delete(key));
      }
      moves.set(from, move);
    }
    return move;
  };
  // Data ports (`alto:backend`, `alto:live-file`) drain briefly on unmount so cross-process `pagehide` flushes complete;
  // capability ports (`alto:ai`, `alto:voice`) stop immediately.
  const dataPorts: (() => void)[] = [];
  // A call leaves the set when it ends (`ended`), so a tab kept open doesn't keep every past call.
  const capPorts = new Set<() => void>();
  const capPort = (serve: (ended: () => void) => () => void) => {
    const stop = serve(() => capPorts.delete(stop));
    capPorts.add(stop);
  };
  const stopCapPorts = () => {
    const all = [...capPorts];
    capPorts.clear();
    for (const close of all) close();
  };
  // What the backend calls last found about the person's access (onAccess).
  let problem: AccessProblem | null = null;
  // Whether the frame's file has answered it.
  let read = false;
  const unread = () => !read && !!liveFile?.actor && SHUT.has(problem);
  const found = (next: AccessProblem | null) => {
    if (next === problem) return;
    problem = next;
    onAccess?.(next, unread(), startNow);
  };
  // Until its first press an app a link brought gets no file, and most draw nothing before they have one: a blank page gives
  // the person nothing to press, so Alto says over it what it waits for. `making`: it makes the file itself, with no dialog.
  const wantsFile = async (making = false) => {
    if (!covers || !waiting || settled || liveFile?.actor || liveFile?.actors || liveFile?.live) return;
    const none = await noHosts();
    if (!settled && !disposed) found(none && (making || keepsFilesOnHosts(app)) ? "needs-account" : "needs-start");
  };
  void pressed.then(() => problem === "needs-start" && found(null), () => {});
  // Signed in since, from another tab: signed out is over, though the app may make no call whose answer says so.
  let signedIn = accountNow().status === "signed-in";
  const offAccount = onAccount(() => {
    const was = signedIn;
    signedIn = accountNow().status === "signed-in";
    if (!signedIn || was) return;
    // The app gave up on a file it couldn't read: it starts over.
    if (problem === "signed-out" && unread()) onRestart?.();
    else if (problem === "signed-out" || problem === "sign-in-required") found(null);
  });
  let late: ReturnType<typeof setTimeout> | undefined;
  // What the app keeps here for the person alone follows (alto-ui/own-kept), in no SDK type. A frame that has no address
  // yet hears nothing: its app asks who it is as it opens.
  const offSignIn = onSignIn((now) => frame.post({ type: `alto:${now}` }));
  // The person's role in each LiveWorker this frame's calls reached, as the last answer said (null: not on it). The
  // first role heard is no change; a role after none (granted) is, and so is none after anything.
  const roles = new Map<string, Role | null>();
  const heard = (liveWorker: string, heardRole: Role | null) => {
    // A file another app shows hears itself a viewer at most, as its host caps its calls (embed.role).
    const role = heardRole && embed?.role ? "viewer" : heardRole;
    const was = roles.get(liveWorker);
    roles.set(liveWorker, role);
    if (role !== was && (role === null || was !== undefined)) frame.post({ type: "alto:access", actor: liveWorker, role });
  };
  let latest: Promise<InstalledApp> | undefined;
  const currentApp = () => (latest ??= getApp(app.id).then((a) => a ?? app));
  const offApps = onAppsChanged(() => (latest = undefined));
  /** Keeps what this frame's open found of its app, and reads the app again: Alto's questions say who it is by (publisher.ts), as checked now. */
  const saveApp = async (...write: Parameters<typeof updateApp>) => {
    await updateApp(...write);
    latest = undefined;
  };

  // The app's badge: its last count within BADGE_MS goes on, so an app that sets it in a loop redraws nothing more often.
  let badge = 0;
  let badgeTimer: ReturnType<typeof setTimeout> | undefined;
  const clearBadge = () => {
    clearTimeout(badgeTimer);
    badgeTimer = undefined;
    onBadge?.(0);
  };
  clearBadge();
  const visibility = frameVisibility(paints, () => {
    const ms = Math.round(performance.now() - start);
    performance.measure("alto:open", { start, end: performance.now() });
    appVisible(app.bundleId);
    console.info(`[alto] ${app.name} ready in ${ms} ms (${path})`);
    onAppLoaded({ ms, path });
  }, onHide, onBlank);

  let verifyKeys = false;
  let bootKey: string | undefined;
  const keyed = () => (bootKey ? { key: bootKey } : {});
  // Every boot starts hidden: a reboot (a gone build, revoked keys, a direct open with nothing stored) hides a frame
  // that showed.
  const boot = (recheck = false, bootUrl?: string) => {
    clearBadge();
    visibility.reset();
    verifyKeys = recheck;
    frame.clear();
    path = "boot-cached";
    if (bootUrl) {
      frame.openBoot(bootUrl);
      return;
    }
    // Resolves the app's placed origin and copy key for salted origins (src/lib/origins.ts).
    void bootTarget(app).then(
      ({ url, key }) => {
        if (disposed) return;
        bootKey = key;
        frame.openBoot(url);
      },
      (error: unknown) => onError(error instanceof Error ? error.message : String(error)),
    );
  };

  // The pages of other apps this frame shows (src/runtime/sandbox/embeds.ts), from its first alto:embed; none for a shown page.
  let embeds: ReturnType<typeof serveEmbeds> | undefined;
  // A shown page hears the selection of the app that shows it as it changes.
  const offSelection = embed?.selection.subscribe(() => frame.post({ type: "alto:selection", selection: embed.selection.get() }));

  // The assistant's page asked for what is in front (alto.onAssistantContext, alto.onSelection): it hears each change of
  // either from then on.
  let offFront: (() => void) | undefined;
  /** Chat asked whether an app holds the AI gateway role. */
  let offGateway: (() => void) | undefined;
  /** Chat's page takes what the person said to it elsewhere in Alto. */
  let said: ReturnType<typeof giveTold> | undefined;
  /** alto.onInstalled's listeners in this frame, by the ids the page gave them. */
  const watches = new Map<string, () => void>();
  let sent: string[] = [];
  const tellFront = () => {
    const { context, selection } = front!.get();
    const now = [JSON.stringify(context), JSON.stringify(selection)];
    if (now[0] !== sent[0]) frame.post({ type: "alto:assistant-context", context });
    if (now[1] !== sent[1]) frame.post({ type: "alto:selection", selection });
    sent = now;
  };

  /** The app went back or forward by itself (alto:location `by`), with no press since its last step. */
  let wentAlone = false;
  /** The boot page's alto:ready: what it should load. */
  let bootGen = 0;
  const answerReady = async (gen: number) => {
    hash ??= await sha256Hex(app.bundle);
    if (disposed || gen !== bootGen) return;
    if (app.remote) {
      // An app from a URL: the boot page checks the origin is its URL's.
      frame.post({ type: "alto:remote", url: app.remote.url, start: app.remote.start, path: startPath });
    } else if (app.bundleUrl) {
      // An app its host serves (src/lib/hosted.ts): the boot page reads its head (streamed when cold), checks it like an install,
      // and the service worker streams and serves the rest. Pinned to its build (`hash`) unless it follows its URL.
      path = "boot-range";
      const pin = !app.followsUrl && app.bundleHash ? { hash: app.bundleHash } : {};
      frame.post({
        type: "alto:load-range",
        url: app.bundleUrl,
        did: app.bundleId,
        ...pin,
        ...(pin.hash && { parts: takeRead(pin.hash) }),
        ...keyed(),
        path: startPath,
        ...(verifyKeys ? { recheck: true } : {}),
        trust: sandboxTrust(app),
      });
    } else {
      // `bundleHash` pins the build: `hash` is only the label the origin keeps it under, which the app's code can write.
      const bundleHash = await appHash(app);
      if (disposed || gen !== bootGen) return;
      frame.post({ type: "alto:open", hash, bundleHash, ...keyed(), path: startPath, ...(verifyKeys ? { recheck: true } : {}), trust: sandboxTrust(app) });
    }
  };

  let stopChecking: (() => void) | undefined;
  const observe = (trust: Trust | undefined, build: string | undefined) => {
    stopChecking?.();
    stopChecking = watchKeys(trust, (next, revoked) => {
      app = { ...app, trust: next };
      const checkedAt = trust?.identity?.verifiedAt;
      if (persist) void saveApp(app.id, { trust: next, ...(revoked && { sandbox: undefined }) }, {
        when: (saved) => saved.hash === build && saved.bundleId === app.bundleId && saved.trust?.identity?.verifiedAt === checkedAt,
      });
      trust = next;
      if (!revoked) return;
      frame.clear("about:blank");
      stopCapPorts();
      for (const close of dataPorts.splice(0)) close();
      boot(true);
    });
  };

  /**
   * The boot page's alto:loaded. Its origin is the app's, whose code can answer in its place (AUI-888): another window
   * of the app's origin can script a fresh boot page, and the origin's records are the app's to write. So the shell
   * keeps nothing the answer says: the build must be the one the shell holds (or, for a bundle that follows its URL,
   * the one the shell reads there itself), and the identity is the shell's own read of the DID (confirmTrust). An
   * answer naming another build is a failed boot: the frame goes.
   */
  const handleBootLoaded = (data: BootLoadedData) => {
    bootGen++;
    verifyKeys = false;
    const loadedApp = app;
    const kept = app.trust;
    // The build the shell asked for: its own hash of what it holds (answerReady), or the one its host was read as.
    const expected = hash ?? app.hash;
    // Not shown until the build checks out (reveal waits on it; no message of the app's ends it). A boot begun since
    // answers for itself.
    const gen = bootGen;
    visibility.checking();
    void (async () => {
      const bundleHash = loadedApp.remote ? loadedApp.hash : await appHash(loadedApp).catch(() => undefined);
      const url = loadedApp.followsUrl ? loadedApp.bundleUrl : undefined;
      const check = await checkLoadedBuild(data, { hash: expected, bundleHash }, url ? {
        did: loadedApp.bundleId,
        // Its keys as its DID lists them now, so the publisher's new key goes through.
        read: async () => {
          const read = await readHosted(url, loadedApp.bundleId);
          return { ...read, rangeHash: `range:${hex(await sha256(read.head.block))}` };
        },
      } : undefined).catch((error: unknown) => ({ status: "unconfirmed" as const, error }));
      if (disposed || gen !== bootGen) return;
      if (check.status === "mismatch") return refuseBuild();
      visibility.checked();
      // Couldn't read the app's URL to confirm a move: it runs, and its records stay on the build they pin, which the
      // next open checks again.
      if (check.status === "unconfirmed") {
        // Watched for revoked keys all the same, by the trust it has.
        observe(app.trust, expected);
        pushLog(app.id, { level: "warn", text: `${app.name} couldn't be checked against ${url ? new URL(url).host : "its URL"}: it opens as loaded, and is checked again next time.`, time: Date.now() });
        return;
      }
      if (check.read && persist) await saveHosted(check.read, loadedApp.source ?? { kind: "url", value: url! }, { followsUrl: true });
      const trust = await confirmTrust(loadedApp.bundleId, (await getApp(loadedApp.id))?.trust ?? kept, asTrust(data.trust));
      if (disposed) return;
      const identity = trust?.identity ? (identitySummary(trust.identity) as VerifiedSummary) : undefined;
      if (identity) onIdentity?.(identity);
      if (trust) app = { ...app, trust };
      observe(trust, check.hash);
      if (!persist || !data.primaryPath) return;
      await saveApp(loadedApp.id, {
        hash: check.hash,
        problem: undefined,
        sandbox: {
          origin,
          hash: check.hash,
          primaryPath: data.primaryPath,
          identity,
          ...(check.bundleHash ? { bundleHash: check.bundleHash } : {}),
        },
        ...(trust ? { trust } : {}),
        // Another tab may have updated the app since this frame began to load.
      }, { when: (saved) => saved.hash === loadedApp.hash || saved.hash === check.hash });
    })();
  };

  /** The boot page opened another build than the shell runs: the frame goes, as for a boot that failed. */
  const refuseBuild = () => {
    clearBadge();
    frame.clear("about:blank");
    stopCapPorts();
    for (const close of dataPorts.splice(0)) close();
    const problem = `${app.name} opened a different build from the one installed. Open it again to reinstall it.`;
    pushLog(app.id, { level: "error", text: problem, time: Date.now() });
    if (persist) void updateApp(app.id, { problem, sandbox: undefined }, { when: (saved) => saved.hash === app.hash });
    onError(problem, "mismatch");
    visibility.failed();
  };

  const handleBootError = async (data: BootErrorData) => {
    bootGen++;
    // A stale boot page's refusal never gets here: the frame opens it once more (sandbox-frame.ts staleBootPage).
    let moved = false;
    const code = data.code;
    // Gone from its host, or below the floor its publisher's DID document sets now (boot.ts keepFloor): its newest build.
    // One that doesn't move shows AppView's TooOld, whose Update asks again.
    if (code === "gone" || code === "below-floor") {
      // Off the boot page first: the relaunch on the new build sets the same URL, which wouldn't load it again.
      frame.clear("about:blank");
      moved = await moveOn();
    }
    if (disposed) return;
    // Moved: no error, the frame stays on its loading state and boots the new build (a shell that relaunches on the
    // change, like AppView, may get there first and dispose this).
    const next = moved ? await getApp(app.id) : undefined;
    if (disposed) return;
    if (next) {
      app = next;
      hash = next.hash;
      boot();
      return;
    }
    // Only text: whatever else a message carries never reaches the page as it is.
    let problem = data.message || "Unknown error";
    // An app read from its URL that couldn't be read (no code: boot.ts fail) and that this device has no copy
    // of yet: say so plainly, offline above all.
    if (app.bundleUrl && code === undefined) {
      const host = new URL(app.bundleUrl).host;
      problem = navigator.onLine
        ? `${app.name} loads from ${host}, which can't be read right now. Try again in a moment. (${problem})`
        : `You're offline. ${app.name} loads from ${host}, and opens offline only once it has run on this device.`;
    }
    pushLog(app.id, { level: "error", text: problem, time: Date.now() });
    // App info shows what's kept: for an app that can no longer open, the words the person gets, not the check's.
    const shownProblem = noLongerOpens(code) ? `${app.name} can no longer open.` : code === "below-floor" ? `This version of ${app.name} is too old to open.` : problem;
    if (persist) void updateApp(app.id, { problem: shownProblem, sandbox: undefined }, { when: (saved) => saved.hash === app.hash });
    onError(problem, code);
    visibility.failed();
  };

  /**
   * When the person last clicked or typed in this app, as the shell sees it, a few times a second, for an app that may
   * sign in. A sign-in's redirect may come later than the click's few seconds: the host's start is a round trip, and its
   * token may wait for the Allow sheet, whose tap moves the focus away. It counts within TAP_MS, once.
   */
  let tappedAt = 0;
  let keyCounted = false;
  /** The page told of a press since it last had another app's info shown beside it (alto:store-show). */
  let maySwap = false;
  /**
   * Counts, once a launch, whether the app's page sends the browser's word with its keys (inject.ts): one served by an
   * older service worker doesn't. For when Alto may ask for that word.
   */
  const countKey = (event: MessageEvent) => {
    if (!TELLS_PRESS || keyCounted) return;
    keyCounted = true;
    fileShellCount((event as MessageEvent & { userActivation?: unknown }).userActivation ? "app-key/told" : "app-key/old", 1);
  };
  /** Until when no link is asked about: while "Open this link?" is up, and for a minute after the second no in a row. */
  let linksQuiet = 0;
  let linkNos = 0;
  /** Chat's calls about the person's old conversations (old-chats.ts), in this launch. */
  let chatsCall: ReturnType<typeof import("../../lib/old-chats").oldChats> | undefined;
  const tapWatch = declares(app.apis, "sign-in") ? setInterval(() => clickedIn(iframe) && (tappedAt = Date.now()), 250) : undefined;
  /** What may be signed of their words in it (sign-words.ts). */
  const signs = declares(app.apis, "agents") && !embed ? new Signs() : undefined;
  const onMessage = async (type: string, data: Record<string, unknown>, event: MessageEvent, post: (msg: unknown, transfer?: Transferable[]) => void): Promise<void> => {
    if (picture && !drawsWith(type, data, event.ports, post)) return;
    presses.hear(event);
    post = visibility.track(data.id, post);
    if (type === "alto:pressed") {
      toldAt = performance.now();
      maySwap = true;
    }
    if (SDK_REQUESTS.has(type)) {
      // The @alto-os/sdk SDK in the frame (packages/sdk). Answers go
      // to this app's own origin only.
      const msg = event.data as { type: string; id?: unknown } & Record<string, unknown>;
      const reply = (body: Record<string, unknown>) =>
        post({ type: `${msg.type}:reply`, id: typeof msg.id === "string" ? msg.id : "", ...body });
      if (msg.type === "alto:store-rows" && isExploreApp(app.bundleId)) {
        onDrawn?.(true);
        // A page that just loaded beside a panel that is open.
        heardShown = undefined;
        if (!embed) tellShown();
      }
      // The Share sheet, like Settings, opens only from the person's click or key press in the app.
      if (msg.type === "alto:share-sheet" && !clickedIn(iframe)) {
        pushLog(app.id, { level: "warn", text: `alto.share() was refused: ${NEEDS_SHARE_GESTURE}`, time: Date.now() });
        reply({ error: "needs-user-gesture", message: NEEDS_SHARE_GESTURE });
        return;
      }
      // So does the sign-in, which takes the whole tab.
      if (msg.type === "alto:sign-in" && !clickedIn(iframe)) {
        reply({ error: "needs-user-gesture", message: NEEDS_SIGN_IN_GESTURE });
        return;
      }
      // So does an agent session's page in Agents, which takes the person away from the app.
      if (msg.type === "alto:agents-show" && !clickedIn(iframe)) {
        reply({ error: "needs-user-gesture", message: NEEDS_SHOW_GESTURE });
        return;
      }
      // And an app's info beside Explore, one for each press.
      const panel = maySwap;
      if (msg.type === "alto:store-show") maySwap = false;
      if (msg.type === "alto:store-show" && (embed || !panel || !clickedIn(iframe))) return reply({ error: "needs-user-gesture", message: "Alto shows an app's info only from the person's press." });
      // The person's words, signed for the file they are in: the one the app names, of its own, else the one it runs.
      if (msg.type === "alto:sign") {
        if (embed) return reply({ error: "read-only", message: READ_ONLY });
        if (!signs) return reply({ error: "not-declared", message: notDeclared("agents") });
        const file = typeof msg.file === "string" ? msg.file : (liveFile?.actor ?? "");
        if (!file || !(await ownFile(app.id, liveFile, file))) return reply({ error: "no-file", message: "That isn't one of this app's files." });
        await presses.settled();
        return signWords({ event: msg.event, to: msg.to, data: msg.data }, file, () => signs.take(presses.latest())).then(reply, (e: unknown) => reply(told(e)));
      }
      // Chat's alone, on the person's own home file: in one shared with them it would be giving their conversations away.
      if (msg.type === "alto:old-chats") {
        // Whatever goes wrong is told: Chat waits for the answer, as a question to the person may stand long.
        try {
          const { mayTakeChats, oldChats } = await import("../../lib/old-chats");
          const home = mayTakeChats(app.bundleId) && liveFile ? await getLiveFile(liveFile.id) : undefined;
          if (embed || !home?.home) return reply({ error: "forbidden", message: "Only Chat takes Alto's conversations along." });
          const asked = (question: () => Promise<boolean>) => showing(question).catch(() => false);
          const who = await loadAccount();
          // Its file says whose Chat it is: a page of the person before gets nothing of the one who is signed in now.
          if (who.status !== "signed-in" || (home.of && home.of !== who.user.id)) return reply({ here: [], count: 0 });
          chatsCall ??= oldChats(app.bundleId, who.user.id, presses, { read: () => asked(() => askReadChats(app)), mine: () => asked(() => askMineChats(app)), drop: (titles) => asked(() => askDropChats(app, titles)) });
          return reply(await chatsCall(msg));
        } catch (e) {
          return reply(told(e));
        }
      }
      // And a draft's page. A new one shows by itself as it is made (app-drafts.ts).
      if (msg.type === "alto:drafts-open" && !clickedIn(iframe)) {
        reply({ error: "needs-user-gesture", message: NEEDS_DRAFT_GESTURE });
        return;
      }
      // The person's press it comes from, told as it arrives: the shell's word, over any of the page's. One press opens one
      // app (Press.spend); without one, or for another app, Alto asks first (app-install.ts).
      let press: Press | undefined;
      if (msg.type === "alto:install") {
        const likely = clickedIn(iframe);
        await presses.settled();
        press = presses.now();
        if (likely && !TELLS_PRESS) fileShellCount(`install-press/${navigator.userAgent.includes("Firefox/") ? "firefox" : "safari"}-${press ? "heard" : "unsure"}`, 1);
        // A bundle opens at once. By its DID (the person's store), only Alto's reading says whether an app opens or is asked about: a likely press is enough to ask.
        (msg as { pressed?: boolean }).pressed = (msg as { did?: unknown }).did === undefined ? !!press?.spend() : !!press || likely;
      }
      // A spend limit set in Browse, or an app added there: the shell's word again, over any of the page's. Where the browser doesn't say, a likely press will do.
      if (msg.type === "alto:files-open-in" && typeof msg.key === "string" && [`${PERMISSIONS}limit=`, ADD, OTHER].some((what) => (msg.key as string).startsWith(what))) {
        const likely = !TELLS_PRESS && clickedIn(iframe);
        await presses.settled();
        (msg as { pressed?: boolean }).pressed = !!presses.now() || likely;
      }
      if (waitsForPress(app, msg, liveFile?.actor)) {
        if (WANTS_FILE.has(String(msg.type))) void wantsFile();
        try {
          await started();
        } catch {
          return;
        }
      }
      const releaseHold = msg.type === "alto:hello" && msg.preflight === true ? undefined : hold?.();
      const answer = async (): Promise<Record<string, unknown>> => {
        // Sharing a file still on this device moves it first, for a person who has a host for it: Alto's sheet shares it
        // from there, over its page starting again. Without one, the sheet says
        // what sharing takes, and a link of its own (alto:share-file) is made only for someone signed in.
        const shares = (msg.type === "alto:share-sheet" && !msg.actor) || msg.type === "alto:share-file";
        const actor = shares ? await moveIn() : undefined;
        if (!actor) return cloudRequest(app, liveFile, msg, embed, currentApp, onOpenFile, agentsWatch, looked, press, picture);
        await openShare(app, actor, liveFile && (liveFile.title || app.name));
        if (msg.type === "alto:share-file") throw new CloudError("moved", "This file is in your files now: share it in Alto's Share sheet.");
        return {};
      };
      void (isShellAction(msg) ? showing(answer) : answer())
        .then((body) => {
          reply(body);
          // The app asked for its newest build (alto.checkForUpdate) and it is in: this frame goes to it at once.
          if (msg.type === "alto:check-update" && body.status === "updated") onRestart?.();
        }, (e: unknown) => {
          // It asked for a file and there is no account to have one in: the shell says so, with Sign in. Over the frame only
          // when it runs none; a file the person is reading (a shared one) stays in sight, under the bar.
          if (e instanceof CloudError && e.code === "signed-out" && WANTS_FILE.has(String(msg.type))) {
            if (liveFile?.actor || liveFile?.actors || liveFile?.live) found("signed-out");
            else if (keepsFilesOnHosts(app)) found("needs-account");
          }
          reply({
            ...(e instanceof CloudError ? e.details : {}),
            ...told(e),
          });
        })
        .finally(() => releaseHold?.());
      return;
    }
    switch (type) {
      case "alto:painted":
        visibility.painted(isExploreApp(app.bundleId) ? undefined : onDrawn);
        break;
      case "alto:store-stopped":
        if (isExploreApp(app.bundleId)) onDrawn?.(false);
        break;
      case "alto:save-key":
        // From the app's page (inject.ts): ⌘S or Ctrl+S that the app did nothing with. An app may say it falsely: with no
        // press in its frame (it loads out of sight, or another tab is shown) it is dropped.
        if (embed || !liveFile || !clickedIn(iframe)) break;
        countKey(event);
        void showing(() => saveTab(liveFile.id)).then(
          () => document.activeElement === document.body && iframe.focus(),
          () => {},
        );
        break;
      case "alto:assistant-context":
        // Only the frame the shell put in the assistant's panel is told anything.
        if (!front) break;
        offFront ??= front.subscribe(tellFront);
        sent = [];
        tellFront();
        break;
      case "alto:ai-gateway":
        // Chat's alone (apps/chat/src/gateway.ts): which models it can offer. Not whose app it is.
        if (embed || app.bundleId !== CHAT_ENTRY.id) break;
        offGateway?.();
        offGateway = watchAiGateway((held) => !disposed && frame.post({ type: "alto:ai-gateway", held }));
        break;
      case "alto:said":
        // Chat's alone, the person's words with it: in its own tab, not in the assistant's panel (agents/assistant/told.ts).
        if (embed || app.bundleId !== CHAT_ENTRY.id) break;
        if (typeof data.took === "string") {
          said?.took(data.took);
          break;
        }
        said?.stop();
        said = giveTold(front ? undefined : liveFile?.id, (what) => !disposed && frame.post({ type: "alto:said", ...what }));
        break;
      case "alto:installed":
        // alto.onInstalled: only the person's store is told anything (app-install.ts). `dids` missing: it stops listening.
        if (embed || typeof data.id !== "string") break;
        watches.get(data.id)?.();
        watches.delete(data.id);
        if (data.dids !== undefined && watches.size < WATCHES_MAX) {
          const id = data.id;
          let over = false;
          let off = () => {};
          watches.set(id, () => ((over = true), off()));
          void watchInstalled(app, data.dids, (here) => !over && !disposed && frame.post({ type: "alto:installed", id, here })).then(
            (stop) => (over || disposed ? stop() : (off = stop)),
            (e: unknown) => pushLog(app.id, { level: "warn", text: `alto.onInstalled hears nothing: ${e instanceof Error ? e.message : String(e)}`, time: Date.now() }),
          );
        }
        break;
      case "alto:assistant-key":
        // From the app's page (inject.ts): ⌘. or Ctrl+. that the app did nothing with. An app may say it falsely: with
        // no press in its frame it is dropped, as the save key is, and the assistant itself never opens its panel with
        // it, from there or from a tab of its own. In the panel it closes it.
        // Open, the panel says which app and file are in front. So where the browser says where a press was, only one in this
        // app opens it; any other, and one from a page with an older inject.ts, only closes it. Safari and Firefox don't
        // say: there a likely press opens it, or the key would do nothing for the seconds that the press on an app's icon counts.
        if (embed || !clickedIn(iframe)) break;
        countKey(event);
        if (assistantNow()?.did === app.bundleId) onAssistantKey?.();
        else if (assistantNow()) void showing(!TELLS_PRESS || (event as MessageEvent & { userActivation?: { isActive: boolean } | null }).userActivation?.isActive ? toggleChat : closeChat).catch(() => {});
        break;
      case "alto:hold":
        visibility.hold(data.hold);
        break;
      case "alto:release":
        visibility.release(data.hold);
        break;
      case "alto:gone":
        // From the app's page (inject.ts): a file of its build is gone. An app may say it falsely; it could already ask
        // for its newest build (alto:check-update), which is all this does.
        void moveOn();
        break;
      case "alto:log": {
        const entry = logFromMessage(data as Parameters<typeof logFromMessage>[0]);
        if (entry) pushLog(app.id, entry);
        break;
      }
      case "alto:location":
        // The app's own Back or Forward follows a press in it. Without one it gets a single one till its next step (a
        // save that took long), or an app could pull back whoever goes Back out of it. What it says of itself counts for
        // nothing here: only a press, or a step that was added.
        if (clickedIn(iframe)) wentAlone = false;
        else if (data.by !== undefined) {
          if (wentAlone) break;
          wentAlone = true;
        }
        if (
          typeof data.path === "string" &&
          onLocation?.(data.path, {
            push: data.push === true,
            state: data.state ?? null,
            owned: typeof data.owned === "boolean" ? data.owned : undefined,
            leaving: data.leaving === true,
            by: Number.isSafeInteger(data.by) ? (data.by as number) : undefined,
            from: Array.isArray(data.from) && data.from.length === 2 && data.from.every(Number.isFinite) ? (data.from as [number, number]) : undefined,
          })
        )
          wentAlone = false;
        break;
      case "alto:badge":
        // Only a whole number, 0 or more, and only for this frame's own tab: whatever else it sends is dropped.
        if (!Number.isSafeInteger(data.count) || (data.count as number) < 0) break;
        badge = data.count as number;
        badgeTimer ??= setTimeout(() => {
          badgeTimer = undefined;
          onBadge?.(badge);
        }, BADGE_MS);
        break;
      case "alto:backend": {
        // The backend handle: a port the frame made. Its requests carry the
        // token only from here on (src/lib/backend.ts).
        const port = event.ports[0];
        const id = (event.data as { id?: unknown }).id;
        if (!port) break;
        if (app.remote) {
          port.close();
          post({
            type: "alto:backend:reply",
            id: typeof id === "string" ? id : "",
            error: "no-cloud",
            message: "Apps from a URL have no Alto cloud backend.",
          });
          break;
        }
        dataPorts.push(
          serveBackend(
            port,
            async () => {
              const a = await currentApp();
              return backendApp(a);
            },
            // The app's server made a model call the cloud refused: ask, or offer Settings or a higher limit.
            async (refused) => {
              if (picture || !(await shownYet())) return;
              const a = await currentApp();
              // The account has no yes for it (a Reset on another device, say): read it again, then ask.
              if (refused === "ask") void refreshAccountGrants().then(() => requestPermission(a, "ai"));
              if (refused === "no-key") askToSetUpAi(a);
              if (refused === "over-limit") askToRaiseLimit(a);
              if (refused === "other-provider") void askInstead(a);
            },
            (access) => {
              // The person's role in a LiveWorker, as each answer from it says, or none once one finds them not on
              // it (revoked, or they left elsewhere): the page hears each change (alto.onAccess).
              if (access.liveWorker && (access.role || access.state === "not-member")) heard(access.liveWorker, access.role ?? null);
              // And the shell says what's wrong over the frame (AppView): signed out, the wrong account, no answer.
              // Only about the file's own LiveWorkers and one it would make (an app that only lists files signed out says nothing); any
              // answer clears signed out and unreachable, and only one from the file's clears not a member and missing, or
              // anything found while the file never opened (unread): a list that answers signed out says nothing of it.
              // The app's server (route handlers) isn't the file: it sets and clears only its own sign-in-required,
              // never the file's access (not a member, unreachable), which only the file's own calls decide.
              if (access.server) {
                if (access.state === "signed-out") found("sign-in-required");
                else if (access.state === "ok" && problem === "sign-in-required") found(null);
                return;
              }
              // The day's end for a draft made without an account: read-only first, then shut. Its page keeps what it has.
              if (liveFile?.guest && access.liveWorker === liveFile.actor && (access.day || access.role)) tellRefused(liveFile.id, access.day || access.role === "viewer" ? { code: "guest-day", message: DAY_OVER } : undefined);
              const own = !!access.liveWorker && [liveFile?.actor, ...(liveFile?.actors ?? [])].includes(access.liveWorker);
              if (access.day) {
                // The file answers: whatever was said over it, or was about to be, goes, as with any answer of its own.
                if (own) {
                  late = void clearTimeout(late);
                  found(null);
                }
                return;
              }
              if (own && access.state === "ok") read = true;
              // The cloud may not know for a moment what a draft may do: its page asks again (alto-ui's begun.ts openFile), and
              // nothing is said until that lasts.
              if (own && liveFile?.guest && access.state === "no-answer") return void (late ??= setTimeout(() => disposed || read || found("no-answer"), LATE_MS));
              if (own) late = void clearTimeout(late);
              if (access.state !== "ok") {
                // Once it is read, its app has its own words for a lost connection and a file deleted meanwhile.
                if (read && (access.state === "missing" || access.state === "no-answer")) return;
                if (own || (access.making && access.state === "signed-out")) found(access.state);
              } else if (own || (!unread() && !["not-member", "missing", "needs-account", "needs-start"].includes(problem ?? ""))) found(null);
            },
            // The app asked to change who a file is shared with: the Share sheet opens for the person instead, through
            // alto.share()'s own gate (the person's click in this frame, one of this app's files), never around it.
            (liveWorker) => {
              if (picture || !clickedIn(iframe)) {
                pushLog(app.id, { level: "warn", text: `The Share sheet didn't open: ${NEEDS_SHARE_GESTURE}`, time: Date.now() });
                return;
              }
              void showing(() => cloudRequest(app, liveFile, { type: "alto:share-sheet", actor: liveWorker }, embed, currentApp)).catch((e: unknown) =>
                pushLog(app.id, { level: "warn", text: `The Share sheet didn't open: ${e instanceof Error ? e.message : String(e)}`, time: Date.now() }),
              );
            },
            embed?.role,
            (making) => {
              if (making) void wantsFile(true);
              return started();
            },
            // The app says that the file it runs changed, which began in its page (hello's `unmade`): that file is made,
            // and no other.
            embed || !liveFile || liveFile.kind !== "local"
              ? undefined
              : async () => {
                  const a = await currentApp();
                  if (!beginsInPage(a)) return undefined;
                  await started();
                  const actor = await makeBegun(a, liveFile.id);
                  Object.assign(liveFile, { kind: "cloud", actor, guest: (await getLiveFile(liveFile.id))?.guest });
                  return actor;
                },
          ),
        );
        post({ type: "alto:backend:reply", id: typeof id === "string" ? id : "" });
        break;
      }
      case "alto:live-file": {
        // The live file this frame runs (src/files/livefile/serve.ts): the shell
        // holds the socket and the key; the frame gets the file's messages.
        const port = event.ports[0];
        const id = (event.data as { id?: unknown }).id;
        const reply = (body: Record<string, unknown>) =>
          post({ type: "alto:live-file:reply", id: typeof id === "string" ? id : "", ...body });
        // A file only shown (embed.role) is read-only, and a link's key writes: its frame hears the file, and gets no key.
        const readOnly = !!embed?.role;
        const g = liveFile && !app.remote ? await getLiveFile(liveFile.id) : undefined;
        if (!port || !g?.live) {
          port?.close();
          reply({ error: "not-live", message: "This file is not a live file." });
          break;
        }
        dataPorts.push(serveLiveFile(port, g.live, readOnly));
        reply({ url: liveFileUrl(location.origin, g.live.id, readOnly ? undefined : g.live.key) });
        break;
      }
      case "alto:ai": {
        // A shell capability (src/lib/capabilities): a port per call. The
        // permission check, and its prompt, run on the first request.
        const port = event.ports[0];
        if (!port) break;
        await started();
        const a = await currentApp();
        if (disposed) {
          port.close();
          break;
        }
        capPort((ended) => {
          const answered = modelAnswers(a.bundleId);
          const stop = serveAi(port, a.bundleId, {
            allowed: async () => {
              mustDeclare(a, "ai", (m) => new CapabilityError("not-declared", m));
              // Out of sight, as a hover on its tab starts it, it waits also where it is allowed.
              return (await shownYet()) && ask(a, "ai");
            },
            onNotConfigured: () => askToSetUpAi(a),
            onOtherProvider: async () => (await shownYet()) && askInstead(a),
            onOverLimit: () => askToRaiseLimit(a),
            hold,
            ended: () => {
              answered();
              ended();
            },
          });
          return () => {
            answered();
            stop();
          };
        });
        break;
      }
      case "alto:voice": {
        const port = event.ports[0];
        if (!port) break;
        await started();
        const [a, voice] = await Promise.all([currentApp(), waited(import("../capabilities/voice")).catch(() => undefined)]);
        if (!voice) {
          port.postMessage({ event: "error", code: "unavailable", message: CHUNK_FAILED });
          port.postMessage({ event: "end" });
        }
        if (disposed || !voice) {
          port.close();
          break;
        }
        capPort((ended) =>
          voice.serveVoice(
            port,
            a.bundleId,
            async () => {
              mustDeclare(a, "microphone", (m) => new CapabilityError("not-declared", m));
              return (await shownYet()) && ask(a, "microphone");
            },
            hold,
            ended,
          ),
        );
        break;
      }
      case "alto:connections": {
        // Connections (apps/examples/gallery/api/frame-protocol.md, "Connections, sign-in & DBAT"): the cloud makes each call with the person's token or key, under
        // what the app's signed manifest declares; the frame never sees one. { op, ... } in, the answer or
        // { error } out:
        //   fetch { id, request }   the connection's { answer }. For a provider ("github", "atproto") the permission
        //                           prompt runs on the first call, and Connect when there is none.
        //   list                    { connections }: what fetch takes now
        //   add { url, label?, liveWorker? }   Alto's own dialog; { connection: { id } }, or "denied"
        //   remove { id }           one this app added; { removed }
        const msg = event.data as { id?: unknown; op?: unknown; connection?: unknown; request?: unknown; url?: unknown; label?: unknown; liveWorker?: unknown };
        const reply = (body: Record<string, unknown>) => post({ type: `${data.type}:reply`, id: typeof msg.id === "string" ? msg.id : "", ...body });
        await started();
        const a = await currentApp();
        const declared = a.remote ? undefined : a.connections;
        const { op, connection: id } = msg;
        const provider = op === "fetch" && isProvider(id) ? id : undefined;
        const words = provider && PROVIDERS[provider];
        const releaseHold = hold?.();
        try {
          if (provider ? !declared?.[provider] : !declared) {
            throw new ConnectionError("not-declared", provider ? PROVIDER_REFUSALS[provider]["not-declared"] : "This app doesn't declare alto.connections in its manifest, so Alto keeps no connections for it.");
          }
          if ((await loadAccount()).status !== "signed-in") throw new ConnectionError("not-connected", words ? `Sign in to ${cloudWord()} and connect ${words.name} in Settings.` : `Sign in to ${cloudWord()} first.`);
          if (op !== "list") await seen;
          if (op === "list") {
            reply({ connections: await connectionList(a.bundleId, declared) });
          } else if (op === "add") {
            if (!declared!.custom) throw new ConnectionError("not-declared", "This app doesn't declare alto.connections.custom in its manifest.");
            // A dialog, and before it the cloud's probe of the address the app chose: counted as a shell action.
            await showing(() => {}).catch((e: unknown) => {
              throw e instanceof CloudError ? new ConnectionError("rate-limited", e.message) : e;
            });
            if (!mayAdd(app.id)) throw new ConnectionError("rate-limited", ADD_PAUSED);
            if (typeof msg.url !== "string") throw new ConnectionError("bad-request", "add({ url }): the server's https address.");
            // For a file's LiveWorker to use it: the file this frame runs, or the one of this app's files the page names.
            const liveWorker = typeof msg.liveWorker === "string" ? msg.liveWorker : liveFile?.actor;
            const file = liveWorker ? await findOwnFile(a, (o) => o.file.liveWorker === liveWorker) : undefined;
            if (liveWorker && !file) throw new ConnectionError("no-file", "That isn't one of this app's files you can open.");
            const added = await requestConnection(a, { url: msg.url, ...(typeof msg.label === "string" ? { label: msg.label } : {}), ...(liveWorker ? { liveWorker } : {}) }, file?.title || a.name, () => mayAdd(app.id));
            if (added === null) throw new ConnectionError("rate-limited", ADD_PAUSED);
            if (!added) {
              addCancelled(app.id);
              throw new ConnectionError("denied", "The connection wasn't added.");
            }
            reply({ connection: added });
          } else if (op === "remove") {
            reply({ removed: typeof msg.connection === "string" && (await removeConnection(msg.connection, a.bundleId)) });
          } else if (op === "fetch" && typeof id === "string") {
            if (provider && words) {
              // Nothing to allow until it is connected: Connect first, the app's prompt after.
              let p = await loadCloudProvider(provider);
              if (!p?.connected) p = await loadCloudProvider(provider, true);
              if (!p && (await whose())) throw new ConnectionError("unavailable", UNREACHABLE);
              if (p && !p.configured) throw new ConnectionError("not-configured", PROVIDER_REFUSALS[provider]["not-configured"]);
              if (!p?.connected) throw new ConnectionError("not-connected", PROVIDER_REFUSALS[provider]["not-connected"]);
              const denied = new ConnectionError("denied", PROVIDER_REFUSALS[provider].denied);
              // A yes is for the scopes its prompt named (GitHub's write, the Atmosphere's kinds of records): an app
              // that now declares more is asked again, with the prompt that names them.
              // The answer is grantsOf's, which has a no that still waits to reach the account.
              const grant = (await grantsOf(a.bundleId))[provider];
              if (grant === "denied") throw denied;
              if (grant === "unread") throw new ConnectionError("unavailable", UNREACHABLE);
              if (!(await requestPermission(a, provider))) throw denied;
            }
            reply({ answer: await connectionCall(a.bundleId, declared, id, msg.request) });
          } else {
            throw new ConnectionError("bad-request", "Unknown connections request.");
          }
        } catch (e) {
          const said = told(e);
          const err = e instanceof ConnectionError ? e : new ConnectionError(said.error === "unreachable" ? said.error : "unavailable", said.message);
          if (provider && (err.code === "not-connected" || err.code === "reconnect")) {
            const signedOut = (await loadAccount()).status !== "signed-in";
            void seen.then(() => askToConnect(a, provider, signedOut), () => {});
          }
          reply({ error: err.code, message: err.message });
        } finally {
          releaseHold?.();
        }
        break;
      }
      case "alto:permission": {
        // { cap, request }: the grant now, or (request) after asking.
        const msg = event.data as { id?: unknown; cap?: unknown; request?: unknown };
        const reply = (body: Record<string, unknown>) =>
          post({ type: "alto:permission:reply", id: typeof msg.id === "string" ? msg.id : "", ...body });
        // Notifications are Alto's to ask about (as the app opens, or from its notice in Notifications), and agent
        // sessions alto.agents' to, and names alto.files.links()'s (cloudRequest): the frame can neither ask for them here nor read them.
        if (!isCapability(msg.cap) || msg.cap === "notifications" || msg.cap === "agents" || msg.cap === "names") {
          reply({ error: "bad-request", message: "Unknown capability." });
          break;
        }
        if (msg.request) await started();
        const a = await currentApp();
        // "ai" and "microphone" only for an app that lists them in alto.apis (or has none): a call to one it doesn't
        // list fails, as the API itself does.
        if (!mayAsk(a.apis, msg.cap)) {
          reply({ error: "not-declared", message: notDeclared(msg.cap as Api) });
          break;
        }
        // A provider only for an app whose signed manifest declares it, signed in to Alto.
        const noProvider = isProvider(msg.cap) && (!a.connections?.[msg.cap] || a.remote || (await loadAccount()).status !== "signed-in");
        // The clipboard only for an app whose manifest declares it, in a frame Alto can relaunch for it.
        const noClipboard = msg.cap === "clipboard" && (!a.permissions?.includes("clipboard-read") || !onRestart);
        // The local network only for an app whose manifest declares it, also asked about as it opens (AppView).
        const noNetwork = msg.cap === "local-network" && (!a.permissions?.includes("local-network") || !onRestart);
        const releaseHold = msg.request ? hold?.() : undefined;
        try {
          const state = noProvider || noClipboard || noNetwork
            ? "denied"
            : msg.request
              ? (await ask(a, msg.cap)) ? "granted" : "denied"
              : (await grantsOf(a.bundleId))[msg.cap];
          // An app hears one of three states (alto.permissions.query): an answer that couldn't be read is "prompt" to it,
          // and its request then answers without a question (requestPermission).
          reply({ state: state === undefined || state === "unread" ? "prompt" : state });
        } finally {
          releaseHold?.();
        }
        break;
      }
      case "alto:restart":
        // No reply: the frame goes. Where nothing relaunches it (a page another app shows), the app hears so.
        if (onRestart) onRestart();
        else {
          const { id } = event.data as { id?: unknown };
          post({ type: "alto:restart:reply", id: typeof id === "string" ? id : "", error: "unavailable", message: "This frame can't be restarted." });
        }
        break;
      case "alto:error-report":
        // An error the app's page reports, filed with the host
        // of the file it has open, or the cloud's log (src/lib/error-filing.ts).
        fileAppErrorReport(app, liveFile?.actor, (data as { report?: unknown }).report);
        break;
      case "alto:blank":
        visibility.report(data.error);
        break;
      case "alto:perf-report":
        // The page's slow frames and web vitals (sandbox/src/slow-spots.ts), filed under this frame's app, as its errors.
        fileAppPerfReport(app, (data as { report?: unknown }).report);
        break;
      case "alto:embed":
      case "alto:embed-end":
      case "alto:selection":
        // Another app's page shown in this one, and what is selected here (src/runtime/sandbox/embeds.ts). One level only.
        // Which apps the person has, and which files they may open, show in what it answers.
        if (embed || app.remote) break;
        await started();
        if (disposed) break;
        if (!embeds) {
          const { selected } = (embeds = serveEmbeds(iframe, { did: app.bundleId, name: app.name }, post, embedShell(app, hold)));
          selected.subscribe(() => onSelection?.(selected.get()));
        }
        embeds.handle(data as Record<string, unknown>);
        break;
      case "alto:embed-size": {
        // A shown page's height (its body's), for the slot the app that shows it keeps.
        const height = (data as { height?: unknown }).height;
        if (embed && typeof height === "number" && Number.isFinite(height)) embed.onSize(Math.round(Math.min(100_000, Math.max(0, height))));
        break;
      }
      case "alto:keep":
        // What the app's page keeps on this device, kept here too (src/platform/storage/kept.ts): WebKit keeps the storage of an
        // app's origin, another site than the shell's, only while Safari or the app runs. No reply.
        void keep(app.id, event.data as Record<string, unknown>);
        break;
      case "alto:keep-ask": {
        // What this shell kept for the app: its strings, or the values of the keys named. Refused when this device's
        // storage can't keep anything, so the page keeps nothing with the shell.
        const msg = event.data as { id?: unknown; keys?: unknown };
        const id = typeof msg.id === "string" ? msg.id : "";
        askKept(app.id, msg).then(
          (values) => post({ type: "alto:keep-ask:reply", id, values }),
          () => post({ type: "alto:keep-ask:reply", id, error: "unavailable", message: "This device's storage can't keep it." }),
        );
        break;
      }
      case "alto:keep-key": {
        // The page's device key (src/platform/storage/kept.ts keepKey), for this app and the person signed in here: never used,
        // exported or sent anywhere by the shell. No reply.
        const msg = event.data as { key?: unknown };
        void keyOwner().then((user) => (user === null ? undefined : keepKey(app.id, user, msg)));
        break;
      }
      case "alto:keep-key-ask": {
        // That key, to this frame only (post answers the app's own origin), or null; refused while the sign-in
        // can't be read or storage can't be reached, so the page keeps its own and tells the shell nothing.
        const msg = event.data as { id?: unknown };
        const id = typeof msg.id === "string" ? msg.id : "";
        keyOwner()
          .then((user) => (user === null ? Promise.reject(new Error("The sign-in can't be read.")) : askKey(app.id, user)))
          .then(
            (key) => post({ type: "alto:keep-key-ask:reply", id, key }),
            () => post({ type: "alto:keep-key-ask:reply", id, error: "unavailable", message: "This device's storage can't keep it." }),
          );
        break;
      }
      case "alto:sign-in-redirect": {
        // liveWorker.oauth's signIn (host-owned sign-in, workers/cloud/identity/oauth/sign-in.ts): the whole tab goes to the file's
        // host's /dbcr/<the app's DID, or one it had>/start, and nowhere else (no relay). From
        // the person's tap in the app only, with the shell's part (src/lib/dbcr.ts): its client metadata, its
        // /dbcr/callback, and a state naming this window, which opens again there.
        const msg = event.data as { id?: unknown; url?: unknown };
        const id = typeof msg.id === "string" ? msg.id : "";
        if (!declares(app.apis, "sign-in")) {
          post({ type: "alto:sign-in-redirect:reply", id, error: "not-declared", message: notDeclared("sign-in") });
          break;
        }
        const refused = refusal(clickedIn(iframe) || Date.now() - tappedAt <= TAP_MS, NEEDS_REDIRECT_GESTURE);
        tappedAt = 0;
        if (refused) {
          post({ type: "alto:sign-in-redirect:reply", id, ...refused });
          break;
        }
        // The file's host's start of a sign-in for this app, which goes on to the provider: a cloud file's says which host (signInPage), for the question.
        // Only this Alto's own host or one the person saved: a link can name a file on any.
        const at = parseLiveWorkerId(liveFile?.actor)?.host;
        const url = !at || at === CLOUD || liveWorkerHost(at) ? hostSignIn(msg.url, appDids(app), liveFile?.actor, location.origin) : undefined;
        if (!url) {
          post({ type: "alto:sign-in-redirect:reply", id, error: "bad-request", message: "A sign-in starts only at the file's own host, at /dbcr/<the app's DID>/start." });
          break;
        }
        // Alto's own question, in the shell's own dialog (PermissionPrompts), naming the app and the file the sign-in is
        // for, on its host, as the connection dialog names it. Continue's own click takes the tab there.
        const forFile = async () => {
          if (!liveFile) return undefined;
          const name = (await getLiveFile(liveFile.id))?.title || liveFile.title || app.name;
          const host = liveFile.actor ? parseLiveWorkerId(liveFile.actor)?.host : DEVICE;
          return host ? { name, host: host === DEVICE ? "this device" : hostLabel(host) } : undefined;
        };
        // Unseen and closed, it asks nothing: the frame that wanted the answer is gone.
        const page = fileHost(liveFile?.actor, location.origin) === location.origin ? signInPage(app.bundleId, url.searchParams.get("flow") ?? "") : Promise.resolve(undefined);
        page.catch(() => {});
        void seen.then(() => Promise.all([forFile().catch(() => undefined), page])).then(([file, to]) => askToLeave({
          did: app.bundleId,
          appName: app.name,
          icon: app.icon,
          appKey: app.key,
          publisher: authorLine(app),
          ...(file ? { file } : {}),
          ...(to ? { to } : {}),
          go: () => {
            // Back to this very address: the app's window on the same file.
            addShellPart(url, location.href);
            post({ type: "alto:sign-in-redirect:reply", id });
            location.assign(url.href);
          },
        })).then((went) => {
          if (!went) post({ type: "alto:sign-in-redirect:reply", id, error: "declined", message: "The person stayed." });
        }, () => post({ type: "alto:sign-in-redirect:reply", id, error: "unavailable", message: "Couldn't start that sign-in. Try again." }));
        break;
      }
      case "alto:open-settings": {
        const msg = event.data as { id?: unknown };
        const id = typeof msg.id === "string" ? msg.id : "";
        const refused = refusal(clickedIn(iframe), NEEDS_GESTURE);
        if (refused) {
          pushLog(app.id, { level: "warn", text: `alto.openSettings() was refused: ${refused.message}`, time: Date.now() });
          post({ type: "alto:open-settings:reply", id, ...refused });
          break;
        }
        openSettings();
        post({ type: "alto:open-settings:reply", id });
        break;
      }
    }
  };
  const handlers: SandboxFrameOptions = {
    // The shell's theme: a choice is the frame's; System, the device's, as color-scheme.ts takes "system".
    colorScheme: theme(),
    onBootReady: () => {
      const gen = ++bootGen;
      void answerReady(gen);
    },
    onNeedBundle: (post) => {
      path = "boot-transfer";
      // Copy, so the stored bundle is not detached by the transfer.
      const bundle = app.bundle.slice(0);
      post({ type: "alto:load", bundle, ...keyed(), path: startPath, trust: sandboxTrust(app) }, [bundle]);
    },
    onBootLoaded: handleBootLoaded,
    onBootError: (data) => void handleBootError(data),
    onEmpty: () => {
      // The direct URL found nothing stored; boot the long way (boot hides the empty page again if it showed).
      if (persist) void updateApp(app.id, { sandbox: undefined });
      boot();
    },
    onStuck: (error, reason) => {
      fileShellError(reason === "missing" ? "not-kept" : `not-opened/${reason}`, "An app was started again and again, and didn't open");
      void handleBootError(error);
    },
    onDocumentLoad: () => {
      embeds?.reset();
      // Another page of the app's: what the last one said of itself is over, and this one says its own.
      visibility.documentLoaded();
    },
    onAppLoad: visibility.loaded,
    ...(picture && { flags: PICTURE_FLAGS }),
    refuseOpen: () => {
      if (picture) return NOT_IN_PICTURE;
      if (presses.here()) return refusal(true, NEEDS_OPEN_GESTURE);
      const likely = !TELLS_PRESS && (clickedIn(iframe) || mayBePressed(toldAt));
      return likely && performance.now() < linksQuiet ? { error: "rate-limited", message: LINKS_QUIET } : refusal(likely, NEEDS_OPEN_GESTURE);
    },
    // At once from a press that is surely here, as the browser opens a page only then. Else Alto asks, and its Open is the press.
    openExternal: (value) => {
      // Alto's own pages too, where a link may go: a file or an app someone shared in a message.
      const url = externalUrl(value) ?? linkedPage(value);
      // The person pressed, and nothing would show for it.
      if (!url) say("Alto can't open this link", true);
      else if (presses.here()) openPage(url);
      else {
        linksQuiet = Infinity;
        void seen
          .then(() => !disposed && askLink(app, url, () => openPage(url)))
          .then((yes) => (linkNos = yes ? 0 : linkNos + 1), () => {})
          .finally(() => (linksQuiet = linkNos < 2 ? 0 : performance.now() + 60_000));
      }
      return !!url;
    },
    // What still waits for a press as the frame goes ends with it.
    onMessage: (type, data, event, post) => void onMessage(type, data, event, post).catch((e: unknown) => disposed || Promise.reject(e)),
  };
  const frame = early?.frame ?? createSandboxFrame(iframe, handlers);
  // A frame booted early (store-boot.ts) started on "system".
  frame.setColorScheme(theme());
  // Explore hears whose info is open beside it.
  let heardShown: string | undefined;
  const tellShown = () => {
    if (heardShown !== (heardShown = toldTo(liveFile?.id))) frame.post({ type: "alto:store-shown", did: heardShown });
  };
  const offShown = isExploreApp(app.bundleId) && !embed ? onStoreShown(tellShown) : undefined;
  const offTheme = onThemeChanged(() => frame.setColorScheme(theme()));

  const open = (placed: InstalledApp, initialBootUrl?: string, initialKey?: string) => {
    if (disposed) return;
    app = placed;
    bootKey = initialKey;
    if (NO_APP_HOST) return void handleBootError({ code: "unavailable", message: NO_APP_HOST });
    origin = sandboxOrigin(runsOn(app));
    const sameOrigin = frame.origin === origin;
    frame.setOrigin(origin);
    const known = app.sandbox;
    const fresh = !!app.remote || canOpenCached(app.bundleId, app.trust?.identity);
    if (!fresh && app.trust?.identity && !navigator.onLine) {
      void handleBootError({ code: "publisher-unavailable", message: PUBLISHER_REQUIRED });
      return;
    }
    if (!app.remote) {
      const warmActors = !startPath?.includes("alto-actor=")
        ? liveFile?.actor
          ? [liveFile.actor]
          : (liveFile?.actors ?? [])
        : [];
      warmBackend(backendApp(app), warmActors);
    }
    if (
      fresh &&
      known?.bundleHash &&
      known.origin === origin &&
      known.hash === app.hash &&
      isPrivateOrigin(origin, runsOn(app))
    ) {
      path = "direct";
      // The service worker opens the page only if it serves the build the boot page last checked (sw.ts quickOpen), and
      // answers a page the bundle doesn't hold with its primary document, as the boot page's landing. No salt here: the
      // service worker serves the app the boot page bound this origin to, and the app never sees it.
      frame.openDirect(directOpenUrl(origin, known.bundleHash, startPath ?? known.primaryPath, app.trust?.identity?.keys));
      observe(app.trust, known.hash);
      if (app.followsUrl && app.bundleUrl && persist) {
        // Offline-first stale-while-revalidate: open immediately from cache, then check the URL's head in the background
        // so a newer build is picked up on the next open.
        const id = app.id;
        void checkHostedHead(app.bundleUrl, { did: app.bundleId, rangeHash: known.hash }, { signal: abort.signal }).then((res) => {
          if (!disposed && res.status === "changed") void updateApp(id, { sandbox: undefined });
        });
      }
    } else if (!early?.attach(handlers, sameOrigin)) {
      boot(false, initialBootUrl);
    }
  };
  // Placed first, as every boot of an installed app is (origins.ts bootTarget): after the cut, an app on an old label
  // opens on its new origin. An app this Alto is moving to another DID opens once that's done, as it then is
  // (did-moves.ts afterMove).
  void import("../../lib/did-moves")
    .then(({ afterMove }) => afterMove(app, getApp))
    .then((current) => bootTarget(current))
    .then(
    ({ app: placed, url, key }) => open(placed, url, key),
    (error: unknown) => !disposed && onError(error instanceof Error ? error.message : String(error)),
  );

  if (persist) noteOpen(app.id, abort.signal);
  const unmark = markRunning(app.id);
  const offKeyboard = untouched ? leavesKeyboard(iframe) : undefined;
  const untrack = trackFrame(app.id, iframe);
  return () => {
    disposed = true;
    visibility.dispose();
    offAccount();
    offSignIn();
    unseen(new CloudError("closed", "The app closed before it showed."));
    untrack();
    abort.abort();
    stopMove?.();
    stopChecking?.();
    unmark();
    offKeyboard?.();
    offApps();
    agentsWatch.unwatch();
    offSelection?.();
    offFront?.();
    offGateway?.();
    said?.stop();
    for (const off of watches.values()) off();
    embeds?.dispose();
    clearInterval(tapWatch);
    presses.stop();
    clearInterval(unsure);
    clearTimeout(badgeTimer);
    stopCapPorts();
    offTheme();
    offShown?.();
    frame.dispose();
    const flushing = dataPorts.splice(0);
    if (flushing.length) {
      setTimeout(() => {
        for (const close of flushing) close();
      }, PAGEHIDE_FLUSH_MS);
    }
  };
}
