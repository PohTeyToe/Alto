// The repository's apps Developer lists on the dev server (a few of apps/: scripts/relay.ts REPO_SHOWN), run from
// their source by the dev relay, which builds one again on every change to its folder. A production build has no
// repository: there the list is empty.
import { installOrUpdate, listApps } from "./apps";

const BASE = "/__appos/relay";

export interface RepoApp {
  /** Its folder in apps/. */
  dir: string;
  name: string;
  description?: string;
  /** Its icon, as a data URL. */
  icon?: string;
}

/** The dev slot `appos dev` pushes apps/<dir> to: the copy here is the app whose source is that push. */
export const repoSlot = (dir: string) => `${dir}-dev`;

let token: Promise<string> | undefined;
const relayToken = () =>
  (token ??= fetch(`${BASE}/token`).then(async (res) => {
    if (!res.ok) throw new Error("The dev server didn't answer.");
    return ((await res.json()) as { token: string }).token;
  }));
const relay = async (path: string, init?: RequestInit) => fetch(`${BASE}${path}`, { ...init, headers: { authorization: `Bearer ${await relayToken()}` } });

export async function listRepoApps(): Promise<RepoApp[]> {
  if (!import.meta.env.DEV) return [];
  const res = await relay("/repo-apps");
  if (!res.ok) throw new Error(`Couldn't list the repository's apps (${res.status}).`);
  return ((await res.json()) as { apps: RepoApp[] }).apps;
}

/**
 * Runs apps/<dir> from its source and answers the copy here: the dev server builds it (the first build takes a
 * while) and pushes it to the newest dashboard, so a dashboard that isn't that one adds the build itself.
 */
export async function runRepoApp(dir: string): Promise<string> {
  const res = await relay(`/repo-apps/${dir}`, { method: "POST" });
  const out = (await res.json()) as { slot?: string; push?: string; message?: string };
  if (!res.ok || !out.push) throw new Error(out.message ?? `The dev server answered ${res.status}.`);
  const here = (await listApps()).find((a) => a.source?.kind === "push" && a.source.value === repoSlot(dir));
  if (here) return here.id;
  const bundle = await relay(`/bundles/${out.push}`);
  if (!bundle.ok) throw new Error(`Couldn't get the build (${bundle.status}).`);
  return (await installOrUpdate(await bundle.arrayBuffer(), { kind: "push", value: repoSlot(dir) })).app.id;
}
