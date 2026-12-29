import { newApp, oldApp } from "./app-moves.ts";

/**
 * App folders offered to the team alone (store.ts isTeam): Mail and Calendar, until Google has verified them. The catalog leaves
 * them out for anyone else (worker.ts storeFile), the explore page for everyone (explore/store-apps.ts), and nobody
 * else can add one by link (src/apps/install/install-hosted.ts installFromUrl) or make a first file of one in the cloud (workers/cloud/apps/store/offers.ts).
 * Whoever has a file of one keeps it as it was: its feed, DID document and builds stay public, so its updates still come.
 */
export const TEAM_ONLY_DIRS: ReadonlySet<string> = new Set(["mail", "calendar"]);

/** Whether the app with this DID, either of its first-party ones, is offered to the team alone. */
export function isTeamOnly(did: string): boolean {
  const dir = newApp(did) ?? oldApp(did);
  return dir !== undefined && TEAM_ONLY_DIRS.has(dir);
}
