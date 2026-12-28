// Remove after Mar 15, 2027, with its call (updates.ts startUpdateChecks) and home-sync.ts accountApps.
import { listApps } from "./apps";
import { awayEntry, catalogEntry, loadCatalog, newestBuild, storeAsked } from "./catalog";
import { accountApps } from "./home-sync";
import { readBuild, saveHosted } from "./hosted";
import { liveFilesOf } from "./live-files";
import { FOR_EVERYONE } from "./public-apps";
import { storeChecked } from "./updates";

/**
 * Until Dec 27, 2026 one failed read of its feed left an app following its address for good (catalog.ts storeApp): it gets its feed
 * back. Only one that storeApp made so, at the very address its entry names, in the store or on the person's Home in
 * their account. Whoever chose "Open by URL" keeps that: it left a file from a link (remote-apps.ts), or, over an app
 * that was here, its record of update checks, and storeApp's has neither.
 */
export async function giveFeedsBack(): Promise<void> {
  const lost = (await listApps()).filter((a) => a.followsUrl && a.bundleUrl && !a.updates);
  if (!lost.length) return;
  const named = [...FOR_EVERYONE.flatMap((raw) => catalogEntry(raw) ?? []), ...((await storeAsked()) ? await loadCatalog().catch(() => []) : []), ...(await accountApps()).map((a) => awayEntry(a))];
  for (const app of lost) {
    const entry = named.find((c) => c.feed && c.id === app.bundleId && c.bundle === app.bundleUrl);
    if (!entry || (await liveFilesOf(app.id)).some((f) => f.from === "link")) continue;
    // Once the feed answers: till then it is as it was.
    const build = await newestBuild(entry);
    const read = build && (await readBuild(build.entry, entry.id).catch(() => undefined));
    if (!read) continue;
    await saveHosted(read, { kind: "url", value: read.url });
    await storeChecked(app.id, build.entry, build.checked);
  }
}
