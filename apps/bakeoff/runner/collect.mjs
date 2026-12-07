// What a run has built, read inside a container of its own (runner.ts starts it as `node`, with no network and no
// token, in the run's folder). argv[1] is JSON: { files, fileText, runText } (the limits) and `final`. stdin is JSON:
// the tree the run's file holds now, { <path>: [<blob id>, <characters kept>] }. It prints one JSON line:
//
//   { files, removed, tree, commits, more }
//
// `files` are the files that are new or changed since that tree (their text when it is text and fits), `removed` the
// paths gone from it, `tree` the new one, and `more` how many files were past the limit.
//
//   While the agent works (final false): the working tree as it is now, staged into an index of the runner's own
//     (.git/bakeoff-index), so the agent's own index and commits are never touched. The run's file shows these as the
//     files so far.
//   At the end (final true): whatever the agent left uncommitted is committed, as "Bakeoff runner", and the tree is
//     HEAD's. `commits` are the commits after the start (the first commit, which the run started from), oldest first.
//
// The run started from its first commit, so for a run from an empty repository these files are its whole diff.
// Nothing here trusts the repository: git runs with the repository's own hooks and fsmonitor turned off.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { final, ...limits } = JSON.parse(process.argv[1]);
const known = new Map(Object.entries(JSON.parse(readFileSync(0, "utf8") || "{}")));
const git = (args, options = {}) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], {
    maxBuffer: 1 << 30,
    ...options,
  });

let tree = "HEAD";
let commits = [];
if (final) {
  git(["add", "-A"]);
  if (git(["status", "--porcelain"], { encoding: "utf8" }).trim()) {
    git(["-c", "user.name=Bakeoff runner", "-c", "user.email=runner@bakeoff.invalid", "commit", "-q", "--no-verify", "-m", "What the agent left uncommitted"]);
  }
  commits = git(["log", "--reverse", "--format=%H%x09%an%x09%P%x09%s", "HEAD"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .filter(([, , parents]) => parents) // not the start
    .map(([sha, author, , subject]) => ({ sha, subject: subject.slice(0, 300), by: author === "Bakeoff runner" ? "runner" : "agent" }));
} else {
  const env = { ...process.env, GIT_INDEX_FILE: ".git/bakeoff-index" };
  git(["add", "-A"], { env });
  tree = git(["write-tree"], { env, encoding: "utf8" }).trim();
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const files = [];
const now = new Map();
let more = 0;
let chars = 0;
for (const entry of git(["ls-tree", "-r", "-z", "--long", tree], { encoding: "utf8" }).split("\0").filter(Boolean)) {
  const [meta, path] = [entry.slice(0, entry.indexOf("\t")), entry.slice(entry.indexOf("\t") + 1)];
  const [, type, oid, sizeText] = meta.split(/\s+/);
  if (type !== "blob") continue; // a submodule
  if (now.size >= limits.files) {
    more++;
    continue;
  }
  const was = known.get(path);
  if (was && was[0] === oid && chars + was[1] <= limits.runText) {
    // Unchanged, and kept as it was.
    now.set(path, was);
    chars += was[1];
    continue;
  }
  const size = Number(sizeText);
  const bytes = git(["cat-file", "blob", oid]);
  let text;
  try {
    text = bytes.includes(0) ? undefined : decoder.decode(bytes);
  } catch {
    text = undefined;
  }
  const lines = text === undefined || !text ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  let kept = 0;
  if (text === undefined) files.push({ path, size, lines, skipped: "binary" });
  else if (text.length > limits.fileText || chars + text.length > limits.runText) files.push({ path, size, lines, skipped: "too-large" });
  else {
    kept = text.length;
    chars += kept;
    files.push({ path, size, lines, text });
  }
  now.set(path, [oid, kept]);
}
const removed = [...known.keys()].filter((path) => !now.has(path));
process.stdout.write(`${JSON.stringify({ files, removed, tree: Object.fromEntries(now), commits, more })}\n`);
