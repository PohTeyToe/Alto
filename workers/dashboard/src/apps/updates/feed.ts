import { type AppSummary, type UpdateState } from "../records/model";
import { hostsText } from "../../../../../packages/app-bundle/src/swbn/network";
import { followedFeed } from "../../../../../packages/app-bundle/src/swbn/identity";
import { DEV_ORIGINS } from "./dev-origins";
import { DEFAULT_CHANNEL } from "../../../../../packages/app-bundle/src/swbn/manifest";
import { compareReleases, releaseLabel } from "../../../../../packages/app-bundle/src/swbn/release";
import { channelFeed, checkUpdateUrl, type UpdateMode } from "../../../../../packages/app-bundle/src/swbn/updates";

export type CheckResult =
  | { status: "skipped" }
  | { status: "none" }
  | { status: "available"; version: string; build?: number }
  | { status: "ready"; version: string; build?: number }
  | { status: "updated"; version: string; build?: number }
  | { status: "held"; version: string; build?: number; hosts: string[] }
  | { status: "failed"; error: string };

export type Held = NonNullable<UpdateState["held"]>;

export function updateMode(app: Pick<AppSummary, "updates">): UpdateMode {
  return app.updates?.mode ?? "auto";
}

type FeedFields = Pick<AppSummary, "updateUrl" | "channels" | "updates" | "bundleId" | "trust" | "followsUrl">;

/**
 * The app's stable feed: its DID document's AltoUpdates entry, as this shell last read it (its identity check, every
 * KEYS_RECHECK_MS while the app runs), else the bundle's alto.update (identity.ts followedFeed). An app opened by URL
 * follows the URL, not a feed.
 */
const withStable = (app: FeedFields) => ({ ...app, updateUrl: app.followsUrl ? undefined : followedFeed(app.bundleId, app.trust?.identity, app.updateUrl) });

/** The channel App info shows: "custom", a manifest channel, or "stable". */
export function currentChannel(app: FeedFields): string {
  if (app.updates?.customFeed) return "custom";
  const c = app.updates?.channel;
  return c && app.channels?.[c] ? c : DEFAULT_CHANNEL;
}

/** The feed this device follows for the app: a custom URL, its channel's, or the stable one (withStable). */
export function feedUrl(app: FeedFields): string | undefined {
  if (app.updates?.customFeed) return app.updates.customFeed;
  return channelFeed(withStable(app), currentChannel(app));
}

/** Whether the build here is above every one its feed lists, as last read: after a switch from beta to stable, say. It stays until the feed has a newer one. */
export function aheadOfFeed(app: FeedFields & Pick<AppSummary, "build">): boolean {
  const newest = app.updates?.newest;
  return !!newest && newest.feed === feedUrl(app) && compareReleases(app, newest) > 0;
}

/**
 * The channels App info offers: "stable" (withStable: the DID's feed, else alto.update) if the app has one,
 * then the manifest's channels this dashboard may fetch.
 */
export function channelOptions(app: FeedFields): { name: string; url: string }[] {
  const out: { name: string; url: string }[] = [];
  const stable = withStable(app).updateUrl;
  if (stable) out.push({ name: DEFAULT_CHANNEL, url: stable });
  for (const [name, url] of Object.entries(app.channels ?? {})) {
    if (typeof checkUpdateUrl(url, DEV_ORIGINS) !== "string") out.push({ name, url });
  }
  return out;
}

/** True if the app follows an update feed, so Alto updates it. */
export function takesUpdates(app: FeedFields): boolean {
  return typeof feedUrl(app) === "string" || channelOptions(app).length > 0;
}

/**
 * The address an app opened by URL (Open by URL, a .wbn) follows instead of a feed: it is the build that is there.
 * Undefined for any other app, a pinned one too (app-source.ts hostedOverPin).
 */
export const followedAddress = (app: FeedFields & Pick<AppSummary, "bundleUrl">): string | undefined => (app.followsUrl && !takesUpdates(app) ? app.bundleUrl : undefined);

export const releaseOf = (x: { version?: string; build?: number }) => ({ version: x.version ?? "0", build: x.build });

export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Updates that need attention in App info. Routine checks live on the refresh button. */
export function updateStatus(app: AppSummary): string | undefined {
  const u = app.updates;
  const held = heldFor(app);
  if (held && !held.allowed) return `Update waiting for your OK: ${releaseLabel(held)} wants to reach ${hostsText(held.hosts)}. Alto asks when you open ${app.name}.`;
  if (!takesUpdates(app)) return undefined;
  if (u?.pending) return `Update ready: ${releaseLabel(u.pending)}. Reopen ${app.name} to update; its other tabs follow.`;
  if (u?.available) return `Update available: ${releaseLabel(u.available)}.`;
  return u?.lastError;
}

/** The app's held build, while it is newer than the installed one. */
export function heldFor(app: Pick<AppSummary, "updates" | "version" | "build"> | undefined): Held | undefined {
  const held = app?.updates?.held;
  return app && held && compareReleases(held, releaseOf(app)) > 0 ? held : undefined;
}
