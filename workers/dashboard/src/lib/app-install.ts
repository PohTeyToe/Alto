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
import { askToAdd, foundIn, haveOf, type Found } from "./add-question";
import { installBundle, type AppSource, type AppSummary, type InstalledApp } from "./apps";
import { openApp } from "./files";
import { offered } from "./offered";
import { findOrCreateLiveFile } from "./live-files";
import { say } from "./say";
import { CloudError } from "./cloud";
import { isSigned } from "./swbn/integrity";
import { BUNDLE_MAX_BYTES } from "./swbn/updates";
import { compareReleases } from "./swbn/release";

/** The bytes an app hands over, as what their signed bundle says. Throws CloudError for anything that isn't a bundle signed by a key its DID lists. */
async function handed(bytes: unknown): Promise<Found> {
  if (!(bytes instanceof ArrayBuffer)) throw new CloudError("bad-request", "install(bundle) takes the bundle's bytes (an ArrayBuffer).");
  if (bytes.byteLength > BUNDLE_MAX_BYTES) throw new CloudError("too-big", "Bundles are at most 32 MB.");
  if (!isSigned(new Uint8Array(bytes))) throw new CloudError("unsigned", "Only signed bundles can be installed this way.");
  try {
    return await foundIn(bytes);
  } catch (e) {
    throw new CloudError("bad-bundle", `This bundle can't be installed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Opens tab `id`, beside the app that asked or in its place (Layout.tsx). */
type Open = (id: string) => void;

/**
 * alto.install(bundle) from `asker`'s frame, on the person's press there (`pressed`): the app opens at once, only opened,
 * not added (brought.ts), with who handed it over on its record. One the person has opens as it is; a newer build of it is
 * asked about beside that, as it replaces theirs. The asking app hears the same in each case, so it can't learn which.
 * With no press: Alto's question first (add-question.ts), and a yes adds the app, or opens the one they have; "declined"
 * after a no. Throws handed's errors.
 */
export async function takeBundle(asker: InstalledApp, bytes: unknown, pressed: boolean, open: Open): Promise<{ name: string; did: string }> {
  // Read and checked whole before the apps here are: work done only for one that is here would tell the asking app.
  const what = await handed(bytes);
  const source: AppSource = { kind: "file", value: `${what.name}.wbn` };
  const show = (app: AppSummary) => openApp(app.id).then((id) => id && open(id), (e: unknown) => say(e instanceof Error ? e.message : String(e), true));
  // As every other way an app is got: one offered to the team alone comes to nobody else.
  const mayHave = () => offered(what.did);
  if (pressed) {
    // Answered at once, before Alto looks whether the app is here: how long any of this takes, and what fails in it, is Alto's to say.
    void (async () => {
      await mayHave();
      const { here, have } = await haveOf(what);
      if (here && !here.brought) return show(have?.kind === "update" && (await askToAdd(what, have, asker)) ? await installBundle(bytes as ArrayBuffer, source) : here);
      const app = !here || compareReleases(what.manifest, here) > 0 ? await installBundle(bytes as ArrayBuffer, source, { fromLink: true, by: { name: asker.name, did: asker.bundleId } }) : here;
      // Its file as a link's is (ShareOpen.tsx): the press was in the app that asked, so it waits for one of its own.
      open((await findOrCreateLiveFile(app, (files) => files[0], { from: "link" })).id);
    })().catch((e: unknown) => say(e instanceof Error ? e.message : String(e), true));
  } else {
    await mayHave();
    const { here, have } = await haveOf(what);
    if (!(await askToAdd(what, have, asker))) throw new CloudError("declined", `${what.name} wasn't installed.`);
    // It is installed, whether it opens now or not.
    await show((have?.kind === "same" && here) || (await installBundle(bytes as ArrayBuffer, source)));
  }
  return { name: what.name, did: what.did };
}
