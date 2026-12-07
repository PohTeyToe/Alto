// App Store builds uploaded to the cloud (POST /api/cloud/store/<DID>, dashboard/worker.ts). The bundle's signature
// is the credential, and the cloud keeps the newest few (AppStore.publish in cloud/worker.ts). The dashboard lists
// them in the app's feed beside the builds committed to public/apps/, and serves the newest at the app's bundle path:
// an upload goes live with no commit.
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

/** The newest build the app's committed feed lists, from the dashboard to the cloud: an upload must be above it. */
export const COMMITTED_BUILD = "x-appos-committed-build";

const files = new Map<string, { did: string; kind: "feed" | "bundle" }>();
for (const app of catalog.apps) {
  files.set(`/apps/${app.feed}`.toLowerCase(), { did: app.id, kind: "feed" });
  files.set(`/apps/${app.bundle}`.toLowerCase(), { did: app.id, kind: "bundle" });
}

/** The catalog app whose feed or bundle is at this path, if any. */
export function catalogFile(pathname: string): { did: string; kind: "feed" | "bundle" } | undefined {
  return files.get(normalize(pathname));
}

/** A catalog app's feed path; undefined for an app the catalog doesn't list. */
export function feedPath(did: string): string | undefined {
  const app = catalog.apps.find((a) => a.id === did);
  return app && `/apps/${app.feed}`;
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
