#!/usr/bin/env node
// bakeoff-runner: runs a Bakeoff file's queued runs on this machine, one at a time, each in a container of its own.
//
//   bakeoff-runner <the Bakeoff file's link>        CLAUDE_CODE_OAUTH_TOKEN in its environment: the agent's account
//
// It is an agent on the file like any other: signed in as the appOS CLI is on this machine (packages/appos-cli's
// sign-in, the owner's), it calls the file's MCP tools (backend/src/host.ts). It waits for `queued`, claims the oldest
// queued run, and for each run:
//
//   1. makes an empty folder for it, and runs the sandbox (Dockerfile, sandbox.sh) on it: a container that sees only
//      that folder and the internet, where the agent starts in an empty repository with one empty commit and runs on
//      exactly the prompt, on the run's model and effort, to its end, as `node` with no capabilities, with no
//      credential but the agent's token;
//   2. sends the agent's output (its stream-json, cut to text, tool calls, their results and notes) as it comes, with
//      `log`;
//   3. reads what it built in a second container, with no network and no token (collect.mjs): whatever the agent left
//      uncommitted is committed, and every file at HEAD, which from an empty start is the whole diff, goes to the file
//      with `add_files`; then `finish`, done or failed. The folder is deleted.
//
// Nothing of the run's is ever read on this machine itself: a repository can hold links and git settings that would
// reach outside it. The token never leaves this process but into the agent's container; any copy of it in the output
// or the files is replaced before they are sent. Docker (OrbStack on the Mac) runs the containers.
//
// Built into one file with `pnpm bakeoff:runner` (vite.config.ts): dist/bakeoff-runner.mjs, which runs from anywhere.
// It runs for good, so run it under a supervisor that restarts it, with the token from a secret store. On Simon's Mac
// mini it is the launchd job com.yonom.bakeoff-runner (~/Library/LaunchAgents), which runs
// `nomos secret run CLAUDE_TOKEN_ACCOUNT3:CLAUDE_CODE_OAUTH_TOKEN -- node ~/.bakeoff/bakeoff-runner.mjs <link>` and
// logs to ~/.bakeoff/runner.log; `launchctl bootout gui/$(id -u)/com.yonom.bakeoff-runner` stops it. A run it was
// running when it stopped fails at its next claim.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Client } from "@modelcontextprotocol/client";
import { SignedOut } from "../../../packages/appos-cli/src/auth.ts";
import { connect } from "../../../packages/appos-cli/src/mcp-app.ts";
import { LIMITS, type Commit, type Entry, type File, type Run } from "../backend/src/store.ts";
import dockerfile from "./Dockerfile?raw";
import sandbox from "./sandbox.sh?raw";
import collect from "./collect.mjs?raw";
import pkg from "./package.json" with { type: "json" };

/** How long a run may take before its container is stopped. */
const TIMEOUT_MS = 45 * 60_000;
/** How much of a tool's result the output keeps: enough to see what happened, not every file it read. */
const RESULT_MAX = 2_000;
/** How often the output goes to the file while the agent runs. */
const FLUSH_MS = 2_000;
/** A batch of files under the cloud's 1 MB request cap. */
const BATCH_BYTES = 700 * 1024;
const IMAGE = `bakeoff-agent:${createHash("sha256").update(dockerfile).digest("hex").slice(0, 12)}`;
const RUNS = join(process.env.BAKEOFF_HOME || join(homedir(), ".bakeoff"), "runs");

type Result = { content?: { type: string; text?: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const say = (line: string) => process.stdout.write(`${new Date().toISOString()} ${line}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The file's MCP server, reconnected once when a call fails (an app token lasts an hour; a run can outlast one). */
export class Bakeoff {
  #client: Client | undefined;
  readonly open: () => Promise<Client>;
  constructor(open: () => Promise<Client>) {
    this.open = open;
  }

  async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        this.#client ??= await this.open();
        const result = (await this.#client.callTool({ name, arguments: args })) as Result;
        if (result.isError || !result.structuredContent) throw new Refused(result.content?.map((c) => c.text ?? "").join("\n") || `${name} answered nothing.`);
        return result.structuredContent as T;
      } catch (error) {
        if (error instanceof Refused || error instanceof SignedOut || attempt > 0) throw error;
        await this.close();
      }
    }
  }

  async close() {
    await this.#client?.close().catch(() => {});
    this.#client = undefined;
  }
}
/** The file answered a call with an error: what was sent is at fault, not the connection. */
export class Refused extends Error {}

type Sent = Omit<Entry, "at">;
/**
 * Sends entries to a running run's log (with the model the agent said it runs on, if any). A batch the file refuses is
 * split in halves until each refused entry is alone, so one entry it won't take doesn't lose the rest. Answers how
 * many it refused and the file's reason; any other failure throws, with the entries not yet sent.
 */
export async function sendLog(file: Pick<Bakeoff, "call">, id: number, entries: Sent[], model?: string): Promise<{ refused: number; why?: string }> {
  try {
    await file.call("log", { id, entries, ...(model && { model }) });
    return { refused: 0 };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (entries.length <= 1) return { refused: entries.length, why: error.message };
    const half = Math.ceil(entries.length / 2);
    const first = await sendLog(file, id, entries.slice(0, half), model);
    const second = await sendLog(file, id, entries.slice(half), first.refused === half ? model : undefined);
    return { refused: first.refused + second.refused, ...((first.why ?? second.why) !== undefined && { why: first.why ?? second.why }) };
  }
}

/** `text` with every copy of the secret replaced. */
const redactor = (secret: string) => (text: string) => (secret ? text.replaceAll(secret, "[CLAUDE_CODE_OAUTH_TOKEN]") : text);
const cut = (text: string, max: number) => ([...text].length <= max ? text : `${[...text].slice(0, max - 1).join("")}…`);

/** One stream-json line of Claude Code as the output's entries. */
export function entriesOf(line: string): Omit<Entry, "at">[] {
  let event: any;
  try {
    event = JSON.parse(line);
  } catch {
    return line.trim() ? [{ kind: "note", text: line }] : [];
  }
  if (event.type === "system" && event.subtype === "init") return [{ kind: "note", text: `Claude Code ${event.claude_code_version ?? ""}, ${event.model ?? "its default model"}`.replace("  ", " ") }];
  if (event.type === "assistant") {
    return (event.message?.content ?? []).flatMap((part: any): Omit<Entry, "at">[] => {
      if (part.type === "text" && part.text?.trim()) return [{ kind: "text", text: part.text }];
      if (part.type === "tool_use") {
        const title = part.input?.description;
        return [{ kind: "tool", text: toolText(part.name, part.input ?? {}), ...(typeof part.id === "string" && { call: part.id }), ...(typeof title === "string" && title.trim() && { title: cut(title, LIMITS.title) }) }];
      }
      return [];
    });
  }
  if (event.type === "user") {
    return (event.message?.content ?? []).flatMap((part: any): Omit<Entry, "at">[] => {
      if (part.type !== "tool_result") return [];
      const text = typeof part.content === "string" ? part.content : (part.content ?? []).map((c: any) => c.text ?? "").join("\n");
      return [{ kind: "result", text: cut(text, RESULT_MAX), ...(typeof part.tool_use_id === "string" && { call: part.tool_use_id }), ...(part.is_error && { error: true as const }) }];
    });
  }
  if (event.type === "result") {
    const parts = [event.is_error ? `Ended with an error: ${event.subtype}` : "Finished", event.num_turns && `${event.num_turns} turns`, event.duration_ms && `${Math.round(event.duration_ms / 1000)}s`];
    return [{ kind: "note", text: parts.filter(Boolean).join(", ") }];
  }
  return [];
}

function toolText(name: string, input: Record<string, unknown>): string {
  const shown = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.description;
  return `${name} ${typeof shown === "string" ? shown : JSON.stringify(input)}`;
}

function docker(args: string[], input?: string): string {
  return execFileSync("docker", args, { encoding: "utf8", input, maxBuffer: 1 << 30, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
}

/** The sandbox image, built from Dockerfile the first time this version of it is needed. */
function ensureImage() {
  try {
    docker(["image", "inspect", IMAGE]);
  } catch {
    say(`Building ${IMAGE}…`);
    docker(["build", "-q", "-t", IMAGE, "-"], dockerfile);
  }
}

/** Runs one claimed run to its end, reporting as it goes. */
export async function runOne(file: Bakeoff, run: Run, token: string): Promise<void> {
  const redact = redactor(token);
  const dir = join(RUNS, `run-${run.id}-${run.started ?? Date.now()}`);
  const name = `bakeoff-${run.id}-${process.pid}`;
  mkdirSync(dir, { recursive: true });
  const pending: Omit<Entry, "at">[] = [];
  /** The model the agent said it runs on, until it is sent. */
  let model: string | undefined;
  let sent = 0;
  let sending = Promise.resolve();
  /** Sends the output so far, after what is being sent: one send at a time, in order. */
  /**
   * Sends the output so far, after what is being sent: one send at a time, in order. What the file refuses is told on
   * the run in a note; what couldn't be sent for another reason (the connection) goes back to be sent at the next one.
   */
  const flush = () =>
    (sending = sending.then(async () => {
      const batch = pending.splice(0).slice(0, Math.max(0, LIMITS.entries - sent)).map((e) => ({ ...e, text: cut(redact(e.text), LIMITS.entry) }));
      let lost = 0;
      let why: string | undefined;
      for (let i = 0; i < batch.length; i += 100) {
        const chunk = batch.slice(i, i + 100);
        try {
          const result = await sendLog(file, run.id, chunk, model && cut(model, 100));
          if (result.refused < chunk.length) model = undefined;
          sent += chunk.length - result.refused;
          lost += result.refused;
          why ??= result.why;
        } catch (e) {
          pending.unshift(...batch.slice(i));
          say(`Run ${run.id}: couldn't send output, again at the next send: ${e instanceof Error ? e.message : String(e)}`);
          break;
        }
      }
      if (lost) {
        say(`Run ${run.id}: the file refused ${lost} entries of output: ${why}`);
        await file.call("log", { id: run.id, entries: [{ kind: "note", text: cut(redact(`${lost} ${lost === 1 ? "entry" : "entries"} of the agent's output didn't reach this run: the file refused ${lost === 1 ? "it" : "them"} (${why}).`), LIMITS.entry) }] }).catch(() => {});
      }
    }).catch((e: unknown) => void say(`Run ${run.id}: couldn't send output: ${e instanceof Error ? e.message : String(e)}`)));
  try {
    ensureImage();
    say(`Run ${run.id}: started.`);
    const agent = spawn(
      "docker",
      [
        "run", "--rm", "--init", "--name", name,
        "--cap-add", "NET_ADMIN", "--sysctl", "net.ipv6.conf.all.disable_ipv6=1",
        "--memory", "8g", "--cpus", "4", "--pids-limit", "4096",
        "-v", `${dir}:/work`, "-w", "/work",
        "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-e", "ENABLE_CLAUDEAI_MCP_SERVERS=false", "-e", "DISABLE_AUTOUPDATER=1",
        IMAGE, "bash", "-c", sandbox, "sandbox", run.prompt, run.model ?? "", run.effort ?? "",
      ],
      { env: { PATH: process.env.PATH, HOME: process.env.HOME, CLAUDE_CODE_OAUTH_TOKEN: token }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    let failed: string | undefined;
    agent.stderr.on("data", (chunk: Buffer) => void (stderr = (stderr + chunk.toString()).slice(-4000)));
    const lines = createInterface({ input: agent.stdout });
    lines.on("line", (line) => {
      for (const e of entriesOf(line)) pending.push(e);
      try {
        const event = JSON.parse(line);
        if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") model = event.model;
        if (event.type === "result" && event.is_error) failed = `The agent ended with an error (${event.subtype}).`;
      } catch {
        // Not JSON: a note already.
      }
    });
    const timer = setTimeout(() => {
      failed = `Stopped after ${TIMEOUT_MS / 60_000} minutes.`;
      spawn("docker", ["kill", name], { stdio: "ignore" });
    }, TIMEOUT_MS);
    const ticker = setInterval(() => void flush(), FLUSH_MS);
    const code = await new Promise<number>((resolve) => agent.on("close", (c) => resolve(c ?? 1)));
    clearTimeout(timer);
    clearInterval(ticker);
    if (code !== 0) {
      failed ??= `The agent exited with ${code}.`;
      for (const line of stderr.trim().split("\n").filter(Boolean).slice(-20)) pending.push({ kind: "note", text: line });
    }
    await flush();

    const built = JSON.parse(
      docker(["run", "--rm", "--network", "none", "--user", "node", "-v", `${dir}:/work`, "-w", "/work", IMAGE, "node", "--input-type=module", "-e", collect, JSON.stringify({ files: LIMITS.files, fileText: LIMITS.fileText, runText: LIMITS.runText })]),
    ) as { files: File[]; commits: Commit[]; more: number };
    if (built.more) {
      pending.push({ kind: "note", text: `The repository has ${built.more} more files than Bakeoff keeps (${LIMITS.files}).` });
      await flush();
    }
    let batch: File[] = [];
    let bytes = 0;
    const send = async () => {
      if (batch.length) await file.call("add_files", { id: run.id, files: batch });
      batch = [];
      bytes = 0;
    };
    for (const f of built.files) {
      const clean = f.text === undefined ? f : { ...f, text: redact(f.text) };
      const size = JSON.stringify(clean).length;
      if (bytes + size > BATCH_BYTES) await send();
      batch.push(clean);
      bytes += size;
    }
    await send();
    const commits = built.commits.map((c) => ({ ...c, subject: cut(redact(c.subject), LIMITS.subject) }));
    await file.call("finish", { id: run.id, status: failed ? "failed" : "done", commits, ...(failed && { error: cut(redact(failed), LIMITS.error) }) });
    say(`Run ${run.id}: ${failed ?? "done"} (${built.files.length} files, ${commits.length} commits).`);
  } catch (error) {
    const why = `The runner failed: ${error instanceof Error ? error.message : String(error)}`;
    say(`Run ${run.id}: ${why}`);
    await flush();
    await file.call("finish", { id: run.id, status: "failed", commits: [], error: cut(redact(why), LIMITS.error) }).catch(() => {});
  } finally {
    spawn("docker", ["rm", "-f", name], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Takes queued runs for good: claims one, runs it, and when none waits, waits for `queued`. */
export async function serve(file: Bakeoff, runner: string, token: string): Promise<never> {
  let cursor: string | undefined;
  for (;;) {
    try {
      const { run } = await file.call<{ run: Run | null }>("claim", { runner, agents: ["claude-code"] });
      if (run) {
        await runOne(file, run, token);
        continue;
      }
      const waited = await file.call<{ cursor: string }>("wait_for_events", { names: ["queued"], ...(cursor && { cursor }) });
      cursor = waited.cursor;
    } catch (error) {
      if (error instanceof SignedOut) throw error;
      say(`${error instanceof Error ? error.message : String(error)}; again in 30s.`);
      await file.close();
      await sleep(30_000);
    }
  }
}

if (import.meta.main) {
  const [link] = process.argv.slice(2);
  const token = process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "";
  if (!link || !URL.canParse(link)) {
    process.stderr.write("usage: bakeoff-runner <the Bakeoff file's CLI URL>   (CLAUDE_CODE_OAUTH_TOKEN in the environment)\n");
    process.exit(2);
  }
  if (!token) {
    process.stderr.write("bakeoff-runner: CLAUDE_CODE_OAUTH_TOKEN isn't set: the agent's Claude account token.\n");
    process.exit(2);
  }
  const runner = (process.env.BAKEOFF_RUNNER || hostname().split(".")[0]!).slice(0, 100);
  const file = new Bakeoff(() => connect({ url: link, command: "bakeoff", endpoint: `${link}/mcp` }, { name: "bakeoff-runner", version: pkg.version }));
  say(`${runner} runs ${link}'s queued runs (${IMAGE}).`);
  ensureImage();
  await serve(file, runner, token).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
