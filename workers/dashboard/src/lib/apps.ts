import { copyOf } from "../../app-moves";
import { equal, sha256Hex } from "../../../../packages/app-bundle/src/swbn/digest";
import { readBundleMeta } from "./bundle-meta";
import { APPS, committed, done, KEYS, LIVE_FILES, META, PUBLISHED_PREFIX, REMOVED_PREFIX, req, store, transaction } from "./db";
import { listDevApps } from "../developer/dev-store";
import { createSigningKey, hasKey, signBuild } from "./signing";
import { labelForId, parseDid, type MoveOp, type Trust } from "../../../../packages/app-bundle/src/swbn/identity";
import { isSigned, isWebBundle, namedBundle, parseSignedBundle, toAppBundle } from "../../../../packages/app-bundle/src/swbn/integrity";
import { manifestDid, readManifest, type Api, type Heritage, type ConnectionsInfo, type FramePermission, type ManifestInfo } from "../../../../packages/app-bundle/src/swbn/manifest";
import { compareReleases, releaseLabel } from "../../../../packages/app-bundle/src/swbn/release";
import { bundleHash, verifyBundle, type VerifiedBundle } from "../../../../packages/app-bundle/src/swbn/verify";
import type { UpdateEntry, UpdateMode } from "../../../../packages/app-bundle/src/swbn/updates";
import { createLiveFile, liveFilesOf, type LiveFile } from "./live-files";
import { tabMemo } from "../shell/tabs/tab-memo";
import { limited } from "./answer-limit";
import { hostSilent } from "./read-hosted";
import { appBytes, appManifest, installFrom } from "./hosted";
import { asDidSource, didSource, keepPin, pinnableKey, pinnedSource, pinOf, pinRefuses } from "../apps/install/app-source";
import type { RoleName } from "../../../../packages/app-bundle/src/app-roles";
import type { FolderLook } from "alto-ui/folder";
import { offered } from "../apps/install/offered";
import { CHAT_ENTRY, DRAW_ENTRY, SLOTS, STARTER, STARTERS, TUCKED, slotKeys, standInKeys, starterKey } from "./public-apps";
import { appIcon, type HomeApp } from "../shell/home/home-records";
import { canPublish } from "./publisher";
import { removalLock, removalOf } from "./remove-app";
import { say } from "./say";
import { STORE_ID } from "../shell/tabs/tab-ids";

/** An installed app, kept in the dashboard's IndexedDB. */
export interface InstalledApp {
  id: string;
  /**
   * labelForId of its DID (labelForUrl of its URL for an app from a URL). No app runs on it since AUI-856 (that is
   * runsOn, labelIn the parent's origin): it seeds the icon's colour, names it in error reports, and is runsOn()'s
   * fallback for an app not placed yet.
   */
  key: string;
  /** The app's DID: the signed bundle's manifest's alto.did. */
  bundleId: string;
  /** The did:key of the key in this device's key store that signs it. */
  signedHere?: string;
  /**
   * did:key apps: "created" here (dev apps, alto push) or "imported" as an
   * unsigned .wbn that this device signed. Missing on older installs.
   */
  provenance?: Provenance;
  /**
   * The DIDs of the apps on alto.town it is published as (developer/PublishDialog.tsx), one for each account that published
   * it from here: a DID is one person's. Only this device knows, and keeps them while the app isn't installed (db.ts PUBLISHED_PREFIX). One DID alone from before Dec 25, 2026.
   */
  publishedAs?: string[] | string;
  /** The random number of its first publish, the same whenever it is sent again and in every account's store. */
  publishing?: string;
  name: string;
  /** Icon as a data: URL, from the bundle. Missing means use a monogram. */
  icon?: string;
  /** Where the app came from. Missing on apps installed before it existed. */
  source?: AppSource;
  size: number;
  addedAt: number;
  /**
   * Which install this is: new each time the person installs the app, over the copy here too, which keeps its `id`.
   * An update, a build signed again and an open of its URL keep it. A removal names the install it is of, and never takes another (sameInstall). Missing on one
   * installed before Dec 22, 2026, until it is installed again.
   */
  install?: string;
  /**
   * A link or an address brought it here, not the person (first-open.ts): "new" until they first press in it, then
   * "pressed". Missing on an app they added themselves, and on every app from before Dec 23, 2026.
   */
  fromLink?: "new" | "pressed";
  /**
   * It is only opened, not added: a link or another app brought it, and the person hasn't pressed Add (brought.ts). It has
   * its tab and is in Recents, but isn't on Home or among their apps. Missing once they add it, and on one a link
   * brought before Dec 24, 2026, which is on Home.
   */
  brought?: Brought;
  /** The signed bundle (.wbn). */
  bundle: ArrayBuffer;
  /** SHA-256 of the bundle, hex. */
  hash?: string;
  /** What the app's sandbox origin last confirmed it holds. */
  sandbox?: SandboxState;
  /** The last error the sandbox reported, such as a failed verification. */
  problem?: string;
  /** The signed manifest's "version" (display text when `build` is set). */
  version?: string;
  /** The signed manifest's alto.build: what orders updates. */
  build?: number;
  /** The signed manifest's alto.update: where newer builds are listed (the "stable" channel). */
  updateUrl?: string;
  /** The signed manifest's alto.home: the app opens on its home file (src/lib/files.ts). */
  home?: true;
  /** The signed manifest's alto.permissions: what its frame is delegated (swbn/manifest.ts). */
  permissions?: FramePermission[];
  /** The signed manifest's alto.apis: the Alto APIs it may use. Undefined for a manifest from before it (swbn/manifest.ts declares). */
  apis?: Api[];
  /** The signed manifest's alto.network: what its backend may fetch, shown in App info (workers/cloud/egress.ts). */
  network?: "public" | string[];
  /** The signed manifest's alto.embeddable: its pages other apps may show inside theirs (src/runtime/sandbox/embeds.ts). */
  embeddable?: string[];
  /** The signed manifest's alto.embeddableFiles: other apps may show its files inside theirs, read-only (src/runtime/sandbox/embed-file.ts). */
  embeddableFiles?: true;
  /** The signed manifest's alto.movesIn: this build moves in what its frame kept for a device file (src/lib/files.ts moveToHost). */
  movesIn?: true;
  /** The signed manifest's alto.connections: what the app uses through Alto. */
  connections?: ConnectionsInfo;
  /** The apps whose pages or files it showed inside its own here (alto.embed, alto.embedFile), by DID: no manifest says so. */
  shows?: string[];
  /** The signed manifest's alto.roles: the OS roles it can fill, which Settings offers it for (packages/app-bundle/src/app-roles.ts). */
  roles?: RoleName[];
  /** The signed manifest's alto.multiple: the picker picks several files, saved as a workspace (src/files/picker/picker.ts). */
  multiple?: true;
  /** The signed manifest's alto.extension: shown after its files' names, never part of them. An app without one may keep files too (live-files.ts isAppItself). */
  extension?: string;
  /** The signed manifest's alto.startPage: it draws its own start page, so without a file it runs (src/start). */
  startPage?: true;
  /** The signed manifest's alto.placement: "server" when its files work best on an always-on host (the New dialog warns on a device). */
  placement?: "server";
  /** The signed manifest's alto.channels: more feeds by name, like beta. */
  channels?: Record<string, string>;
  /** The signed manifest's alto.heritage: the apps it was forked from, oldest first. Shown as credit, nothing more. */
  heritage?: Heritage[];
  /** OS updates for this app (src/apps/updates/updates.ts). */
  updates?: UpdateState;
  /** A whole update queued for the next launch. Hosted updates store only `updates.pending` metadata. */
  pendingBundle?: ArrayBuffer;
  /**
   * An app from a URL (src/lib/remote.ts): `bundleId` is the URL, `bundle`
   * is empty, and the sandbox serves the URL's server. No signature, no
   * updates (it is always what the server serves), no cloud backend.
   */
  remote?: { url: string; start: string };
  /**
   * An app its host serves (src/lib/hosted.ts): a signed bundle read from this URL (one streamed GET when cold, by range
   * for the gaps) and checked against its signed head (packages/app-bundle/src/swbn/range.ts). `bundle` is empty: the code stays
   * on its host, and the sandbox caches each file it checks, so the app opens offline once it has run. Its identity is
   * the DID that signed it, as for any bundle, and its backend, LiveWorkers and updates work as for an installed app.
   */
  bundleUrl?: string;
  /** An app its host serves: its build hash, what hosts and share links call its hash. */
  bundleHash?: string;
  /**
   * An app its host serves, from an "Open by URL" of a .wbn: a new version is whatever the URL serves next, so each
   * launch reads its head again. Otherwise the URL is pinned to `bundleHash` and updates come from the app's feed.
   */
  followsUrl?: true;
  /** An app its host serves: its signed manifest as read when it was opened (there are no bytes here to read it from). */
  manifest?: ManifestInfo;
  /**
   * The label of the origin the app runs on in this Alto: labelInSalted(bundleId, Alto's origin, this install's salt),
   * or labelIn(bundleId, Alto's origin) for an app that doesn't salt (src/lib/origins.ts). Missing or any other: an old
   * label, which bootTarget places anew before the app boots.
   */
  runsOn?: string;
  /**
   * What its sandbox origin checks its keys against, kept here (swbn/identity.ts Trust): the identity the sandbox last
   * verified, with the DID's keys and when its DID was last read. Sent with every boot (sandboxTrust); the boot page
   * answers with the next. It outlives the origin's data. (Which builds may run there, the origin keeps itself.)
   */
  trust?: Trust;
  /** A draft apps may change (alto.drafts), as it runs in Developer: what Alto calls them. Never on an app kept here. */
  changedBy?: string;
  /**
   * A move of the app to another DID this device is carrying out: one the host committed (src/lib/did-moves.ts), or, to
   * a did:key, an app made here moving to its new key (src/lib/device-moves.ts). `error`: why its last try failed; and
   * `retryAt`, a did:key's, when it is tried again. Until it finishes the app stays on `from`.
   */
  moving?: { from: string; to: string; proof?: string; op?: MoveOp; error?: string; retryAt?: number };
  /**
   * Every DID the app ran as before the one it runs as now, oldest first (src/lib/did-moves.ts): the copy of each keeps
   * the app's data from then until the app is removed, which erases them (origins.ts formerOriginsOf). Read it with
   * movedFromOf: a record from before Dec 19, 2026 has the last one alone, as a string.
   */
  movedFrom?: string[] | string;
  /**
   * Records from Dec 18 and 19, 2026 (c00c92751) also kept each origin a relabel or a DID move left; only the DIDs they
   * name are read (movedFromOf), the origins and keys being found again from those. Never written now.
   */
  formerOrigins?: { bundleId?: unknown }[];
}

/** Every DID `app` ran as before its own, oldest first: movedFrom, as the record has it in any of its shapes. */
export function movedFromOf(app: Pick<InstalledApp, "bundleId" | "movedFrom" | "formerOrigins">): string[] {
  const moved = typeof app.movedFrom === "string" ? [app.movedFrom] : Array.isArray(app.movedFrom) ? app.movedFrom : [];
  const kept = (app.formerOrigins ?? []).flatMap((o) => (typeof o?.bundleId === "string" ? [o.bundleId] : []));
  return [...new Set([...kept, ...moved])].filter((did) => typeof did === "string" && did !== app.bundleId);
}

/**
 * What the app's boot page checks its keys against (InstalledApp.trust). An app from before the shell kept one: no
 * identity, so the sandbox reads and checks the bundle as on a first install. That path goes
 * after Dec 19, 2026: `trust` becomes required. Which builds may
 * run there is the origin's own record (workers/sandbox/src/boot.ts checkRan).
 */
export function sandboxTrust(app: Pick<InstalledApp, "trust">): Trust {
  return app.trust ?? {};
}

/** True if the app's code isn't kept here: an app from a URL, or an app its host serves. */
export function bundleless(app: Pick<InstalledApp, "remote" | "bundleUrl">): boolean {
  return !!app.remote || !!app.bundleUrl;
}

/** What Alto knows about an app's updates. */
export interface UpdateState {
  /** auto (the default) installs updates, ask offers them, off never checks. */
  mode?: UpdateMode;
  /** When the update manifest was last fetched, successful or not. */
  lastCheck?: number;
  /** The feed check that started last, in any window (updates.ts checkForUpdate): only its answer is kept. */
  check?: string;
  /** Why the last check or update failed; the installed version stays. */
  lastError?: string;
  /**
   * The channel this device follows: a name from the manifest's
   * alto.channels. Missing (or "stable") is alto.update.
   */
  channel?: string;
  /** A feed URL typed in App info ("Custom feed URL…"); wins over `channel`. */
  customFeed?: string;
  /** An offered build. */
  available?: UpdateEntry;
  /** The highest build `feed` listed when it was last read (updates.ts aheadOfFeed). */
  newest?: { feed: string; build?: number };
  /**
   * A verified update queued for the next launch. Hosted builds keep their URL (`src`). `name` and `icon` are the
   * build's own (asQueued); no name on one queued before Dec 23, 2026.
   */
  pending?: { version: string; build?: number; hash: string; src?: string; name?: string; icon?: string };
  /** The last update that was applied. */
  updated?: { from?: string; fromBuild?: number; version: string; build?: number; at: number };
  /**
   * A newer build whose alto.network lists hosts the installed one doesn't (`hosts`, "public" for any): held until
   * the person allows it as the app opens (updates.ts askHeld). `from` and `src` say where it is installed from then.
   */
  held?: { version: string; build?: number; hash: string; hosts: string[]; from: "feed" | "host" | "cloud"; src: string; allowed?: true };
}

/** What the sandbox origin verified, as it reported it. */
export interface VerifiedSummary {
  id: string;
  method: "key" | "web" | "plc";
  verifiedAt: number;
  signers: string[];
}

interface SandboxState {
  origin: string;
  hash: string;
  primaryPath: string;
  identity?: VerifiedSummary;
  /** The build the origin serves, as the boot page checked it: a quick open asks for this one only (sandbox.ts). */
  bundleHash?: string;
}

/**
 * Where the app came from and how it behaves under updates (src/apps/install/app-source.ts): "did", its DID for an app
 * got from a URL, the store or an upload with a feed to follow; a dropped or picked file with none (browsers expose
 * only its name), an `alto push` slot, a promoted dev app's name, or "Fork of <name>" for a fork made here
 * (src/apps/fork/fork.ts); or "url", an app from a URL (a server's, no DID). Installs before AUI-964 may store a signed app's
 * URL or file name: read as its DID (stored()).
 */
export interface AppSource {
  kind: "file" | "url" | "did" | "push" | "dev" | "fork";
  value: string;
  /**
   * A fork made here: the DID of the app it was forked from, as the shell wrote it down when it made the fork
   * (src/apps/fork/fork.ts). This record, never the bundle's own alto.heritage, says whose fork an app is (file-fork.ts).
   */
  of?: string;
}

/** How an app that is only opened came here (InstalledApp.brought), last. `by`: the app that handed it over (app-install.ts); none for a link. */
export interface Brought {
  at: number;
  /** A link or an app brought it, or a try. None: from before Dec 26, 2026, noon PT. */
  as?: "link" | "try";
  by?: { name: string; did: string };
  /** The person closed its bar. */
  quiet?: true;
  /** They were told, as its tab closed, how long it stays. */
  told?: true;
}

export type AppSummary = Omit<InstalledApp, "bundle" | "pendingBundle"> & {
  /** Its manifest's description: what the app is, in a line. Read from the bundle for the list, never stored. */
  description?: string;
};

/**
 * Where an app came from, as App info shows it (src/apps/install/app-source.ts): its DID for an app got from a URL, the store
 * or an upload with a feed; "Uploaded file" for an upload with none; else what it was (a push slot, a dev app, a fork, a
 * server's URL), falling back to its name.
 */
export function sourceLabel(app: Pick<InstalledApp, "name" | "source">): string {
  if (app.source?.kind === "file") return "Uploaded file";
  return app.source?.value || app.name;
}

/**
 * A build made on this machine: an `alto push` slot (or an `alto dev` slot, which it pushed before it served its builds
 * itself, pages/DevRun.tsx), or a Dev page app. Its tab says "dev".
 */
export function isDevBuild(app: Pick<InstalledApp, "source">): boolean {
  return app.source?.kind === "push" || app.source?.kind === "dev";
}

/** The id of an app `alto dev` serves starts with this (dev-run.ts). */
export const DEV_RUN = "dev-run-";

/** Whether an app is one `alto dev` serves: half-written, on its developer's own page. */
export const isDevRun = (app: Pick<InstalledApp, "id">): boolean => app.id.startsWith(DEV_RUN);

type Provenance = "created" | "imported";

/** Pushes, dev apps and forks are made here; files and URLs come from elsewhere. */
function madeHere(source: AppSource | undefined): boolean {
  return source?.kind === "push" || source?.kind === "dev" || source?.kind === "fork";
}

function provenanceFor(source: AppSource | undefined): Provenance {
  return madeHere(source) ? "created" : "imported";
}

/** A file name for an app's bundle: "<name>-<version>-build-<build>.wbn", without what it doesn't have. */
export function appFileName(app: Pick<AppSummary, "name" | "version" | "build">): string {
  const slug = app.name.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "app";
  return `${[slug, app.version, app.build && `build-${app.build}`].filter(Boolean).join("-")}.wbn`;
}

/**
 * Saves the app's stored bundle, unchanged: the bundle its origin verified.
 * A did:key app keeps its DID and origin wherever it is installed next. Its author, about to hand it out, hears that only
 * the key here can sign an update of it.
 */
export async function downloadApp(id: string): Promise<void> {
  const app = await getApp(id);
  if (!app) throw new Error(`No installed app with id ${id}`);
  // An app its host serves: its bundle from there, checked.
  const bytes = await appBytes(app);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = appFileName(app);
  document.body.append(a);
  a.click();
  a.remove();
  if (app.signedHere && canPublish(app)) say("Updates for this app can only come from this browser.");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function readMetaOrThrow(bundle: Uint8Array) {
  try {
    return readBundleMeta(bundle);
  } catch (error) {
    throw new Error(
      `Not a valid Web Bundle: ${error instanceof Error ? error.message : error}`,
    );
  }
}


/**
 * The sandbox's install checks (verifyBundle, swbn/verify.ts), run by the shell on a signed bundle before it is stored
 * or offered in a prompt: every signature valid, alto.did its DID, a release a sandbox runs, and a signer among the
 * keys its DID lists now (the did:key itself, or the did:web or did:plc document). The sandbox checks again, against
 * the keys its DID lists then, before it runs anything.
 */
export async function verifySigned(bytes: Uint8Array): Promise<VerifiedBundle> {
  const did = parseSignedBundle(bytes).did;
  if (!parseDid(did)) throw new Error(`"${did}" is not a supported DID (did:key, did:web or did:plc).`);
  return verifyBundle(bytes);
}

/**
 * Turns dropped, fetched or pushed bytes into a signed bundle with a
 * supported DID. Unsigned .wbn files are signed here with a new key (or
 * `reuseKey`, the did:key of the app being updated). Every bundle then
 * passes the sandbox's install checks (verifySigned), so nothing reaches the
 * store that its sandbox would refuse for who signed it. `verified` is that
 * check's answer for these same signed bytes, when the caller ran it already
 * (an update, checked before its sandbox stores it: stage in updates.ts).
 */
async function prepare(bytes: Uint8Array, reuseKey?: string, verified?: VerifiedBundle) {
  let bundle = bytes;
  let signedHere: string | undefined;
  if (!isSigned(bytes)) {
    if (!isWebBundle(bytes)) throw new Error("Not an app bundle (.wbn).");
    // An unsigned bundle names a key this device holds only as the update of that key's app (reuseKey): anyone can
    // write any alto.did, and signed here it would run as that app, with its data and grants (AUI-888).
    const declared = manifestDid(bytes);
    if (declared && declared !== reuseKey) {
      throw new Error(
        `This app's manifest says it is ${declared} (alto.did). Install the bundle its publisher signed, or remove alto.did to install it as your own app.`,
      );
    }
    // Each bundle signed here is the next build of its key (signBuild), as `alto dev` does.
    signedHere = reuseKey ?? (await createSigningKey());
    bundle = await signBuild(bytes, signedHere);
  }
  const { inner, identity, manifest } = verified ?? (await verifySigned(bundle));
  // A did:key app whose key this device holds (a promoted dev app).
  if (!signedHere && identity.method === "key" && (await hasKey(identity.id))) signedHere = identity.id;
  const data = toBuffer(bundle);
  const { name, icon } = readMetaOrThrow(inner);
  const [key, hash] = await Promise.all([labelForId(identity.id), sha256Hex(data)]);
  return {
    fields: { key, bundleId: identity.id, signedHere, bundle: data, hash, size: data.byteLength, icon, ...manifestFields(manifest) },
    signedNow: !isSigned(bytes),
    name,
    manifest,
  };
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function fileName(source: AppSource) {
  return source.value.replace(/[?#].*$/, "").replace(/^.*\//, "").replace(/\.s?wbn$/i, "");
}

/**
 * The app by the name and icon of its queued update, which it opens as: what Home, Search and every list show, as the
 * App Store does. An open file's tab keeps the installed build's until it moves, as its page still says that name.
 */
export function asQueued<T extends Pick<InstalledApp, "name" | "icon" | "updates">>(app: T): T {
  const pending = app.updates?.pending;
  return pending?.name ? { ...app, name: pending.name, icon: pending.icon } : app;
}

function summarize(app: InstalledApp): AppSummary {
  const { bundle: _, pendingBundle: __, ...summary } = asQueued(app);
  const description = appManifest(app).description;
  return description ? { ...summary, description } : summary;
}

/** Why an app comes here that the person doesn't add: a "link" or a shared file brings it (first-open.ts), another app does, which this names (app-install.ts), or it is a "try" of one of the store's (other-apps.ts openedOther). */
export type Opened = "link" | "try" | { name: string; did: string };
/** Whether it is on the person's Home from another device, hidden there or not, in what this browser has of that (home-sync.ts). Not one they just removed. */
export const fromOtherDevice = ({ away = [], removed = [] }: Pick<SavedHome, "away" | "removed">, did: string): boolean => away.some(({ key, app }) => !removed.includes(key) && copyOf([{ bundleId: app.did }], did));
/**
 * The marks of one that comes so (first-open.ts, brought.ts), also where it is here already (`had`): what it is never
 * hangs on which came first. One the person has stays theirs, and a link to one on their Home from another device opens
 * theirs. A try never adds it here, nor takes it from a link that opened it.
 */
export function broughtMarks(home: SavedHome, did: string, opened: Opened, had?: Pick<InstalledApp, "brought">): Pick<InstalledApp, "fromLink" | "brought"> {
  if (had && (!had.brought || opened === "try")) return {};
  const theirs = opened !== "try" && fromOtherDevice(home, did);
  return { ...(!had && { fromLink: "new" as const }), brought: theirs ? undefined : { at: Date.now(), ...had?.brought, as: opened === "try" ? opened : "link", by: typeof opened === "object" ? opened : undefined } };
}
/** A link or another app opens an app that is here already, with no build of it to get: its marks as for one it brings. */
export async function openedHere(id: string, opened: Exclude<Opened, "try">): Promise<void> {
  const [app, home] = await Promise.all([getApp(id), getHomeLayout()]);
  if (app?.brought) await updateApp(id, broughtMarks(home, app.bundleId, opened, app), { notify: true, when: (a) => !!a.brought });
}

/**
 * Brings an app's code in. A signed bundle whose id is already here updates
 * that app instead, so its origin and data stay.
 * It makes no file: opening the app does (src/lib/files.ts).
 */
export async function installBundle(bytes: ArrayBuffer, source: AppSource, { opened }: { opened?: Opened } = {}): Promise<AppSummary> {
  const input = new Uint8Array(bytes);
  if (isSigned(input)) {
    const id = parseSignedBundle(input).did;
    const existing = await appToInstallOver(id);
    if (existing) {
      return replaceBundle(existing.id, bytes, source, { installing: true, opened });
    }
    const moved = await movedFrom(id);
    if (moved) return moved;
  }
  const { fields, signedNow, name, manifest } = await prepare(input);
  const app: InstalledApp = {
    id: crypto.randomUUID(),
    ...fields,
    provenance: signedNow
      ? provenanceFor(source)
      : fields.bundleId.startsWith("did:key:") && (source.kind === "push" || source.kind === "dev")
        ? "created"
        : undefined,
    name: name ?? fileName(source),
    // A file this device signed stays a file: dropping the same one again finds it (alreadyHere).
    source: fields.signedHere ? source : didSource(source, fields.bundleId, manifest.update),
    addedAt: Date.now(),
    install: crypto.randomUUID(),
    ...(opened ? broughtMarks(await getHomeLayout(), fields.bundleId, opened) : {}),
  };
  Object.assign(app, await (await import("./origins")).newPlacement(app));
  // Another install of this DID got here first (a second open, another tab): this build updates that app instead.
  const same = await addApp(app);
  if (same) return replaceBundle(same.id, bytes, source, { installing: true, opened });
  return summarize(app);
}

/** The app here that moved from this DID, as it moved (did-moves.ts): a build of the old DID installs nothing over it. */
async function movedFrom(did: string): Promise<AppSummary | undefined> {
  const { app } = await (await import("./did-moves")).movedApp(did);
  return app && app.bundleId !== did ? app : undefined;
}

/**
 * Adds a new app's record, unless one with its DID got here since the caller looked (another tab, a second open of
 * the same app): checked and written in one transaction, so a DID is one app here. Returns that app, else undefined.
 * Every install of an app that isn't here comes through it, so here the app is back on Home if removing it (removeApp)
 * took its icon off: one a link brought (first-open.ts) only once the person adds it. What it was published as before a
 * removal is on `app` again too.
 */
export async function addApp(app: InstalledApp): Promise<InstalledApp | undefined> {
  const tx = await transaction([APPS, META], "readwrite");
  const written = done(tx);
  const same = (await readApps(tx.objectStore(APPS))).find((a) => a.bundleId === app.bundleId);
  if (!same) {
    const published = PUBLISHED_PREFIX + app.bundleId;
    Object.assign(app, await req(tx.objectStore(META).get(published)));
    tx.objectStore(META).delete(published);
    tx.objectStore(APPS).put(app);
    if (!app.fromLink) await putHidden(tx.objectStore(META), standInsOf(app), "shown");
  }
  await written;
  if (same) return same;
  notifyAppsChanged();
  return undefined;
}

/**
 * Keeps an app on the feed it was following when a new build moves that
 * feed into alto.channels: an app installed from a feed that is now the
 * "dev" channel stays on "dev". Undefined when nothing changes.
 */
function followChannel(
  existing: Pick<InstalledApp, "updateUrl" | "updates">,
  manifest: { update?: string; channels?: Record<string, string> },
): Pick<UpdateState, "channel"> | undefined {
  if (existing.updates?.channel || existing.updates?.customFeed) return undefined;
  const old = existing.updateUrl;
  if (!old || old === manifest.update) return undefined;
  const name = Object.entries(manifest.channels ?? {}).find(([, url]) => url === old)?.[0];
  return name ? { channel: name } : undefined;
}

/**
 * Replaces an installed app's bundle, keeping its id and place on the home
 * screen. An unsigned bundle is signed with the app's own key, so a key app
 * keeps its origin and data. Open copies of the app reload. A build of the
 * same DID no newer than the installed one goes in only when the app's copy
 * would run it (updates.ts copyTakes: its floor, alto.minimumBuild): else it
 * would only break the app.
 * `staged`: a bundle the app's copy took already (updates.ts stage, which checks it against its floor and stores it),
 * with verifySigned's answer for it: neither verified nor put to the copy again.
 * `over`: the hash of the build it was made from; an app that has another by now keeps that one. When that is this very
 * build (another window put it in first), there is nothing left to do.
 * `installing`: the person installs it, so it is a new install (InstalledApp.install); `opened`: it comes without
 * that (broughtMarks).
 */
export async function replaceBundle(
  id: string,
  bytes: ArrayBuffer,
  source?: AppSource,
  { staged, over, installing = false, opened }: { staged?: VerifiedBundle; over?: string; installing?: boolean; opened?: Opened } = {},
): Promise<AppSummary> {
  // An update or a move (staged) doesn't wait for a removal, as saveHosted's doesn't: it only rewrites the record, which
  // the removal then deletes all the same, and a move holds the lock the removal's erase waits on (did-moves.ts).
  const existing = staged ? await getApp(id) : await appStillHere(id);
  if (!existing) throw new Error(`No installed app with id ${id}`);
  const input = new Uint8Array(bytes);
  if (!isSigned(input) && !existing.signedHere) {
    throw new Error(
      `${existing.name}'s updates must be signed by its publisher, and this bundle isn't signed.`,
    );
  }
  // A pinned app takes only its key's builds (src/apps/install/app-source.ts), asked before its copy sees this one.
  const refused = isSigned(input) ? pinRefuses(existing, parseSignedBundle(input)) : undefined;
  if (refused) throw new Error(refused);
  const { fields, signedNow, name, manifest } = await prepare(input, existing.signedHere, staged);
  const hasIt = (app: InstalledApp) => over !== undefined && app.hash === fields.hash && app.bundleId === fields.bundleId;
  if (over !== undefined && existing.hash !== over) {
    if (hasIt(existing)) return summarize(existing);
    throw new Error(`${existing.name} got another build meanwhile; it keeps that one.`);
  }
  // A build of a DID it moved from (one signed just before the move) would put it back on the copy it left.
  if (movedFromOf(existing).includes(fields.bundleId) || (existing.moving?.to === existing.bundleId && existing.moving.from === fields.bundleId)) {
    throw new Error(`${existing.name} moved to a new identity, and this build is signed as its old one.`);
  }
  if (fields.bundleId === existing.bundleId && fields.hash !== existing.hash) {
    // Another build of the app: only one its copy may run (its floor, from alto.minimumBuild, and one bundle per build
    // number that ran there), which the copy says; the Dev page's promotions, each a new build, and a feed update the
    // copy staged go in without asking again. One installed before builds (build 0) takes any build.
    if (existing.build !== undefined && source?.kind !== "dev" && !staged) {
      await (await import("../apps/updates/updates")).copyTakes(existing, fields.bundle).catch((error: unknown) => {
        throw new Error(`${existing.name} ${releaseLabel(manifest)} can't replace ${releaseLabel(existing)}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }
  // Read before the transaction it is written in, which no other wait may come into.
  const home = opened && (await getHomeLayout());
  /** The app as this build makes it, over its record `base`: its settings (updates' mode, trust) are the record's. */
  const of = (base: InstalledApp): InstalledApp => ({
    ...base,
    // Another id is another app, on another origin (placed below).
    ...(fields.bundleId !== base.bundleId ? { runsOn: undefined, trust: undefined } : {}),
    ...fields,
    provenance:
      base.provenance ??
      (signedNow ? provenanceFor(source ?? base.source) : undefined),
    name: name ?? base.name,
    source: source ? (fields.signedHere ? source : keepPin(base.source, didSource(source, fields.bundleId, manifest.update))) : base.source,
    ...(installing ? { install: crypto.randomUUID(), ...(home ? broughtMarks(home, fields.bundleId, opened!, base) : { fromLink: undefined, brought: undefined }) } : {}),
    sandbox: undefined,
    problem: undefined,
    // A re-push or a newer install supersedes what updates had found.
    updates: (base.updates || followChannel(base, manifest)) && {
      ...base.updates,
      ...followChannel(base, manifest),
      available: undefined,
      newest: undefined,
      pending: undefined,
    },
    pendingBundle: undefined,
    // The bundle is here now: no longer read from its host.
    bundleUrl: undefined,
    bundleHash: undefined,
    followsUrl: undefined,
    manifest: undefined,
  });
  const placement = fields.bundleId !== existing.bundleId ? await (await import("./origins")).newPlacement(of(existing)) : undefined;
  // Written over the record as it is now, in one transaction: one removed meanwhile stays removed, one another build
  // replaced meanwhile keeps that build, and a setting changed meanwhile (updates Off) stays.
  const write = async () => {
    const s = await store("readwrite");
    const current = (await req(s.get(id))) as InstalledApp | undefined;
    if (!current) throw new Error(`${existing.name} was removed while its new build was going in.`);
    if (current.hash !== existing.hash && hasIt(current)) return summarize(current);
    if (current.hash !== existing.hash) throw new Error(`${existing.name} got another build while this one was going in; it keeps that one.`);
    const app = { ...of(current), ...placement };
    await committed(s.put(app));
    notifyAppsChanged();
    if (current.brought && !app.brought && !opened) await showOnHome([id]);
    return summarize(app);
  };
  return staged ? write() : removalLock(id, write);
}

/**
 * Installs a bundle, or updates the app with the same id, else the one from
 * the same source (same `alto push` slot). Returns whether it updated.
 */
export async function installOrUpdate(
  bundle: ArrayBuffer,
  source: AppSource,
): Promise<{ app: AppSummary; updated: boolean }> {
  const apps = await readApps();
  const bytes = new Uint8Array(bundle);
  const id = isSigned(bytes) ? parseSignedBundle(bytes).did : undefined;
  const match =
    (id && apps.find((a) => a.bundleId === id)) ||
    apps.find(
      (a) =>
        a.source?.kind === source.kind &&
        a.source.value === source.value,
    );
  // One removed meanwhile is installed afresh.
  const here = match && (await appStillHere(match.id));
  if (here) return { app: await replaceBundle(here.id, bundle, source), updated: true };
  return { app: await installBundle(bundle, source), updated: false };
}

/**
 * Adds the app whose bundle is at a URL (the App Store, install links, an agent's install). Its host serves it: read by
 * range, nothing downloaded (src/lib/hosted.ts). Downloaded and installed whole only from a URL its sandbox can't read
 * (servedFrom).
 */
export async function installFromUrl(url: string): Promise<AppSummary> {
  return installFrom(new URL(url, location.href).href, { allowed: offered });
}

/**
 * Brings in a .wbn file, however it came (dropped, picked, opened with installed Alto): a new app, or a newer build of
 * one here (`added`). A file that brings nothing new (the build that is here, an older one, or one of the DID the app moved
 * from) leaves the app as it is. An app with a problem takes its own file again, which may mend it: replaceBundle still asks its copy.
 */
export async function installFromFile(file: File): Promise<{ app: AppSummary; added: boolean }> {
  if (!/\.wbn$/i.test(file.name)) throw new Error("Only app bundles (.wbn) can be opened.");
  const bytes = await file.arrayBuffer();
  const source: AppSource = { kind: "file", value: file.name };
  const here = await alreadyHere(bytes);
  const input = new Uint8Array(bytes);
  const moved = here && isSigned(input) && parseSignedBundle(input).did !== here.bundleId;
  if (here && (moved || !here.problem)) {
    // Brought by a link before, it is one they added now.
    await (await import("./first-open")).addedByPerson(here.id);
    return { app: summarize(here), added: false };
  }
  // A file is as good as a link to it: one of an app offered to the team alone is refused the same.
  if (!here && isSigned(input)) await offered(parseSignedBundle(input).did);
  return { app: here ? await replaceBundle(here.id, bytes, source, { installing: true }) : await installBundle(bytes, source), added: true };
}

/**
 * The app here that this file is of, when it has this build or a newer one, a problem, or moved from the file's DID. An older build is checked as an install checks it, so a broken
 * file still says why. An unsigned file names no app: only the very file this device signed before is that app, never
 * another one, whatever its name says.
 */
async function alreadyHere(bytes: ArrayBuffer): Promise<InstalledApp | undefined> {
  const input = new Uint8Array(bytes);
  if (isSigned(input)) {
    const signed = parseSignedBundle(input);
    const here = await appToInstallOver(signed.did);
    if (!here) {
      const moved = await movedFrom(signed.did);
      return moved && appWithBundleId(moved.bundleId);
    }
    if (here.problem) return here;
    if (here.hash === (await sha256Hex(bytes)) || (here.bundleHash && here.bundleHash === (await bundleHash(bytes)))) return here;
    if (compareReleases(readManifest(signed.bundle), here) >= 0) return undefined;
    await verifySigned(input);
    return here;
  }
  // One that names a DID is refused, or is its own app's (prepare).
  if (!isWebBundle(input) || manifestDid(input)) return undefined;
  const signedHere = (await readApps()).filter((a) => a.signedHere && a.source?.kind === "file" && isSigned(new Uint8Array(a.bundle)));
  if (!signedHere.length) return undefined;
  const { buildRewriter } = await import("../../../../packages/app-bundle/src/pack");
  const rewrite = buildRewriter(input);
  for (const app of signedHere) {
    // As signBuild packed it for that app.
    const packed = namedBundle(rewrite && app.build !== undefined ? rewrite(app.build) : input, app.signedHere!);
    if (!equal(packed, toAppBundle(new Uint8Array(app.bundle)))) continue;
    const here = await appStillHere(app.id);
    if (here) return here;
  }
  return undefined;
}

/**
 * Opens an app file (a .wbn opened with Alto): no install step.
 * Its code is brought in as a drop's is, and the app's most recent live file opens, or a new one
 * in Recent. Returns the live file's id.
 */
export async function openFile(file: File): Promise<string> {
  const { app } = await installFromFile(file);
  const liveFile = (await liveFilesOf(app.id))[0] ?? (await createLiveFile(app, { from: "file" }));
  return liveFile.id;
}

/**
 * A stored app as read: one installed before alto.network lost "none" may hold it, which lists no host; one installed
 * before AUI-964 holds the URL or file name it came from, which is its DID where it follows a feed (asDidSource).
 */
const stored = (app: InstalledApp): InstalledApp => {
  const network = (app.network as unknown) === "none" ? [] : app.network;
  const source = asDidSource(app);
  return network === app.network && source === app.source ? app : { ...app, network, source };
};

/** Every app, as stored() reads it: the one read path. In `apps` when given (a store of a transaction already open). */
async function readApps(apps?: IDBObjectStore): Promise<InstalledApp[]> {
  return ((await req((apps ?? (await store("readonly"))).getAll())) as InstalledApp[]).map(stored);
}

/** The app here with this bundle id (its DID), from a fresh read: install decides replace or add by it, never by a memo. */
export async function appWithBundleId(bundleId: string): Promise<InstalledApp | undefined> {
  return (await readApps()).find((a) => a.bundleId === bundleId);
}

/**
 * The app here with this DID, for an install that goes over it (installBundle, hosted.ts saveHosted, remote-apps.ts
 * openRemoteApp); by its id, appStillHere. One being removed (Home's Remove) is erased and then deleted, with whatever is written over it
 * meanwhile: its removal ends first, and the app is looked up again, gone or back where the removal failed.
 */
export async function appToInstallOver(bundleId: string): Promise<InstalledApp | undefined> {
  const app = await appWithBundleId(bundleId);
  const removing = app && removalOf(app.id);
  if (!removing) return app;
  await removing;
  return appWithBundleId(bundleId);
}

const appsMemo = tabMemo("apps", async (): Promise<AppSummary[]> => {
  const tx = await transaction([APPS, META], "readonly");
  const [all, home] = await Promise.all([readApps(tx.objectStore(APPS)), homeIn(tx.objectStore(META))]);
  return sortApps(all.map(summarize), home);
});

const invalidateAppsCache = appsMemo.invalidate;
/** A list read before an app came or went is read again (home-sync.ts). */
export const invalidateApps = appsMemo.invalidate;

/** After an app is installed or removed: every shell tab's list reads afresh and onAppsChanged runs. */
export const notifyAppsChanged = appsMemo.notify;

/** Calls `fn` whenever an app is installed or removed, in any shell tab. */
export const onAppsChanged = appsMemo.onChange;

/** Installed app summaries in home-screen order, memoized in memory until an app record changes in any tab. */
export const listApps = appsMemo.get;

/** Orders apps as Home has them: those never placed by when they came. */
function sortApps(apps: AppSummary[], saved: SavedHome): AppSummary[] {
  const names = iconNames(apps.filter((a) => !a.brought));
  const byKey = new Map([...apps].sort((a, b) => a.addedAt - b.addedAt).map((a) => [names.get(a.id) ?? a.id, a]));
  return placed([...byKey.keys()], renamed(saved, names)).map((key) => byKey.get(key)!);
}

/**
 * The icons Home adds by itself, in this order, which stand at its end until the person moves them: the store, and two of the
 * store's apps, Browse and Alto examples. Browse is for everyone, signed in or not (public-apps.ts BROWSE_ENTRY);
 * the other two are the store's members'. Agents, Developer and Settings have no icon on Home, in any view: Agents is in the sidebar,
 * Settings in the account's menu, Developer is Create's and Quick Open's.
 */
const LAST = [STORE_ID, "browse", "examples"];
/** What a saved layout may call the icons of these apps, to the key each has: one of SLOTS has the slot's, any other its id, and one placed before it was here has its name in the account (home-sync.ts), or was a starter's. */
export function iconNames(apps: readonly AppSummary[]): Map<string, string> {
  const slots = slotKeys(apps);
  const starters = STARTERS.flatMap((e) => {
    const here = copyOf(apps, e.id);
    return here ? [[starterKey(e.id), here.id] as const] : [];
  });
  return new Map([...slots, ...starters, ...apps.map((a) => [appIcon(a.bundleId, movedFromOf(a)), slots.get(a.id) ?? a.id] as const)]);
}

/**
 * Where Home's icons (`keys`) go: as last saved, then the ones never placed, then those of the dock, which Home had until
 * Dec 25, 2026 and a saved layout may still name, and those it began with (LAST). They are the grid's own once the person
 * moves an icon: nothing saved changes before that. The saved layout also places the icons hidden for now (the store's,
 * offline): each comes back where it was (withHidden).
 */
export function placed(keys: string[], saved: SavedHome): string[] {
  const known = new Set([...saved.order, ...(saved.dock ?? [])]);
  const last = [...(saved.dock ?? []), ...LAST.filter((k) => !known.has(k))].filter((k) => keys.includes(k));
  const rank = new Map(saved.order.map((k, i) => [k, i]));
  // A stable sort: icons never placed keep the order they came in, after the placed ones.
  return [...keys.filter((k) => !last.includes(k)).sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity)), ...last];
}

/** The saved layout with each icon by the key it has now (`names`: what it was saved by, to its key): the place saved by the old name, which is where it was last seen, over one saved by the new. */
export function renamed(saved: SavedHome, names: ReadonlyMap<string, string>): SavedHome {
  const lists = [saved.order, saved.dock ?? [], saved.hidden ?? []];
  if (!lists.some((l) => l.some((k) => names.has(k)))) return saved;
  const placed = new Set([...saved.order, ...(saved.dock ?? [])].flatMap((k) => names.get(k) ?? []));
  const at = (l: string[]) => l.filter((k) => !placed.has(k)).map((k) => names.get(k) ?? k);
  return { ...saved, order: at(saved.order), ...(saved.dock && { dock: at(saved.dock) }), ...(saved.hidden && { hidden: [...new Set(saved.hidden.map((k) => (k.startsWith(STARTER) ? k : (names.get(k) ?? k))))] }) };
}

const ORDER_KEY = "home-order";

const DOCK_KEY = "home-dock";
/** Named for Draw, the one app a Home started with at first: `true` there, from then, is Draw removed. */
const NO_STARTER_KEY = "home-no-draw";
const HIDDEN_KEY = "home-hidden";
const AWAY_KEY = "home-away";
/** Which of HIDDEN_KEY's a Remove took off, till home-sync.ts has noted it. An Alto from before Dec 26, 2026 doesn't know it. */
const REMOVED_KEY = "home-removed";
const removedStarters = (kept: unknown): string[] => (kept === true ? [DRAW_ENTRY.id] : Array.isArray(kept) ? (kept as string[]) : []);
/**
 * The icons off Home, by their keys. Until Dec 19, 2026 a starter that was removed was kept apart (NO_STARTER_KEY), and
 * gone for good: it is off Home as any other now, and the next change here keeps it with them.
 */
const hiddenKeys = (hidden: unknown, noStarter: unknown): string[] => [
  ...new Set([...(Array.isArray(hidden) ? (hidden as string[]) : []), ...removedStarters(noStarter).map((id) => STARTER + id)]),
];

/**
 * Home's saved layout: the ids of its icons (an app's id, or one of the shell's own: pages/Dashboard.tsx SHELL_KEYS,
 * such as "store" or "browse") in the grid's order, and the ones in the dock in its order. Home had
 * the dock until Dec 25, 2026: one saved there stands after the grid's (placed), until the person
 * moves an icon.
 */
export interface SavedHome {
  order: string[];
  dock?: string[];
  /**
   * The icons the person took off Home, by their keys: hidden (Hide from Home, which Browse's Add to Home undoes), or removed:
   * an app Home has an icon for by itself (lib/public-apps.ts standInKeys), or the store's own, which Home's
   * menu puts back. Ask Alto's is "chat". No update, catalog or sign-in takes one out again: only the person does.
   */
  hidden?: string[];
  /** Those of `hidden` the person pressed Remove for, till that is noted for their other devices (home-sync.ts show): every other one is only hidden. */
  removed?: string[];
  /** The apps on the person's Home that aren't here, by their icons' keys (home-sync.ts): the first open adds each. `off`: hidden, so Home doesn't show it. */
  away?: { key: string; off: boolean; app: HomeApp }[];
}

export async function getHomeLayout(): Promise<SavedHome> {
  const meta = (await transaction(META, "readonly")).objectStore(META);
  return homeIn(meta);
}
async function homeIn(meta: IDBObjectStore): Promise<SavedHome> {
  const [order, dock, noStarter, hidden, removed, away] = await Promise.all([ORDER_KEY, DOCK_KEY, NO_STARTER_KEY, HIDDEN_KEY, REMOVED_KEY, AWAY_KEY].map((key) => req(meta.get(key))));
  const off = hiddenKeys(hidden, noStarter);
  return {
    order: Array.isArray(order) ? (order as string[]) : [],
    ...(Array.isArray(dock) ? { dock: dock as string[] } : {}),
    ...(off.length ? { hidden: off } : {}),
    ...(Array.isArray(removed) && removed.length ? { removed: removed as string[] } : {}),
    ...(Array.isArray(away) && away.length ? { away: away as SavedHome["away"] } : {}),
  };
}

/** This browser's Home, for home-sync.ts to read and write in one transaction, so no change made meanwhile is lost. */
export async function readHome(tx: IDBTransaction): Promise<SavedHome & { pins: HomePin[] }> {
  const meta = tx.objectStore(META);
  const [home, pins] = await Promise.all([homeIn(meta), req(meta.get(PINS_KEY))]);
  return { ...home, pins: pinsOf(pins) };
}
export function writeHome(tx: IDBTransaction, home: SavedHome & { pins: HomePin[] }): void {
  const meta = tx.objectStore(META);
  meta.put(home.order, ORDER_KEY);
  if (home.dock) meta.put(home.dock, DOCK_KEY);
  else meta.delete(DOCK_KEY);
  meta.put(home.hidden ?? [], HIDDEN_KEY);
  meta.delete(NO_STARTER_KEY);
  if (home.removed?.length) meta.put(home.removed, REMOVED_KEY);
  else meta.delete(REMOVED_KEY);
  meta.put(home.pins, PINS_KEY);
  if (home.away?.length) meta.put(home.away, AWAY_KEY);
  else meta.delete(AWAY_KEY);
}

/** The keys of the icons Home would have for an app that isn't here: its own (public-apps.ts), and the one the person's other devices put there (home-sync.ts). */
const standInsOf = (app: Parameters<typeof movedFromOf>[0]): string[] => [...standInKeys(app.bundleId), appIcon(app.bundleId, movedFromOf(app))];

async function putHidden(meta: IDBObjectStore, keys: string[], as: "shown" | "hidden" | "removed"): Promise<void> {
  if (!keys.length) return;
  const { hidden = [], removed = [], away } = await homeIn(meta);
  const others = (of: string[]) => of.filter((k) => !keys.includes(k));
  meta.put(as === "shown" ? others(hidden) : [...others(hidden), ...keys], HIDDEN_KEY);
  meta.put(as === "removed" ? [...others(removed), ...keys] : others(removed), REMOVED_KEY);
  // `off` tells an Alto from before REMOVED_KEY, in a tab still open, that it is only hidden; and what that one hides since says so past a mark it left (home-records.ts changes).
  if (away?.some((a) => keys.includes(a.key))) meta.put(away.map((a) => (keys.includes(a.key) ? { ...a, off: as === "hidden" } : a)), AWAY_KEY);
  meta.delete(NO_STARTER_KEY);
}

/**
 * Hides icons, by their keys: each app is still the person's, on the device that has it, and Library puts it back.
 */
export const hideFromHome = (keys: string[]): Promise<void> => setIcons(keys, "hidden");
/** Removes the icons that stand for what isn't here (the store, an app until its first open): from the person's Home on every device. An app here goes with removeApps, its data too. */
export const removeFromHome = (keys: string[]): Promise<void> => setIcons(keys, "removed");
/** Puts hidden or removed icons back: an app here under every key that stands for it. */
export async function showOnHome(keys: string[]): Promise<void> {
  const names = (await listApps()).map((a) => [a.id, ...standInsOf(a)]);
  await setIcons([...new Set([...keys, ...names.filter((of) => of.some((key) => keys.includes(key))).flat()])], "shown");
}
async function setIcons(keys: string[], as: "shown" | "hidden" | "removed"): Promise<void> {
  const tx = await transaction(META, "readwrite");
  await putHidden(tx.objectStore(META), keys, as);
  await done(tx);
  notifyAppsChanged();
}

/** Saves Home's layout after a drag there. */
export async function setHomeLayout(layout: { order: string[]; dock: string[] }): Promise<void> {
  const tx = await transaction(META, "readwrite");
  tx.objectStore(META).put([...layout.order], ORDER_KEY);
  tx.objectStore(META).put([...layout.dock], DOCK_KEY);
  await done(tx);
  notifyAppsChanged();
}

/**
 * Saves the order of the apps with these ids after a drag in a list of them that has Home's (shell/panels/PagePanels.tsx): the
 * ones on Home change places among themselves there, and its other icons keep theirs. One that isn't on it goes after the
 * app before it, which moves nothing there. `store`: the store's icons are on Home.
 */
export async function setAppsOrder(ids: readonly string[], store: boolean): Promise<void> {
  const [listed, kept, pins] = await Promise.all([listApps(), getHomeLayout(), getHomePins()]);
  const apps = listed.filter((a) => !a.brought);
  const names = iconNames(apps);
  const saved = renamed(kept, names);
  const keyOf = (id: string) => names.get(id) ?? id;
  /** The ones in that list: it has no Chat, or whichever app is the assistant. */
  const inList = apps.filter((a) => ids.includes(a.id));
  const before = new Set([...saved.order, ...(saved.dock ?? [])]);
  const none = new Set([...(saved.hidden ?? []), ...TUCKED, ...apps.filter((a) => a.bundleId === CHAT_ENTRY.id).map((a) => a.id)]);
  const moved = ids.map(keyOf);
  const on = moved.filter((k) => !none.has(k));
  // Every icon Home may have, as it adds them: which of them it shows now is the page's to say.
  const all = [
    ...new Set([
      ...apps.map((a) => keyOf(a.id)),
      ...STARTERS.filter((e) => !copyOf(apps, e.id)).map((e) => starterKey(e.id)),
      ...pins.map((p) => p.key),
      ...(store ? Object.keys(SLOTS) : ["browse"]),
      ...(saved.away ?? []).map((a) => a.key),
      ...(store ? [STORE_ID] : []),
      ...before,
    ]),
  ].filter((k) => before.has(k) || !none.has(k));
  const next = on.values();
  const order = placed(all, saved).flatMap((k) => (on.includes(k) ? [next.next().value!] : moved.includes(k) ? [] : [k]));
  moved.forEach((k, i) => none.has(k) && order.splice(i && order.indexOf(moved[i - 1]!) + 1, 0, k));
  // One never placed that stands where it would anyway stays so, on Home and in the list as they are read: what comes to Home next still goes before the store.
  const read = (order: string[]) => [...placed(all.filter((k) => !none.has(k)), { order }), "", ...sortApps(inList, { order }).map((a) => a.id)].join();
  let to = order.length;
  while (to && !before.has(order[to - 1]!) && read(order.slice(0, to - 1)) === read(order)) to--;
  await setHomeLayout({ order: order.slice(0, to), dock: [] });
}

/**
 * A file or a folder on Home (Browse's Add to Home, files-app.ts): an icon among the apps', which a drag moves as
 * any other. It names what it stands for and never holds it: a file gone from its host opens nothing.
 */
export interface HomePin {
  /** Its icon's key on Home (pinKey). */
  key: string;
  kind: "file" | "folder";
  /** A file: its key among the person's files (files.ts HomeFile), or its live file's id here. A folder: its id on `host`. */
  id: string;
  /** A folder's host. */
  host?: string;
  /** Its name when it was put here, and a folder's look (alto-ui/folder): shown until its host says. */
  name: string;
  look?: FolderLook;
  /** A file's app, by its DID. */
  app?: string;
  /**
   * How Home shows it: as an icon (when absent), or as a widget of this size, which is the file itself, live, or what a
   * folder holds: small (two of Home's cells by two), medium (four by two) or large (four by four).
   */
  view?: "small" | "medium" | "large";
}

const PINS_KEY = "home-pins";
const WELCOMED_KEY = "home-welcomed";
/** What the key of a file's or a folder's icon on Home begins with. */
export const PIN = "pin:";
export const pinKey = (pin: Pick<HomePin, "kind" | "id" | "host">) => (pin.kind === "file" ? `${PIN}file:${pin.id}` : `${PIN}folder:${pin.host}:${pin.id}`);
/**
 * The Welcome board a signed-out Home starts with (welcomeHome): a Canvas file on this device under this id, which
 * Canvas draws the first time it opens (apps/canvas/src/welcome.ts names the same id). No file is made until then.
 */
export const WELCOME_FILE = "welcome";

const pinsOf = (kept: unknown): HomePin[] => (Array.isArray(kept) ? (kept as HomePin[]) : []);

export async function getHomePins(): Promise<HomePin[]> {
  return pinsOf(await req((await transaction(META, "readonly")).objectStore(META).get(PINS_KEY)));
}

/** Puts a file or a folder on Home, at the end of its icons. False when it is there already: then it is only back on Home, if it was taken off. */
export async function addHomePin(pin: Omit<HomePin, "key">): Promise<boolean> {
  const key = pinKey(pin);
  const tx = await transaction(META, "readwrite");
  const meta = tx.objectStore(META);
  const pins = pinsOf(await req(meta.get(PINS_KEY)));
  const hidden = await req(meta.get(HIDDEN_KEY));
  const there = pins.some((p) => p.key === key);
  if (!there) meta.put([...pins, { ...pin, key }], PINS_KEY);
  if (Array.isArray(hidden) && hidden.includes(key)) meta.put((hidden as string[]).filter((k) => k !== key), HIDDEN_KEY);
  await done(tx);
  notifyAppsChanged();
  return !there || (Array.isArray(hidden) && hidden.includes(key));
}

/** Changes the pins Home keeps: `change` answers the new list. */
async function changePins(change: (pins: HomePin[]) => HomePin[]): Promise<void> {
  const tx = await transaction(META, "readwrite");
  const meta = tx.objectStore(META);
  meta.put(change(pinsOf(await req(meta.get(PINS_KEY)))), PINS_KEY);
  await done(tx);
  notifyAppsChanged();
}

/** Takes files and folders off Home, by their icons' keys. What they stand for stays where it is. */
export const removeHomePins = (keys: string[]) => changePins((pins) => pins.filter((p) => !keys.includes(p.key)));

const FAVORITES_KEY = "browse-favorites";

/** Library's Favorites, from before they were Alto's own pins (pinned.ts), by the ids Library has, oldest first. forgetFavorites drops them. */
export async function oldFavorites(): Promise<string[]> {
  const kept: unknown = await req((await transaction(META, "readonly")).objectStore(META).get(FAVORITES_KEY));
  return Array.isArray(kept) ? (kept as string[]) : [];
}
export async function forgetFavorites(): Promise<void> {
  const tx = await transaction(META, "readwrite");
  tx.objectStore(META).delete(FAVORITES_KEY);
  await done(tx);
}

/** How Home shows one: as an icon (no `view`), or as a widget of a size. */
export const setHomePinView = (key: string, view: HomePin["view"]) =>
  changePins((pins) => pins.map((p) => (p.key === key ? { ...p, view } : p)));

/** What a signed-out Home starts with: Welcome, a file of the app `app`, and where it and the first apps stand. */
export function firstHome(app: string): { pin: HomePin; order: string[] } {
  const pin: HomePin = { key: pinKey({ kind: "file", id: WELCOME_FILE }), kind: "file", id: WELCOME_FILE, name: "Welcome", app, view: "medium" };
  return { pin, order: [pin.key, ...STARTERS.map((e) => starterKey(e.id))] };
}

/**
 * A signed-out Home starts with Welcome, first among its icons and shown as a medium widget, so the board that says
 * what Alto is can be read on Home itself: once per browser, so one taken off Home stays off, and one made an icon
 * stays an icon. The apps it starts with have their places from then on too, where nothing has one yet: each keeps its
 * own once it is here (iconNames), and what comes later goes after them. `app`: Canvas's DID, whose file it is. Whether it put anything there.
 */
export async function welcomeHome(app: string): Promise<boolean> {
  const tx = await transaction(META, "readwrite");
  const meta = tx.objectStore(META);
  if (await req(meta.get(WELCOMED_KEY))) return false;
  const { pin, order: first } = firstHome(app);
  const order = ((await req(meta.get(ORDER_KEY))) as string[] | undefined) ?? [];
  meta.put([...pinsOf(await req(meta.get(PINS_KEY))).filter((p) => p.key !== pin.key), pin], PINS_KEY);
  meta.put(order.length ? [pin.key, ...order.filter((k) => k !== pin.key)] : first, ORDER_KEY);
  meta.put(true, WELCOMED_KEY);
  await done(tx);
  notifyAppsChanged();
  return true;
}

export async function getApp(id: string): Promise<InstalledApp | undefined> {
  const app = (await req((await store("readonly")).get(id))) as InstalledApp | undefined;
  return app && stored(app);
}

/**
 * The app with this id, for a write over it (replaceBundle, and those that pick replace or install by it: an alto push,
 * Developer's Promote). One being removed (Home's Remove) is erased and then deleted, with whatever is written over it
 * meanwhile: its removal ends first, and it is read again, undefined if it went.
 */
export async function appStillHere(id: string): Promise<InstalledApp | undefined> {
  await removalOf(id);
  return getApp(id);
}

/** Whether the record `app` (none: gone) is still the install `asked` names. */
export const sameInstall = (app: Pick<InstalledApp, "install"> | undefined, asked: Pick<InstalledApp, "install">) => !!app && app.install === asked.install;
/** What a removal stops with when the app was installed again since. */
export const replaced = (name: string) => Object.assign(new Error(`${name} was installed again after you asked to remove it, so it was kept.`), { code: "replaced" });

/** What an app record keeps of its build's manifest: every install and update writes these together. */
export function manifestFields(m: ManifestInfo): Pick<
  InstalledApp,
  "version" | "build" | "updateUrl" | "channels" | "heritage" | "home" | "multiple" | "extension" | "startPage" | "placement" | "permissions" | "apis" | "network" | "embeddable" | "embeddableFiles" | "movesIn" | "connections" | "roles"
> {
  return {
    version: m.version,
    build: m.build,
    updateUrl: m.update,
    channels: m.channels,
    heritage: m.heritage,
    home: m.home,
    multiple: m.multiple,
    extension: m.extension,
    startPage: m.startPage,
    placement: m.placement,
    permissions: m.permissions,
    apis: m.apis,
    network: m.network,
    embeddable: m.embeddable,
    embeddableFiles: m.embeddableFiles,
    movesIn: m.movesIn,
    connections: m.connections,
    roles: m.roles,
  };
}

/**
 * App info's "Pin to this key" and "Follow <domain>" (src/apps/install/app-source.ts): pinned, the app's source names the key
 * that signed the build its origin verified, and this shell moves it only to builds that key signed; unpinned, its
 * source is its DID again. Nothing else about the app changes, and its copy is never told.
 */
export async function setPinned(id: string, pinned: boolean): Promise<void> {
  const s = await store("readwrite");
  const raw = (await req(s.get(id))) as InstalledApp | undefined;
  const app = raw && stored(raw);
  if (!app) return;
  const pin = pinOf(app.source);
  const key = pinned && !pin ? pinnableKey(app) : undefined;
  const source = key ? pinnedSource(key, app.bundleId) : !pinned && pin ? { kind: "did" as const, value: pin.follows } : undefined;
  if (!source) return;
  // A build queued or offered before goes: the next check finds what this source takes.
  await committed(s.put({ ...app, source, pendingBundle: undefined, updates: app.updates && { ...app.updates, pending: undefined, available: undefined, lastError: undefined } }));
  notifyAppsChanged();
}

/** The most apps noted as shown inside one. */
const MAX_SHOWS = 20;
/** Notes that the app showed `did`'s page or file inside its own. */
export async function noteShown(id: string, did: string): Promise<void> {
  const s = await store("readwrite");
  const app = (await req(s.get(id))) as InstalledApp | undefined;
  if (!app || app.bundleId === did || app.shows?.includes(did)) return;
  await committed(s.put({ ...app, shows: [...(app.shows ?? []), did].slice(-MAX_SHOWS) }));
  invalidateAppsCache();
}

/** Merges fields into a stored app, leaving the bundle as it is. */
export async function updateApp(
  id: string,
  patch: Partial<
    Pick<
      InstalledApp,
      | "icon"
      | "hash"
      | "sandbox"
      | "problem"
      | "version"
      | "build"
      | "updateUrl"
      | "channels"
      | "pendingBundle"
      | "trust"
      | "runsOn"
      | "moving"
      | "movedFrom"
      | "fromLink"
      | "brought"
      | "publishedAs"
      | "publishing"
    >
  > & { updates?: Partial<UpdateState> },
  { notify = false, when }: { notify?: boolean; when?: (app: InstalledApp) => boolean } = {},
): Promise<void> {
  const s = await store("readwrite");
  const app = (await req(s.get(id))) as InstalledApp | undefined;
  if (!app || (when && !when(app))) return;
  const { updates, ...rest } = patch;
  const next: InstalledApp = { ...app, ...rest };
  // Update state merges one level deep, in the same transaction.
  if (updates) next.updates = { ...app.updates, ...updates };
  await committed(s.put(next));
  invalidateAppsCache();
  if (notify) notifyAppsChanged();
}

/**
 * The keys that go with the app: the ones this device signed it with (an unsigned install's), and those a move here made
 * or left (device-moves.ts), unless a dev app still holds one as its release key: that dev app's next promotion is the
 * same app.
 */
export async function keysOf(app: Pick<InstalledApp, "signedHere" | "moving" | "movedFrom" | "formerOrigins" | "bundleId">): Promise<string[]> {
  const keys = [...new Set([app.signedHere, app.moving?.to, ...movedFromOf(app)])].filter((k) => k?.startsWith("did:key:")) as string[];
  if (!keys.length) return keys;
  const releases = new Set((await listDevApps()).map((d) => d.releaseKey));
  return keys.filter((k) => !releases.has(k));
}

/**
 * Deletes what this device's database holds of the app, once its data is erased: its files' rows, the note of removed
 * files that only the app would have read, its record, and last its `keys` (keysOf, read before the erase); what it is published as stays, by its DID. The icons
 * that would stand for it on Home now that it isn't here (standInKeys) go too, so it stays removed. A lost key
 * can't be made again, so it is all one transaction, which first reads that the record is still the install `asked`
 * names: another there by now stays whole (replaced), and a write that fails leaves everything, to remove again.
 * `swept`: it goes by itself (brought.ts), so Home stays as it is: an icon of it that was hidden still is.
 */
export async function removeApp(id: string, asked: Pick<InstalledApp, "install"> & { swept?: true }, keys: string[]): Promise<void> {
  const tx = await transaction([APPS, KEYS, LIVE_FILES, META], "readwrite");
  const deleted = done(tx);
  const [app, files] = await Promise.all([req(tx.objectStore(APPS).get(id)) as Promise<InstalledApp | undefined>, req(tx.objectStore(LIVE_FILES).getAll()) as Promise<LiveFile[]>]);
  const other = app && !sameInstall(app, asked);
  if (!other) {
    for (const f of files) if (f.app === id) tx.objectStore(LIVE_FILES).delete(f.id);
    tx.objectStore(META).delete(REMOVED_PREFIX + id);
    if (app?.publishedAs || app?.publishing) {
      const { publishedAs, publishing, bundleId, moving } = app;
      // A move to a new key cut short (device-moves.ts settle): its dev app may sign with the old one still.
      for (const did of new Set([bundleId, moving?.from ?? bundleId])) tx.objectStore(META).put({ publishedAs, publishing }, PUBLISHED_PREFIX + did);
    }
    // Another copy of it here, under its other DID, goes on being it.
    const twin = app && (await readApps(tx.objectStore(APPS))).some((a) => a.id !== id && standInsOf(a).at(-1) === standInsOf(app).at(-1));
    const off = asked.swept ? ((await homeIn(tx.objectStore(META))).hidden?.includes(id) ? "hidden" : undefined) : "removed";
    if (app && !twin && off) await putHidden(tx.objectStore(META), standInsOf(app), off);
    tx.objectStore(APPS).delete(id);
    for (const key of keys) tx.objectStore(KEYS).delete(key);
  }
  await deleted;
  if (other) throw replaced(app.name);
  notifyAppsChanged();
}

export async function fetchBundle(url: string): Promise<ArrayBuffer> {
  // As long as it comes: a large one takes its time on a slow line, a host that says nothing doesn't get it.
  return limited("log", hostSilent, async (signal, heard) => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
    heard();
    const counted = res.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (part, to) => (heard(), to.enqueue(part)) }));
    return new Response(counted).arrayBuffer();
  });
}
