// OS-level updates for installed apps. The formats and rules are the app
// bundle's; this folder checks for updates and applies them, and
// startUpdateChecks schedules the checks.
//
// An app takes part when its signed manifest names an update manifest
// (alto.update). Other apps (made here, dev apps, did:key apps without
// one) update only by being installed or pushed again, or, opened on a
// host's file, to the newer build that host names (appForHostFile).
//
// Channels: the manifest may name more feeds (alto.channels, like beta).
// App info picks one per device, or a custom feed URL; the URL rules and
// every install check stay the same whichever feed it is.
//
// Check: fetch the channel's updates.json straight from its host, which
// must send CORS (fetchPublished; no proxy since AUI-856), pick the highest
// build above the installed one (swbn/release.ts). Then, by the app's setting:
//   auto (default)  verify it and queue it for the next launch;
//   ask             show "Update available" in App info and a badge;
//   off             never check (a manual check still offers it).
// Automatic checks never replace a running frontend. Hosted updates record only
// the verified pending release metadata; other updates keep the whole bundle.
// Recheck at activation: when the person opens the app (appForOpen), or its open
// file's backend runs a newer build than the page (matchBackend). Every other pane
// and tab running the app then moves to it by itself, each at a quiet moment
// (build-moves.ts), as they do for explicit installs and "Update to join".
//
// A build whose alto.network lists a host the installed one doesn't is never installed on its own, whichever way it
// came (a feed, a host's file, the cloud's build): it is held (UpdateState.held) and Alto asks as the app next opens,
// naming the new hosts (askHeld). Allow installs it; Not now keeps the installed build until the app opens again.
//
// Check in the background at launch, every CHECK_INTERVAL_MS and by hand.
import { getApp, updateApp } from "../records/store";
import { type InstalledApp } from "../records/model";
import { DEV_ORIGINS } from "./dev-origins";
import { DEFAULT_CHANNEL } from "../../../../../packages/app-bundle/src/swbn/manifest";
import { compareReleases } from "../../../../../packages/app-bundle/src/swbn/release";
import { UpdateError, checkUpdateUrl, pickUpdate, type UpdateEntry, type UpdateMode } from "../../../../../packages/app-bundle/src/swbn/updates";
import { currentChannel, feedUrl, heldFor, releaseOf, updateMode, type CheckResult } from "./feed";
import { feedEntries } from "./published";
import { apply } from "./apply";
import { once, recordFailure, running } from "./one-at-a-time";

/**
 * Follows another channel ("stable", a manifest channel) or a custom feed
 * URL, then checks it. A build already above the new feed's newest stays
 * installed: builds only go up, so switching back waits for a newer build.
 */
export async function setChannel(id: string, choice: { channel: string } | { customFeed: string }): Promise<CheckResult> {
  const app = await getApp(id);
  if (!app) return { status: "skipped" };
  if ("customFeed" in choice) {
    const url = checkUpdateUrl(choice.customFeed.trim(), DEV_ORIGINS);
    if (typeof url === "string") {
      const error = `That feed URL is not allowed: ${url}.`;
      await updateApp(id, { updates: { lastError: error } }, { notify: true });
      return { status: "failed", error };
    }
    await updateApp(
      id,
      { pendingBundle: undefined, updates: { pending: undefined, customFeed: url.href, channel: undefined, available: undefined, lastError: undefined } },
      { notify: true },
    );
  } else {
    const channel = choice.channel === DEFAULT_CHANNEL || !app.channels?.[choice.channel] ? undefined : choice.channel;
    await updateApp(
      id,
      { pendingBundle: undefined, updates: { pending: undefined, channel, customFeed: undefined, available: undefined, lastError: undefined } },
      { notify: true },
    );
  }
  // A check that started on the old feed must not stand in for this one.
  await running.get(id)?.catch(() => undefined);
  return checkForUpdate(id, { manual: true });
}

export async function setUpdateMode(id: string, mode: UpdateMode): Promise<void> {
  await updateApp(id, mode === "auto" ? { updates: { mode } } : {
    pendingBundle: undefined, updates: { mode, pending: undefined },
  }, { notify: true });
  // Switching to auto stages what was only offered.
  if (mode === "auto") {
    const app = await getApp(id);
    if (app?.updates?.available) void checkForUpdate(id);
  }
}

/**
 * The Store just read the app's feed to choose `entry`, the build it installed: that read counts as the app's last
 * check, so the open that follows doesn't read the feed again (appForOpen, OPEN_FRESH_MS).
 */
export async function storeChecked(id: string, entry: UpdateEntry, checked: number): Promise<void> {
  if (!checked) return;
  await updateApp(id, { updates: { lastCheck: checked } }, {
    when: (app) => app.bundleUrl === entry.src && app.bundleHash === entry.hash && app.build === entry.build && currentChannel(app) === DEFAULT_CHANNEL,
  }).catch(() => {});
}

/** A manual check also checks an app whose automatic checks are off. `install` applies what it finds now, in any mode. */
export function checkForUpdate(id: string, { manual = false, install = false } = {}): Promise<CheckResult> {
  return once(id, async () => {
    const app = await getApp(id);
    if (!app) return { status: "skipped" };
    const mode = updateMode(app);
    const feed = feedUrl(app);
    if (!feed || (mode === "off" && !manual)) return { status: "skipped" };
    // Another window shares the app's record and checks on its own: this check's answer is kept only while the app
    // still follows the feed it read, and no check has started since. Each check marks its start in the record, as an
    // id rather than a time: two windows can start in one millisecond, and a clock set back would leave a stored time
    // ahead of every later start.
    const started = Date.now();
    const check = crypto.randomUUID();
    await updateApp(id, { updates: { check } });
    const current = (a: InstalledApp) => feedUrl(a) === feed && a.updates?.check === check;
    try {
      const url = checkUpdateUrl(feed, DEV_ORIGINS);
      if (typeof url === "string") throw new UpdateError(`The app's update URL is not allowed: ${url}.`);
      const entries = await feedEntries(url.href);
      const fresh = await getApp(id);
      if (!fresh || !current(fresh)) return { status: "skipped" };
      const top = pickUpdate(entries, undefined);
      await updateApp(id, { updates: { lastCheck: started, lastError: undefined, newest: top && { feed, build: top.build } } }, { when: current });
      const best = pickUpdate(entries, releaseOf(app));
      if (!best) {
        await updateApp(id, { updates: { available: undefined } }, { notify: true, when: current });
        return { status: "none" };
      }
      const pending = app.updates?.pending;
      if (pending && compareReleases(pending, best) >= 0) {
        return { status: "ready", version: pending.version, build: pending.build };
      }
      // Held for its new hosts: not downloaded again, the person is asked as the app opens (askHeld).
      const held = heldFor(app);
      if (held && !held.allowed && held.from === "feed" && compareReleases(held, best) === 0 && (best.hash ? best.hash === held.hash : best.src === held.src)) {
        return { status: "held", version: held.version, build: held.build, hosts: held.hosts };
      }
      if (install) return await apply(app, best);
      if (mode !== "auto") {
        await updateApp(id, { updates: { available: best } }, { notify: true, when: current });
        return { status: "available", version: best.version, build: best.build };
      }
      return await apply(app, best, true);
    } catch (error) {
      return recordFailure(id, error, { started, current });
    }
  });
}
