// Which build a Desktop release is, and which old release files it may delete, from what the feed folder holds: the
// live feed (latest.json, signed) and the versioned zips. Shared by release.cjs and its test (release-files.test.cjs).
const ZIP_RE = /^appOS-Desktop-.+-b(\d+)\.zip$/;

/** The builds of the versioned zips among `files`. */
const zipBuilds = (files) => files.map((f) => Number(ZIP_RE.exec(f)?.[1])).filter((b) => b > 0);

/**
 * The next build number: past the live feed's build and every versioned zip already there (a build staged and never
 * signed has its zip), so no number is handed out twice.
 */
function nextBuild(files, live) {
  return Math.max(live?.build | 0, 0, ...zipBuilds(files)) + 1;
}

/**
 * The versioned zips a release of `build` may delete: those three or more builds older, never the one the live feed
 * names (its url, relative or not), which installs still download until a newer feed is signed.
 */
function prunable(files, build, live) {
  const named = typeof live?.url === "string" ? live.url.split("/").pop() : undefined;
  return files.filter((f) => {
    const b = Number(ZIP_RE.exec(f)?.[1]);
    return b > 0 && b <= build - 3 && f !== named;
  });
}

module.exports = { nextBuild, prunable };
