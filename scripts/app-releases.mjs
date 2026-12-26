// Which commit each published build of an app came from, and whose turn it is to release one: scripts/app-publish.mjs asks
// here before it uploads. Without it a release that began on an older commit puts older code out as the newest build (Shortcuts'
// build 2, December 25).
//
// The record is a ref in this repository, refs/releases/<app>/<build>: an annotated tag on the build's commit, with who
// released it and when. Nothing of it is in the build. It is made just before the upload, only where there is none, so of two
// releases at once one gets the number and the other stops, on whatever machines they run.
//
//   git ls-remote origin 'refs/releases/<app>/*'     an app's records
import { execFileSync } from "node:child_process";
import { hostname, userInfo } from "node:os";

/** How long a claim with no build in the Store stands: a release that died is then taken over. */
const CLAIM_MS = 15 * 60_000;

/** Why a release doesn't go out. `later`: nothing is wrong, the Store has newer code already. */
export class NotReleased extends Error {
  constructor(message, later = false) {
    super(message);
    this.later = later;
  }
}

/** The records of `app`: each build's ref, as { tag, commit }. */
function records(git, app) {
  const found = new Map();
  for (const line of git("ls-remote", "origin", `refs/releases/${app}/*`).split("\n").filter(Boolean)) {
    const [sha, ref] = line.split("\t");
    const [, build, peeled] = /\/(\d+)(\^\{\})?$/.exec(ref) ?? [];
    if (!build) continue;
    const record = found.get(Number(build)) ?? {};
    found.set(Number(build), peeled ? { ...record, commit: sha } : { commit: sha, ...record, tag: sha });
  }
  return found;
}

/**
 * Releases `app` from the commit checked out in `repo`, as the build after the Store's newest: `upload(build)` makes and
 * uploads it. Refuses (NotReleased) a commit that isn't on main, and one older than the newest build's. `back`: go out all the
 * same, a way back on purpose; it lasts until the release job's next run, so a lasting one is a revert on main. `newest()`: the Store's newest build, 0 for none. Answers what `upload` does;
 * an error of it with `refused` says that nothing went out.
 */
export async function releaseFrom({ repo, app, newest, back = false }, make) {
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  /** Whether git does it; `failed` hears why not, in its words. */
  const succeeds = (args, failed) => {
    try {
      git(...args);
      return true;
    } catch (e) {
      const lines = String(e.stderr || e.message).split("\n").map((line) => line.trim());
      failed?.(lines.filter((line) => line && !/^(To |hint:|error: failed to push)/.test(line)).at(-1) ?? "no reason given");
      return false;
    }
  };
  if (git("status", "--porcelain")) throw new NotReleased("this checkout has changes that aren't committed, so no commit says what the build is made of. Commit them first.");
  const head = git("rev-parse", "HEAD");
  // Landing gives a commit a new name (pnpm land rebases, a pull request is squashed), so one released before it landed
  // would never be part of main, and every later release would be refused for want of it.
  git("fetch", "-q", "origin", "main");
  const main = git("rev-parse", "FETCH_HEAD");
  if (!succeeds(["merge-base", "--is-ancestor", head, main]))
    throw new NotReleased(
      `${head.slice(0, 9)} isn't on main. Land it first (pnpm land, or merge its pull request): the release job then releases it by itself within minutes. If it can't wait, or this is the app's first release, check out origin/main once it has landed and run this again.`,
    );
  const live = await newest();
  const known = records(git, app);
  const last = known.get(live);
  if (live && !back) {
    if (last) {
      git("fetch", "-q", "origin", `refs/releases/${app}/${live}`);
      // Read as "older" below, a wrong record would end the app's releases without a word.
      if (!succeeds(["merge-base", "--is-ancestor", last.commit, main]))
        throw new NotReleased(`the record of build ${live}, the App Store's newest, names ${last.commit.slice(0, 9)}, which isn't on main. Correct refs/releases/${app}/${live}.`);
      if (!succeeds(["merge-base", "--is-ancestor", last.commit, head]))
        throw new NotReleased(`build ${live}, the App Store's newest, is from ${last.commit.slice(0, 9)}, newer than ${head.slice(0, 9)} here. Nothing to do. (To go back on purpose: --back.)`, true);
    } else if (known.size) {
      // An app with no record at all is from before there were any: its next release starts them.
      throw new NotReleased(`nothing says which commit build ${live}, the App Store's newest, is from. Check that ${head.slice(0, 9)} has all of it, then release it with --back.`);
    }
  }
  const build = live + 1;
  const upload = await make(build);

  const ref = `refs/releases/${app}/${build}`;
  const claimed = records(git, app).get(build);
  if (claimed) {
    git("fetch", "-q", "origin", ref);
    const said = git("cat-file", "-p", claimed.tag);
    const at = Number(/^tagger .* (\d+) \S+$/m.exec(said)?.[1] ?? 0) * 1000;
    if ((await newest()) >= build || Date.now() - at < CLAIM_MS)
      throw new NotReleased(`build ${build} is another release's, from ${claimed.commit.slice(0, 9)} (${said.split("\n").at(-1)}, ${new Date(at).toISOString()}). Run this again once that is over.`);
  }
  const who = `${userInfo().username}@${hostname()}`;
  const tag = execFileSync("git", ["mktag"], {
    cwd: repo,
    encoding: "utf8",
    input: `object ${head}\ntype commit\ntag ${app}-${build}\ntagger ${userInfo().username} <${who}> ${Math.floor(Date.now() / 1000)} +0000\n\n${app} build ${build}, by ${who}\n`,
  }).trim();
  // Made only if it is still what was read above: absent, or the claim that ran out.
  let words;
  if (!succeeds(["push", "-q", `--force-with-lease=${ref}:${claimed?.tag ?? ""}`, "origin", `${tag}:${ref}`], (said) => (words = said)))
    throw new NotReleased(`couldn't claim build ${build}: another release took it just now, or this machine can't push to the repository (${words}). Run this again.`);
  try {
    return await upload();
  } catch (e) {
    // The claim goes only when the build surely isn't out (`refused`): after a lost answer it may still go live, and then
    // needs its record. A claim left behind runs out.
    if (e.refused && (await newest().catch(() => build)) < build) succeeds(["push", "-q", `--force-with-lease=${ref}:${tag}`, "origin", `:${ref}`]);
    throw e;
  }
}
