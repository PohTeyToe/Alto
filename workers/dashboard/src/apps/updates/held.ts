import { authorLine } from "../catalog/publisher";
import { getApp, updateApp } from "../records/store";
import { hostsText } from "../../../../../packages/app-bundle/src/swbn/network";
import { askNetworkUpdate } from "../../lib/network-question";
import { shownName } from "../../../../../packages/protocol/src/shown-name";
import { releaseLabel } from "../../../../../packages/app-bundle/src/swbn/release";
import { heldFor, releaseOf, type CheckResult, type Held } from "./feed";
import { apply } from "./apply";
import { after, recordFailure } from "./one-at-a-time";
import { installCloudBuild, installHostBuild } from "./other-builds";

/** A result that held a build for its new hosts asks the person now: they asked for the update. */
export const askIfHeld = (id: string) => async (result: CheckResult): Promise<CheckResult> =>
  result.status === "held" ? ((await askHeld(id)) ?? result) : result;

/** The held build the person said Not now to, by app, since that app last opened: not asked again till it opens. */
const notNow = new Map<string, string>();
const asking = new Map<string, Promise<CheckResult | undefined>>();

/**
 * "Mail's update wants to reach: api.example.com": asks about the app's held build (UpdateState.held), unless the
 * person said Not now to it since the app last opened (`opening`: it is opening now). Allow installs it now, from where
 * it was found; Not now keeps the installed build. Undefined when nothing was asked.
 */
export function askHeld(id: string, { opening = false } = {}): Promise<CheckResult | undefined> {
  if (opening) notNow.delete(id);
  const current = asking.get(id);
  if (current) return current;
  const next = (async (): Promise<CheckResult | undefined> => {
    const app = await getApp(id);
    const held = heldFor(app);
    if (!app || !held || held.allowed || notNow.get(id) === held.hash) return undefined;
    const allow = await askNetworkUpdate({
      appName: shownName(app.name, app.bundleId),
      icon: app.icon,
      appKey: app.key,
      publisher: authorLine(app),
      from: releaseLabel(releaseOf(app)),
      to: releaseLabel(held),
      hosts: hostsText(held.hosts),
    });
    if (!allow) {
      notNow.set(id, held.hash);
      return { status: "held", version: held.version, build: held.build, hosts: held.hosts };
    }
    await updateApp(id, { updates: { held: { ...held, allowed: true } } }, { notify: true, when: (a) => a.updates?.held?.hash === held.hash });
    return installHeld(id, held);
  })().finally(() => asking.delete(id));
  asking.set(id, next);
  return next;
}

/** Installs a held build the person allowed, the way it was found: its checks run again, and pass for this build. */
export function installHeld(id: string, held: Held): Promise<CheckResult> {
  if (held.from === "cloud") return installCloudBuild(id, held.hash);
  if (held.from === "host") return installHostBuild(id, held.src, () => true);
  return after(id, async () => {
    const app = await getApp(id);
    if (!app) return { status: "skipped" };
    try {
      return await apply(app, { version: held.version, build: held.build, hash: held.hash, src: held.src });
    } catch (error) {
      return recordFailure(id, error);
    }
  });
}
