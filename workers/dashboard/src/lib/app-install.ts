// alto.install(bundle): an app hands Alto a signed bundle it made or holds (Bakeoff's Play: an app an agent built). On the
// person's press in the asking app it opens at once in a tab, only opened, not added (brought.ts): its bar says who handed
// it over and who made it, and has Add. Without a press, Alto asks in its own prompt first. The bytes come from the
// frame, so no URL is needed: nothing in a file can be fetched by a browser, so an install link (?install=<url>) can't name
// a bundle a LiveWorker keeps.
//
// The installed app is any other app: its own sandbox origin from its DID, its manifest's alto.network for its
// backend. Only signed bundles, by a key their DID lists (checked as the sandbox checks it, before anything else): the
// identity is the publisher's, never one this device makes for it. Any other is refused before the installed apps are
// read, with the same answer whether its DID is installed or not. A bundle whose DID is installed already updates
// that app, as a drop does, which only its publisher's key can sign; unlike a drop, where
// the person chose the file, it must be newer than the installed release, and the prompt says it is an update. The very
// bundle installed (Play pressed again), or one that isn't newer, only opens the app. The asking app hears the same
// whether the app was here or not, and on which release.
import { authorLine } from "./publisher";
import { shownName } from "./shown-name";
import { sha256Hex } from "./swbn/digest";
import { installBundle, verifySigned, type AppSource, type AppSummary, type InstalledApp } from "./apps";
import { openApp } from "./files";
import { offered } from "./offered";
import { findOrCreateLiveFile } from "./live-files";
import { say } from "./say";
import { readBundleMeta } from "./bundle-meta";
import { CloudError } from "./cloud";
import { addedByPerson } from "./first-open";
import { isSigned } from "./swbn/integrity";
import { type ManifestInfo } from "./swbn/manifest";
import { BUNDLE_MAX_BYTES } from "./swbn/updates";
import { compareReleases, releaseLabel } from "./swbn/release";
import { promptQueue } from "./prompt-queue";

export interface InstallPrompt {
  id: number;
  /** The app asking, as Home shows it. */
  appName: string;
  icon?: string;
  appKey: string;
  /** Who the app is by, as Alto checked it (publisher.ts authorLine). */
  publisher: string;
  /** The app it would install: its name and DID. */
  name: string;
  did: string;
  /**
   * When the DID is installed already: the installed app's name, its release and this bundle's. "update": this one is
   * newer; "open": the very bundle installed, which only opens it; "current": not newer, so there is nothing to install,
   * and closing the notice is a no; "moving": here on another DID the app has had, whose move brings its builds, so
   * there is nothing to install either.
   */
  installed?: { name: string; from: string; to: string; kind: "update" | "open" | "current" | "moving" };
  answer: (install: boolean) => void;
}

const prompts = promptQueue<InstallPrompt>();
export const currentInstallPrompt = prompts.current;
export const onInstallPrompts = prompts.on;
/** The prompt's answer; called by PermissionPrompts. Dismissed is a no. */
export const answerInstallPrompt = prompts.answer;

/**
 * What a bundle says it is, and what it would do to the app installed with its DID, read before anything is installed.
 * Throws CloudError for anything that isn't a bundle signed by a key its DID lists.
 */
async function describeBundle(bytes: unknown): Promise<Omit<InstallPrompt, "id" | "appName" | "icon" | "appKey" | "publisher" | "answer"> & { here?: AppSummary }> {
  if (!(bytes instanceof ArrayBuffer)) throw new CloudError("bad-request", "install(bundle) takes the bundle's bytes (an ArrayBuffer).");
  if (bytes.byteLength > BUNDLE_MAX_BYTES) throw new CloudError("too-big", "Bundles are at most 32 MB.");
  const input = new Uint8Array(bytes);
  if (!isSigned(input)) throw new CloudError("unsigned", "Only signed bundles can be installed this way.");
  let did: string, name: string, manifest: ManifestInfo;
  try {
    // What the prompt says of the bundle is checked here, as its sandbox checks it: signed by a key its DID lists, so
    // an installed app's update is "signed by its publisher" (PermissionPrompts.tsx).
    const verified = await verifySigned(input);
    did = verified.identity.id;
    manifest = verified.manifest;
    name = readBundleMeta(verified.inner).name?.trim().slice(0, 80) || "An app";
  } catch (e) {
    throw new CloudError("bad-bundle", `This bundle can't be installed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Every bundle is checked and hashed before the installed apps are read: the asking frame sees the prompt open (its
  // window blurs) or hears a refusal, and work done only for an installed app (up to 32 MB, which it picks) would time
  // as one.
  const hash = await sha256Hex(bytes);
  // The committed moves are read first, whether the app is here or not: read only for one that isn't, they would tell.
  const { committedMoves, movedApp } = await import("./did-moves");
  const moves = await committedMoves().catch(() => new Map());
  const installed = (await movedApp(did, moves)).app;
  if (!installed) return { name, did };
  const kind = installed.bundleId !== did ? "moving" : installed.hash === hash ? "open" : compareReleases(manifest, installed) > 0 ? "update" : "current";
  return { name, did, here: installed, installed: { name: installed.name, from: releaseLabel(installed), to: releaseLabel(manifest), kind } };
}

/** Opens tab `id`, beside the app that asked or in its place (Layout.tsx). */
type Open = (id: string) => void;

/**
 * alto.install(bundle) from `asker`'s frame, on the person's press there (`pressed`): the app opens at once, only opened,
 * not added (brought.ts), with who handed it over on its record. One the person has opens as it is; a newer build of it is
 * asked about beside that, as it replaces theirs. The asking app hears the same in each case, so it can't learn which.
 * With no press: Alto's prompt first, and a yes adds the app; "declined" once the person says no or closes the notice that
 * there is nothing newer to install. Throws describeBundle's errors.
 */
export async function takeBundle(asker: InstalledApp, bytes: unknown, pressed: boolean, open: Open): Promise<{ name: string; did: string }> {
  const { here, ...what } = await describeBundle(bytes);
  const source: AppSource = { kind: "file", value: `${what.name}.wbn` };
  const show = (app: AppSummary) => openApp(app.id).then((id) => id && open(id), (e: unknown) => say(e instanceof Error ? e.message : String(e), true));
  const ask = async () => {
    const [yes] = await prompts.ask({ appName: shownName(asker.name, asker.bundleId), icon: asker.icon, appKey: asker.key, publisher: authorLine(asker), ...what, name: shownName(what.name, what.did), ...(what.installed ? { installed: { ...what.installed, name: shownName(what.installed.name, what.did) } } : {}) });
    return yes && what.installed?.kind !== "current" && what.installed?.kind !== "moving";
  };
  const newer = what.installed?.kind === "update";
  if (pressed) {
    // Answered at once, whether the app is here or not: how long any of this takes, and what fails in it, is Alto's to say.
    void (async () => {
      await offered(what.did);
      if (here && !here.brought) return show(newer && (await ask()) ? await installBundle(bytes as ArrayBuffer, source) : here);
      const app = !here || newer ? await installBundle(bytes as ArrayBuffer, source, { fromLink: true, by: { name: asker.name, did: asker.bundleId } }) : here;
      // Its file as a link's is (ShareOpen.tsx): the press was in the app that asked, so it waits for one of its own.
      open((await findOrCreateLiveFile(app, (files) => files[0], { from: "link" })).id);
    })().catch((e: unknown) => say(e instanceof Error ? e.message : String(e), true));
  } else {
    // As every other way an app is got: one offered to the team alone comes to nobody else.
    await offered(what.did);
    if (!(await ask())) throw new CloudError("declined", `${what.name} wasn't installed.`);
    const same = what.installed?.kind === "open" ? here : undefined;
    if (same) await addedByPerson(same.id);
    // It is installed, whether it opens now or not.
    await show(same ?? (await installBundle(bytes as ArrayBuffer, source)));
  }
  return { name: what.name, did: what.did };
}
