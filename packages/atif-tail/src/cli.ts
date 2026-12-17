#!/usr/bin/env node
// atif-tail: a Claude Code session, live, in atif-ui, on this machine.
//
//   atif-tail watch [<session id | log path>] [--port 4417] [--subagents]
//       Serves the session at http://127.0.0.1:<port>: a trace host (host.ts) and a tailer (tailer.ts) sending it the
//       session's files as they grow. With no session: the newest log of the project the current folder is (Claude
//       Code's ~/.claude/projects/<cwd, / and . as ->), followed to the next session when a newer log appears. So
//       from ~/.nomos/coordinator it shows nom's live session. Read-only: the logs are opened for reading, never
//       locked or written; nothing of them leaves this machine or is kept on disk.
//   atif-tail verify <log path> [--slice <MB>] [--runs 3] [--rewind 0.5 [--revive]] [--seed 1]
//       Checks that the log read in chunks cut at random gives the document the whole log gives (verify.ts).
//
// Runs from source on Node 24+ (type stripping): `node packages/atif-tail/src/cli.ts watch`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { listen } from "./host.ts";
import { tail } from "./tailer.ts";
import { createTrace } from "./trace.ts";
import { verify } from "./verify.ts";

const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const here = dirname(new URL(import.meta.url).pathname);
const viewer = resolve(here, "../viewer/dist");
const fonts = resolve(here, "../../appos-ui/fonts");

/** The newest session log of the project for `cwd`. */
function newestLog(cwd: string): string | undefined {
  const dir = join(projects, cwd.replace(/[/.]/g, "-"));
  if (!existsSync(dir)) return undefined;
  const logs = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => ({ path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  return logs[0]?.path;
}

function logOf(arg: string): string {
  if (isAbsolute(arg) || arg.endsWith(".jsonl")) return resolve(arg);
  for (const project of readdirSync(projects)) {
    const path = join(projects, project, `${arg}.jsonl`);
    if (existsSync(path)) return path;
  }
  throw new Error(`no session ${arg} under ${projects}`);
}

async function watch(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { port: { type: "string", default: "4417" }, subagents: { type: "boolean", default: false } } });
  const port = Number(values.port);
  if (!existsSync(join(viewer, "index.html"))) {
    process.stdout.write("Building the viewer…\n");
    const built = spawnSync("pnpm", ["exec", "vite", "build", "-c", "viewer/vite.config.ts"], { cwd: resolve(here, ".."), stdio: "inherit" });
    if (built.status !== 0) throw new Error("the viewer didn't build");
  }
  const follow = positionals[0] === undefined;
  const find = () => (follow ? newestLog(process.cwd()) : logOf(positionals[0]!));
  let current: { log: string; close: () => Promise<void> } | undefined;
  const start = async (log: string) => {
    const session = basename(log, ".jsonl");
    const trace = createTrace(session);
    const host = await listen(trace, { port, viewer, fonts });
    const tailer = tail({ url: host.url, token: host.token, root: projects, log, subagents: values.subagents, onError: (error) => process.stderr.write(`atif-tail: a chunk failed (${error instanceof Error ? error.message : "unknown"}); sending again\n`) });
    process.stdout.write(`Session ${session}: ${host.url}\n`);
    current = { log, close: async () => (tailer.close(), await host.close()) };
  };
  const first = find();
  if (!first) throw new Error(`no session log for ${process.cwd()} under ${projects}`);
  await start(first);
  if (follow) {
    // The project's next session (nom restarts daily): the page reconnects and gets it.
    setInterval(async () => {
      const next = find();
      if (!next || next === current?.log) return;
      await current?.close();
      await start(next);
    }, 30_000);
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "watch") return watch(args);
  if (command === "verify") {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { slice: { type: "string" }, runs: { type: "string", default: "3" }, rewind: { type: "string" }, revive: { type: "boolean", default: false }, seed: { type: "string", default: "1" } } });
    if (!positionals[0]) throw new Error("atif-tail verify <log path>");
    const ok = await verify({ log: resolve(positionals[0]), runs: Number(values.runs), seed: Number(values.seed), revive: values.revive, ...(values.slice && { slice: Number(values.slice) * 1e6 }), ...(values.rewind && { rewind: Number(values.rewind) }) });
    process.exit(ok ? 0 : 1);
  }
  process.stderr.write("atif-tail watch [<session id | log path>] [--port 4417] [--subagents]\natif-tail verify <log path> [--slice <MB>] [--runs 3] [--rewind <0..1> [--revive]] [--seed 1]\n");
  process.exit(2);
}

main().catch((error: unknown) => {
  process.stderr.write(`atif-tail: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
