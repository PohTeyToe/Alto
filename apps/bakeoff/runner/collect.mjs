// What a run built, read inside a container of its own (runner.ts starts it as `node`, with no network and no token,
// in the run's folder, the limits as JSON in argv[1]): it commits whatever the agent left uncommitted, as "Bakeoff
// runner", and prints one JSON line, { files, commits, more }: every file at HEAD (its text when it is text and fits),
// the commits after the empty start, oldest first, and how many files were past the limit. The repository started
// empty, so these files are the run's whole diff. Nothing here trusts the repository: git runs with the repository's own
// hooks turned off.
import { execFileSync } from "node:child_process";

const limits = JSON.parse(process.argv[1]);
const git = (args, options = {}) =>
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], {
    maxBuffer: 1 << 30,
    ...options,
  });

git(["add", "-A"]);
if (git(["status", "--porcelain"], { encoding: "utf8" }).trim()) {
  git(["-c", "user.name=Bakeoff runner", "-c", "user.email=runner@bakeoff.invalid", "commit", "-q", "--no-verify", "-m", "What the agent left uncommitted"]);
}

const commits = git(["log", "--reverse", "--format=%H%x09%an%x09%P%x09%s", "HEAD"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean)
  .map((line) => line.split("\t"))
  .filter(([, , parents]) => parents) // not the empty start
  .map(([sha, author, , subject]) => ({ sha, subject: subject.slice(0, 300), by: author === "Bakeoff runner" ? "runner" : "agent" }));

const decoder = new TextDecoder("utf-8", { fatal: true });
const files = [];
let more = 0;
let chars = 0;
for (const entry of git(["ls-tree", "-r", "-z", "--long", "HEAD"], { encoding: "utf8" }).split("\0").filter(Boolean)) {
  const [meta, path] = [entry.slice(0, entry.indexOf("\t")), entry.slice(entry.indexOf("\t") + 1)];
  const [, type, oid, sizeText] = meta.split(/\s+/);
  if (type !== "blob") continue; // a submodule
  if (files.length >= limits.files) {
    more++;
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
  if (text === undefined) files.push({ path, size, lines, skipped: "binary" });
  else if (text.length > limits.fileText || chars + text.length > limits.runText) files.push({ path, size, lines, skipped: "too-large" });
  else {
    chars += text.length;
    files.push({ path, size, lines, text });
  }
}
process.stdout.write(`${JSON.stringify({ files, commits, more })}\n`);
