// A convert run's starting repository, written inside a container of its own (runner.ts starts it as `node`, with no
// network and no token, in the run's empty folder): stdin is JSON, { from, files }, the files of the run it converts
// as the file keeps them. Each text file is written, and the repository's first commit holds them all: the run starts
// from there, so its own commits and files are what came after. A file kept without its text (binary, too large) is
// left out, and it prints those paths as one JSON line, for the run's log.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const { from, files } = JSON.parse(readFileSync(0, "utf8"));
const git = (args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { stdio: ["ignore", "ignore", "inherit"] });
const missing = [];
for (const f of files) {
  // The file checked each path when it took it (no leading /, no ..); a path into .git is never a repository's file.
  if (typeof f.path !== "string" || !f.path || f.path.startsWith("/") || f.path.split("/").some((p) => p === ".." || p === ".git")) continue;
  if (typeof f.text !== "string") {
    missing.push(f.path);
    continue;
  }
  mkdirSync(dirname(f.path), { recursive: true });
  writeFileSync(f.path, f.text);
}
git(["init", "-q"]);
git(["add", "-A"]);
git(["-c", "user.name=Bakeoff runner", "-c", "user.email=runner@bakeoff.invalid", "commit", "-q", "--allow-empty", "--no-verify", "-m", `Run ${from}'s output`]);
process.stdout.write(`${JSON.stringify({ missing })}\n`);
