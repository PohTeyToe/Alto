// App Store builds uploaded to the cloud (POST /api/cloud/store/<DID>, dashboard/worker.ts) by `pnpm app publish`
// (scripts/app-store.mjs). The bundle's signature is the credential, and the cloud keeps the newest few
// (AppStore.publish in cloud/worker.ts). The dashboard lists them in the app's feed beside any builds committed to
// public/apps/, and serves them at the app's file paths: the stable bundle path, each build's own file name and its CLI.
import catalog from "../public/apps/catalog.json";
import { isStorePath, normalize } from "./store";

/** An uploaded build, as the cloud lists them: newest first. */
export interface Upload {
  version: string;
  build: number;
  hash: string;
}

/** A feed (public/apps/<app>/updates.json) as far as this file reads it. */
export interface Feed {
  versions?: { build?: unknown; src?: unknown; hash?: unknown }[];
}

/** The Board before its did:web DID, which the catalog no longer lists: its last build, 0.0.14, still runs installed. */
const UNLISTED = [{ id: "did:key:z6MktEmoxXEPsrSB5N5F9UiskX3i1iA623mS3u6818AcyUag", feed: "board/updates.json", bundle: "board/board.swbn" }];
const LISTED = [...catalog.apps, ...UNLISTED].filter((a) => !/^[a-z]+:/i.test(a.feed));

/**
 * An app this dashboard is the DID host of, by its folder: did:web:appos.assistant-ui.workers.dev:apps:<name>, whose
 * DID document is public/apps/<name>/did.json (`pnpm app:new` writes it). Its feed is <name>/updates.json and its
 * bundle <name>/<name>.swbn, listed in the catalog or not (Blueprints isn't).
 */
const OWN_APP = /^did:web:appos\.assistant-ui\.workers\.dev:apps:([a-z0-9][a-z0-9-]{0,62})$/;

/**
 * What a path in an app's folder is: its feed, its stable bundle, one build's file (`<name>-<version>-<build>.swbn`),
 * or a CLI. `own` names the folder of an app found by OWN_APP alone: it is one only if its did.json is there.
 */
export type AppFile = ({ kind: "feed" | "bundle" } | { kind: "build"; build: number } | { kind: "cli"; file: string }) & { did: string; own?: string };

const files = new Map<string, { did: string; kind: "feed" | "bundle" }>();
const dirs = new Map<string, string>();
for (const app of LISTED) {
  files.set(`/apps/${app.feed}`.toLowerCase(), { did: app.id, kind: "feed" });
  files.set(`/apps/${app.bundle}`.toLowerCase(), { did: app.id, kind: "bundle" });
  dirs.set(`/apps/${app.feed}`.toLowerCase().replace(/\/[^/]*$/, ""), app.id);
}

/** The published app whose file is at this path, if any. */
export function appFileAt(pathname: string): AppFile | undefined {
  const p = normalize(pathname);
  const listed = files.get(p);
  if (listed) return listed;
  const m = /^(.*)\/([^/]+)$/.exec(p);
  if (!m) return undefined;
  const [, dir, name] = m as unknown as [string, string, string];
  let did = dirs.get(dir);
  let own: string | undefined;
  if (!did) {
    own = /^\/apps\/([a-z0-9][a-z0-9-]{0,62})$/.exec(dir)?.[1];
    if (!own) return undefined;
    did = `did:web:appos.assistant-ui.workers.dev:apps:${own}`;
  }
  if (name === "updates.json") return { did, kind: "feed", own };
  if (name === `${own}.swbn`) return { did, kind: "bundle", own };
  const build = /-(\d{1,9})\.swbn$/.exec(name);
  if (build) return { did, kind: "build", build: Number(build[1]), own };
  // An app's CLI (manifest appos.cli, docs/appos-cli.md "An app's own CLI"): in its build, at /<command>.mjs.
  if (/^[a-z][a-z0-9-]{0,31}\.mjs$/.test(name)) return { did, kind: "cli", file: `/${name}`, own };
  return undefined;
}

/** A published app's feed path; undefined for an app the dashboard doesn't serve. */
export function feedPath(did: string): string | undefined {
  const app = LISTED.find((a) => a.id === did);
  if (app) return `/apps/${app.feed}`;
  const own = OWN_APP.exec(did)?.[1];
  return own && `/apps/${own}/updates.json`;
}

/**
 * A build's public address, by hash: the cloud's bundle route, which this dashboard also answers for the builds
 * committed to public/apps/ (worker.ts committedBuild).
 */
export const bundleSrc = (did: string, hash: string) => `/api/cloud/bundles/${encodeURIComponent(did)}/${hash}`;

const HASH = /^[0-9a-f]{128}$/;

/**
 * The feed as the dashboard serves it at `pathname`. A members-only app's (dashboard/store.ts) lists each build at
 * its public address by hash, not its file in the app's folder, which answers only members: so the app's sandbox,
 * which can't send the sign-in, opens it by range like any other store app. Who may see the app stays with the
 * feed and the catalog, which are members-only; the bytes are for anyone who has the hash.
 */
export function servedFeed<F extends Feed>(feed: F, did: string, pathname: string): F {
  if (!isStorePath(pathname)) return feed;
  return { ...feed, versions: (feed.versions ?? []).map((v) => (typeof v.hash === "string" && HASH.test(v.hash) ? { ...v, src: bundleSrc(did, v.hash) } : v)) };
}

/** The file of a build a committed feed lists by `hash`, relative to the feed's folder; undefined for none. */
export function committedSrc(feed: Feed, hash: string): string | undefined {
  const src = feed.versions?.find((v) => v.hash === hash)?.src;
  return typeof src === "string" && !/^[a-z][a-z0-9+.-]*:|^\/|\.\./i.test(src) ? src : undefined;
}

const buildOf = (v: { build?: unknown }) => (Number.isInteger(v.build) ? (v.build as number) : 0);

/** The newest build a feed lists; 0 for none. */
export function topBuild(feed: Feed): number {
  return Math.max(0, ...(feed.versions ?? []).map(buildOf));
}

/** The committed feed with the uploads added, newest build first. An upload replaces a committed entry of its build. */
export function withUploads<F extends Feed>(committed: F, uploads: Upload[], did: string): F {
  if (uploads.length === 0) return committed;
  const uploaded = new Set(uploads.map((u) => u.build));
  const versions = [
    ...uploads.map((u) => ({ version: u.version, build: u.build, src: bundleSrc(did, u.hash), hash: u.hash })),
    ...(committed.versions ?? []).filter((v) => !uploaded.has(buildOf(v))),
  ].sort((a, b) => buildOf(b) - buildOf(a));
  return { ...committed, versions };
}
