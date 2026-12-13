// A repository on this device (v1) going to the server: its history into an
// empty server repository, then checked there before anything of it may leave
// this device (main.tsx adopt()). The v1 path, and this with it, goes Jan 12,
// 2027: a v1 repository moves itself to the server when it is opened until
// then (main.tsx start()).
import type { RepoFs } from "./fs";
import type { Repo } from "./git";
import type { ServerRepo } from "./server";

/**
 * Sends `old`'s history to `server` (an empty repository) as a bundle, then reads it back from the server: each branch
 * at the same commit and with the same history, and the same default branch. Throws on anything missing or different,
 * so the caller deletes `old` only after this returns. Its errors name no branch, so they can go to appOS as they are.
 */
export async function bringIn(old: Repo<RepoFs>, server: ServerRepo): Promise<void> {
  const bundle = await old.exportBundle();
  if (bundle) await server.importBundle(bundle);
  const refs = await server.refs(true);
  const branches = await old.branches();
  for (const b of branches) {
    const oid = await old.head(b);
    if (!oid) continue;
    if (refs.branches[b] !== oid) throw new Error("A branch on the server isn't at the commit it is at here.");
    const [here, there] = await Promise.all([old.log(b), server.log(b)]);
    if (here.length !== there.length || here.some((c, i) => c.oid !== there[i]!.oid)) throw new Error("A branch's history on the server isn't the one here.");
  }
  if (branches.length && refs.head !== (await old.defaultBranch())) throw new Error("The server's default branch isn't the one here.");
  const description = await old.description();
  if (description) await server.setDescription(description);
}
