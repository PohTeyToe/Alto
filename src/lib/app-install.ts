// appos.install(bundle): an app hands appOS a signed bundle it made or holds (Bakeoff's Play: an app an agent built), and
// appOS asks the person, in its own prompt, whether to install and open it. The bytes come from the frame, so no URL is
// needed: nothing in a file can be fetched by a browser (decision 18, docs/backend.md "No fetch path to a backend"), so
// an install link (?install=<url>) can't name a bundle a LiveWorker keeps.
//
// The installed app is any other app: its own sandbox origin from its DID, its manifest's appos.network for its
// backend. Only signed bundles: the identity is the publisher's, never one this device makes for it. A bundle whose DID
// is installed already updates that app, as a drop does, which only its publisher's key can sign.
import { installBundle, type AppSummary, type InstalledApp } from "./apps";
import { readBundleMeta } from "./bundle-meta";
import { CloudError } from "./cloud";
import { innerBundle, isSigned, parseSignedBundle } from "./swbn/integrity";
import { readManifest } from "./swbn/manifest";

/** The largest bundle an app may hand over: the cloud's own cap on a bundle. */
export const MAX_INSTALL_BYTES = 32 * 1024 * 1024;

export interface InstallPrompt {
  id: number;
  /** The app asking, as Home shows it. */
  appName: string;
  icon?: string;
  appKey: string;
  /** The app it would install: its name and DID, and whether its backend may reach the network. */
  name: string;
  did: string;
  network: "none" | "some";
  answer: (install: boolean) => void;
}

let queue: InstallPrompt[] = [];
let seq = 0;
const listeners = new Set<() => void>();

export const currentInstallPrompt = (): InstallPrompt | undefined => queue[0];

export function onInstallPrompts(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The prompt's answer; called by PermissionPrompts. Dismissed is a no. */
export function answerInstallPrompt(id: number, install: boolean) {
  const p = queue.find((q) => q.id === id);
  if (!p) return;
  queue = queue.filter((q) => q.id !== id);
  p.answer(install);
  listeners.forEach((fn) => fn());
}

/** What a bundle says it is, read before anything is installed. Throws CloudError for anything that isn't a signed bundle. */
export function describeBundle(bytes: unknown): { name: string; did: string; network: "none" | "some" } {
  if (!(bytes instanceof ArrayBuffer)) throw new CloudError("bad-request", "install(bundle) takes the bundle's bytes (an ArrayBuffer).");
  if (bytes.byteLength > MAX_INSTALL_BYTES) throw new CloudError("too-big", "Bundles are at most 32 MB.");
  const input = new Uint8Array(bytes);
  if (!isSigned(input)) throw new CloudError("unsigned", "Only signed bundles (.swbn) can be installed this way.");
  try {
    const did = parseSignedBundle(input).webBundleId;
    const inner = innerBundle(input);
    const manifest = readManifest(inner);
    const name = readBundleMeta(inner).name?.trim().slice(0, 80) || "An app";
    return { name, did, network: manifest.network === undefined || manifest.network === "none" ? "none" : "some" };
  } catch (e) {
    throw new CloudError("bad-bundle", `Not an app bundle: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * appos.install(bundle) from `asker`'s frame: appOS's prompt, then the install. Resolves with the app installed, or
 * rejects with "declined".
 */
export async function requestInstall(asker: Pick<InstalledApp, "name" | "icon" | "key">, bytes: unknown): Promise<AppSummary> {
  const what = describeBundle(bytes);
  const install = await new Promise<boolean>((resolve) => {
    queue.push({ id: ++seq, appName: asker.name, icon: asker.icon, appKey: asker.key, ...what, answer: resolve });
    listeners.forEach((fn) => fn());
  });
  if (!install) throw new CloudError("declined", `${what.name} wasn't installed.`);
  return installBundle(bytes as ArrayBuffer, { kind: "file", value: `${what.name}.swbn` });
}
