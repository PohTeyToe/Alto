// An app's release key as a file (.altokey), so that its author can go on from another browser. Whoever has the key can
// send updates as the author, so the file is of no use without the password they chose: the key is sealed with
// AES-256-GCM, under a key derived from the password with PBKDF2 (WebCrypto has no memory-hard one). All of it happens
// here: neither the key, the password nor the file goes to the cloud, a log or an error report, and what is thrown here
// is fixed words. A file, in JSON:
//   { alto: "release-key", version: 1, app, did, rounds, salt, iv, sealed }
// `app` and `did` say whose key it is, to ask for the right password; they are public, and bound to the sealed part (its
// additional data), as is everything else outside it. Sealed: { key (PKCS #8), build, publishing }. The number of its
// first publish (`publishing`) finds its public page. The page itself is never in the file: whoever wrote the file could
// name another page of the person who opens it, for them to publish over.
//
// Opening one checks that the key is the one of the DID the file names, then finds what it is for (placeFor): an app
// here with that DID, or the draft whose source ZIP names it (dev-apps.ts zipOf). Its next build goes above every build
// the file and the app here know of. Another browser with the same key knows nothing of this one: its builds may have
// the same numbers, and the higher one wins where an app file is opened.
import { appWithBundleId, listApps, publicationOf, setPublication, updateApp } from "../records/store";
import { buildFiles, createDevApp, giveReleaseKey } from "../../developer/dev-apps";
import { listDevApps } from "../../developer/dev-store";
import { appBytes } from "../bundles/bytes";
import { cleanText } from "../../../../../packages/protocol/src/shown-name";
import { refusePassword } from "./passwords";
import { hasKey, keepKey, signerOf, storedKey, type StoredKey } from "./signing";
import { didKeyFor, parseDid } from "../../../../../packages/app-bundle/src/swbn/identity";
import { fromBase64, toBase64Url, verifySignature } from "../../../../../packages/app-bundle/src/swbn/keys";
import { platformFields, withPlatformFields } from "../../../../../packages/app-bundle/src/swbn/platform-key";
import { parseBuild } from "../../../../../packages/app-bundle/src/swbn/release";

/** OWASP's least for PBKDF2 with SHA-256 is 600,000 (Dec 2026). A file may say more, up to what a phone still does. */
const ROUNDS = 1_000_000;
const MIN_ROUNDS = 600_000;
const MAX_ROUNDS = 10_000_000;
export const KEY_FILE = ".altokey";
/** Far above what a file holds. */
const MAX_FILE_BYTES = 256 * 1024;

/** What a file says before it is opened. Anyone could have written it. */
export interface KeyFile {
  app: string;
  did: string;
  rounds: number;
  salt: string;
  iv: string;
  sealed: string;
}

/** A file's key, checked. */
export interface OpenedKey {
  app: string;
  key: StoredKey;
  publishing?: string;
}

const NOT_A_KEY = "This isn't an Alto release key.";
const NEWER = "This release key is from a newer Alto. Reload this page, then try again.";
const NOT_OPENED = "That password doesn't open this file, or the file is damaged.";

/** Everything outside the sealed part, as it is bound to it. */
const bound = ({ app, did, rounds, salt, iv }: Omit<KeyFile, "sealed">) => new TextEncoder().encode(JSON.stringify(["alto", "release-key", 1, app, did, rounds, salt, iv]));

async function passwordKey(password: string, salt: Uint8Array, rounds: number, use: "encrypt" | "decrypt"): Promise<CryptoKey> {
  // The same letters typed on another system may be other code points.
  const typed = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: rounds }, typed, { name: "AES-GCM", length: 256 }, false, [use]);
}

/** The release key `did` of the app `name`, sealed with `password`, as a file's text. */
export async function sealReleaseKey(did: string, name: string, password: string): Promise<string> {
  const refused = refusePassword(password);
  if (refused) throw new Error(refused);
  const stored = await storedKey(did);
  if (!stored?.privateKey.extractable) throw new Error("This app's release key can't be saved.");
  // A first publish still to come is the same app from either browser (developer/publish-dialog.tsx): its number goes along.
  let { publishing } = await publicationOf(did);
  if (!publishing) await setPublication(did, { publishing: (publishing = crypto.randomUUID()) });
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const file = { app: cleanText(name, 80) ?? "App", did, rounds: ROUNDS, salt: toBase64Url(salt), iv: toBase64Url(iv) };
  const inside = JSON.stringify({ key: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", stored.privateKey))), build: stored.build, publishing });
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(file) as BufferSource }, await passwordKey(password, salt, ROUNDS, "encrypt"), new TextEncoder().encode(inside));
  return `${JSON.stringify({ alto: "release-key", version: 1, ...file, sealed: toBase64Url(new Uint8Array(sealed)) }, null, 2)}\n`;
}

/** A file as it reads before its password. Throws when it is no release key. */
export async function readKeyFile(file: Blob): Promise<KeyFile> {
  try {
    if (file.size > MAX_FILE_BYTES) throw 0;
    const { alto, version, app, did, rounds, salt, iv, sealed } = JSON.parse(await file.text()) as Record<string, unknown>;
    const parsed = typeof did === "string" ? parseDid(did) : undefined;
    if (alto === "release-key" && typeof version === "number" && version > 1) throw NEWER;
    if (alto !== "release-key" || version !== 1 || parsed?.method !== "key" || parsed.key.type !== "p384") throw 0;
    if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) throw 0;
    if (typeof salt !== "string" || fromBase64(salt).length !== 16 || typeof iv !== "string" || fromBase64(iv).length !== 12 || typeof sealed !== "string" || typeof app !== "string") throw 0;
    // As written: its additional data is checked against exactly this.
    if (cleanText(app, 80) !== app) throw 0;
    return { app, did: did as string, rounds, salt, iv, sealed };
  } catch (e) {
    throw new Error(e === NEWER ? NEWER : NOT_A_KEY);
  }
}

/** Opens a file with its password. The key is the DID's, or it throws; nothing is kept yet. */
export async function openKeyFile(file: KeyFile, password: string): Promise<OpenedKey> {
  let inside: { key?: unknown; build?: unknown; publishing?: unknown };
  try {
    const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(file.iv) as BufferSource, additionalData: bound(file) as BufferSource }, await passwordKey(password, fromBase64(file.salt), file.rounds, "decrypt"), fromBase64(file.sealed) as BufferSource);
    inside = JSON.parse(new TextDecoder().decode(opened)) as typeof inside;
  } catch {
    throw new Error(NOT_OPENED);
  }
  const did = parseDid(file.did);
  if (did?.method !== "key") throw new Error(NOT_A_KEY);
  try {
    const privateKey = await crypto.subtle.importKey("pkcs8", fromBase64(String(inside.key)) as BufferSource, { name: "ECDSA", namedCurve: "P-384" }, true, ["sign"]);
    const key: StoredKey = { did: file.did, privateKey, publicRaw: did.key.raw, build: parseBuild(inside.build) };
    // It signs as the DID it says, which is what every app here is known by.
    const said = crypto.getRandomValues(new Uint8Array(32));
    if (didKeyFor(did.key) !== file.did || !(await verifySignature(did.key, await signerOf(key).sign(said), said))) throw 0;
    return { app: file.app, key, ...(typeof inside.publishing === "string" && /^[\w-]{16,64}$/.test(inside.publishing) ? { publishing: inside.publishing } : {}) };
  } catch {
    throw new Error(NOT_A_KEY);
  }
}

/** What a key is for here: an app and a draft, one of them at least. `ask`: what the person answers first, as only they know whose source a draft is. */
export interface KeyPlace {
  /** The draft that gets it, and its name; none: one is made from the app. */
  draft?: string;
  name?: string;
  /** The draft's release key now, which it replaces once they say so. */
  replaces?: string;
  ask?: "source" | "replace";
  /** Its ZIP was saved before the last build signed with the key: what came since isn't in it. */
  older?: boolean;
}

/** Where the key of `did` goes: into the draft they opened it from, else to what here is of that app. `build`: the last one the file knows of. Throws when that is another app's, or nothing is. */
export async function placeFor({ did, app }: Pick<KeyFile, "did" | "app">, from?: string, build = 0): Promise<KeyPlace> {
  const drafts = await listDevApps();
  const draft = from !== undefined ? drafts.find((d) => d.id === from) : (drafts.find((d) => d.releaseKey === did) ?? drafts.filter((d) => d.zipOf === did).at(-1));
  if (from !== undefined && !draft) throw new Error("That draft is gone.");
  if (!draft) {
    if (await appWithBundleId(did)) return {};
    throw new Error(`This key is for ${app}, which isn't here. Open its source ZIP or app file first, then this key again.`);
  }
  if (draft.releaseKey === did) return { draft: draft.id };
  if (draft.zipOf !== undefined && draft.zipOf !== did) throw new Error(`This key is for another app, ${app}.`);
  const last = Math.max(build, (await storedKey(did))?.build ?? 0, (await appWithBundleId(did))?.build ?? 0);
  return { draft: draft.id, name: cleanText(draft.name, 80) ?? "App", replaces: draft.releaseKey, ask: draft.releaseKey ? "replace" : "source", older: draft.zipBuild !== undefined && draft.zipBuild < last };
}

/** Where a draft without a release key may get one that is in this browser: its ZIP says it is that app's source. */
export async function keyHere(id: string): Promise<{ app: string; did: string; home?: string; place: KeyPlace } | undefined> {
  const drafts = await listDevApps();
  const did = drafts.find((d) => d.id === id && !d.releaseKey)?.zipOf;
  if (!did || !(await hasKey(did))) return undefined;
  const home = await appWithBundleId(did);
  const app = cleanText(home?.name ?? drafts.find((d) => d.releaseKey === did)?.name, 80);
  return app === undefined ? undefined : { app, did, home: home?.id, place: await placeFor({ did, app }, id) };
}

/**
 * Keeps an opened key and gives it to its app and its draft, as `place` found them. The draft's id. Each step may be
 * done again, so one that fails halfway is tried again whole.
 */
export async function adoptReleaseKey({ app: name, key, publishing }: OpenedKey, place: KeyPlace): Promise<string> {
  const { did } = key;
  const app = await appWithBundleId(did);
  await keepKey({ ...key, build: Math.max(key.build ?? 0, app?.build ?? 0) || undefined });
  const known = await publicationOf(did);
  // Not the number of another app here: Publish… would put this one on that one's page.
  if (!known.publishing && publishing && !(await listApps()).some((a) => a.bundleId !== did && a.publishing === publishing)) await setPublication(did, { publishing });
  // Made by the person who has its key, wherever that was: it can be published from here.
  if (app) await updateApp(app.id, { signedHere: did, provenance: "created" }, { notify: true });
  if (place.draft) {
    await giveReleaseKey(place.draft, did, place.replaces, app?.id);
    return place.draft;
  }
  if (!app) throw new Error(`${name} was removed meanwhile.`);
  const { files, assets } = buildFiles(new Uint8Array(await appBytes(app)));
  // As its author's files: the DID is written into each build as it is signed.
  for (const at of ["/manifest.webmanifest", "/manifest.json"]) {
    try {
      const manifest = JSON.parse(files[at] ?? "null") as Record<string, unknown> | null;
      const { did: _did, ...alto } = platformFields(manifest) ?? {};
      if (manifest) files[at] = `${JSON.stringify(withPlatformFields(manifest, alto), null, 2)}\n`;
    } catch {
      // Not a manifest that reads: as it is.
    }
  }
  return (await createDevApp(app.name, "empty", { files, assets, release: { releaseKey: did, promotedAppId: app.id } })).id;
}
