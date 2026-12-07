// Opening an app from a URL in the dashboard (decision 17; src/lib/remote.ts
// for the rules). Its manifest comes through its own sandbox origin
// (/__appos/remote-manifest); the app record has no bundle: the sandbox
// serves the URL's server through its proxy.
//
// A URL that ends in .swbn is a signed bundle on a static host instead
// (src/lib/swbn/range.ts): read by range requests, never downloaded whole,
// and trusted for its signature, not its host.
import { listApps, notifyAppsChanged, type InstalledApp } from "./apps";
import { readBundleMeta } from "./bundle-meta";
import { req, store } from "./db";
import { createLiveFile, liveFilesOf, type LiveFile } from "./live-files";
import { normalizeAppUrl } from "./remote";
import { sandboxOrigin } from "./sandbox";
import { checkUpdateUrl, devUpdateOrigins } from "./swbn/updates";
import { labelForId, labelForUrl } from "./swbn/identity";
import { manifestPaths, readManifest } from "./swbn/manifest";
import { HttpRangeSource, partialBundle, primaryHtml, RangeBundle, readHead, verifyHead } from "./swbn/range";

/** A URL whose path ends in .swbn: a signed bundle to read by ranges, not a server. */
export function isBundleUrl(raw: string): boolean {
  try {
    return /\.swbn$/i.test(new URL(raw.trim().includes("://") ? raw.trim() : `https://${raw.trim()}`).pathname);
  } catch {
    return false;
  }
}

/** Icons bigger than this aren't read (bundle-meta.ts skips them too). */
const MAX_ICON_BYTES = 256 * 1024;

/**
 * Opens the signed bundle at `raw` without downloading it: its head, primary
 * document, manifest and icon are read by range requests and checked against
 * its signed file list. The sandbox checks it all again, as for an install,
 * before anything runs. Returns the live file.
 */
export async function openBundleUrl(raw: string): Promise<LiveFile> {
  const url = checkUpdateUrl(raw.trim(), DEV_REMOTE_ORIGINS);
  if (typeof url === "string") throw new Error(`Can't open ${raw}: ${url}.`);
  const source = new HttpRangeSource(url.href);
  const head = await readHead(source).catch((e: Error) => {
    throw new Error(`Could not read ${url.href}: ${e.message}`);
  });
  await verifyHead(head);
  const bundle = new RangeBundle(source, head);
  // The page, its manifest and small images, in one read: what the name and icon come from.
  await bundle.prefetch({ want: (e) => e.length <= MAX_ICON_BYTES && /^(text\/html|application\/(manifest\+)?json|image\/)/.test(e.headers["content-type"] ?? ""), maxBytes: 1024 * 1024 });
  const { primary } = head.list;
  const html = await primaryHtml(bundle);
  const paths = [primary, "/index.html", ...manifestPaths(html, primary)];
  const texts = [html, ...(await Promise.all(paths.slice(2).filter((p) => head.list.files.has(p)).map(async (p) => new TextDecoder().decode(await bundle.file(head.list.files.get(p)!)))))];
  // The icon: small images the page or manifest names, or a favicon. readBundleMeta picks among them.
  const icons = [...head.list.files.values()]
    .filter((e) => /^image\//.test(e.headers["content-type"] ?? "") && e.length <= MAX_ICON_BYTES)
    .filter((e) => e.path.startsWith("/favicon.") || texts.some((t) => t.includes(e.path.slice(e.path.lastIndexOf("/") + 1))))
    .slice(0, 12)
    .map((e) => e.path);
  const partial = await partialBundle(bundle, [...paths, ...icons]);
  const manifest = readManifest(partial);
  const meta = readBundleMeta(partial);
  const did = head.signed.webBundleId;
  const existing = (await listApps()).find((a) => a.bundleId === did);
  if (existing && !existing.bundleUrl) throw new Error(`${existing.name} is installed already, from its bundle. Remove it to open it from ${url.host} instead.`);
  const prev = existing ? ((await req((await store("readonly")).get(existing.id))) as InstalledApp | undefined) : undefined;
  const app: InstalledApp = {
    ...(prev ?? {
      id: crypto.randomUUID(),
      addedAt: Date.now(),
      bundle: new ArrayBuffer(0),
      size: 0,
    }),
    key: await labelForId(did),
    bundleId: did,
    name: meta.name ?? url.pathname.split("/").pop()!.replace(/\.swbn$/i, ""),
    icon: meta.icon,
    source: { kind: "url", value: url.href },
    bundleUrl: url.href,
    version: manifest.version,
    build: manifest.build,
    // Updates come from the URL itself, not a feed (and these keys mark the record as read: updates.ts withManifest).
    updateUrl: undefined,
    channels: undefined,
    home: manifest.home,
    multiple: manifest.multiple,
    extension: manifest.extension,
    placement: manifest.placement,
    permissions: manifest.permissions,
    embeddable: manifest.embeddable,
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  return (await liveFilesOf(app.id))[0] ?? (await createLiveFile(app, { from: "link" }));
}

/** Local test servers apps from a URL may come from (dev builds only). */
export const DEV_REMOTE_ORIGINS: readonly string[] = import.meta.env?.DEV
  ? devUpdateOrigins((import.meta.env.VITE_APPOS_DEV_REMOTE_ORIGINS as string | undefined) ?? "")
  : [];

/**
 * Opens the app at `raw`: its record (made or refreshed from its manifest)
 * and its most recent file, or a new one in Recent. Returns the live file.
 */
export async function openRemoteApp(raw: string): Promise<LiveFile> {
  if (isBundleUrl(raw)) return openBundleUrl(raw);
  const base = normalizeAppUrl(raw, DEV_REMOTE_ORIGINS);
  if (typeof base !== "string") throw new Error(base.error);
  const label = await labelForUrl(base);
  const res = await fetch(`${sandboxOrigin(label)}/__appos/remote-manifest?base=${encodeURIComponent(base)}`).catch(() => undefined);
  if (!res) throw new Error("appOS's sandbox did not answer.");
  const info = (await res.json().catch(() => ({ error: `The sandbox answered ${res.status}.` }))) as {
    name?: string;
    start?: string;
    icon?: string;
    error?: string;
  };
  if (!res.ok || !info.name || !info.start) throw new Error(info.error ?? `Could not read ${base}.`);
  const existing = (await listApps()).find((a) => a.bundleId === base);
  const prev = existing ? ((await req((await store("readonly")).get(existing.id))) as InstalledApp | undefined) : undefined;
  const app: InstalledApp = {
    ...(prev ?? {
      id: crypto.randomUUID(),
      addedAt: Date.now(),
      bundle: new ArrayBuffer(0),
      size: 0,
    }),
    key: label,
    bundleId: base,
    name: info.name,
    icon: info.icon?.startsWith("data:image/") ? info.icon : undefined,
    source: { kind: "url", value: base },
    hash: `remote:${base}`,
    remote: { url: base, start: info.start },
  };
  await req((await store("readwrite")).put(app));
  notifyAppsChanged();
  return (await liveFilesOf(app.id))[0] ?? (await createLiveFile(app, { from: "link" }));
}
