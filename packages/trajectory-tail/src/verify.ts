// trajectory-tail verify: the rule everything else follows, checked on a real log. A Claude Code session read as the host
// reads it (chunks cut at random bytes, resent, out of order, tool outputs before and after their results) must give
// the document a whole-log fold gives for the same bytes. Prints sizes and timings only, never the log's contents.
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { NAMESPACE, claudeCodeFold, claudeCodeSessionDocument, foldText } from "@assistant-ui/trajectory/convert";
import { PREFIX, prefixDigest } from "./ingest.ts";
import { createTrace } from "./trace.ts";

export interface VerifyOptions {
  /** The session's log, ~/.claude/projects/<project>/<session>.jsonl. */
  log: string;
  /** Read only the first this many bytes of it (cut back to a line end). */
  slice?: number;
  /** How many chunked reads, each with its own cuts. */
  runs: number;
  /** Add a rewind past the slice: a prompt whose parent is a step line this far into the log (0..1). */
  rewind?: number;
  /** After the rewind, go back to the branch it left (the fold replays the log for that). */
  revive?: boolean;
  seed: number;
}

/** A seeded random number generator (mulberry32), so a failing run can be read again. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function readLog(path: string, slice: number | undefined): Buffer {
  const fd = openSync(path, "r");
  try {
    const size = Math.min(fstatSync(fd).size, slice ?? Infinity);
    const buf = Buffer.allocUnsafe(size);
    let at = 0;
    while (at < size) {
      const n = readSync(fd, buf, at, size - at, at);
      if (n === 0) throw new Error("The log was truncated. Rerun verify on a stable copy.");
      at += n;
    }
    return buf.subarray(0, buf.lastIndexOf(0x0a) + 1);
  } finally {
    closeSync(fd);
  }
}

/**
 * A rewind: a new prompt under a user line `at` of the way in, so every line after it leaves the path; `revive`: then
 * a prompt under the log's last line, which brings the branch the rewind left back.
 */
function withRewind(bytes: Buffer, at: number, revive: boolean): Buffer {
  const lines = bytes.toString("utf8").split("\n");
  let last: string | undefined;
  for (let i = lines.length - 1; i >= 0 && !last; i--) {
    try {
      const o = JSON.parse(lines[i]!);
      if (["user", "assistant", "system"].includes(o.type) && typeof o.uuid === "string") last = o.uuid;
    } catch {
      continue;
    }
  }
  for (let i = Math.floor(lines.length * at); i < lines.length; i++) {
    let o: { type?: string; uuid?: string; sessionId?: string; timestamp?: string };
    try {
      o = JSON.parse(lines[i]!);
    } catch {
      continue;
    }
    if (o.type !== "user" || typeof o.uuid !== "string") continue;
    const prompt = (parentUuid: string | undefined, content: string) => JSON.stringify({ type: "user", uuid: crypto.randomUUID(), parentUuid, sessionId: o.sessionId, timestamp: new Date(Date.parse(o.timestamp ?? "") + 1000 || 0).toISOString(), message: { role: "user", content } });
    const added = [prompt(o.uuid, "(trajectory-tail verify: a rewind)"), ...(revive ? [prompt(last, "(trajectory-tail verify: back)")] : [])];
    return Buffer.concat([bytes, Buffer.from(`${added.join("\n")}\n`)]);
  }
  return bytes;
}

export async function verify(options: VerifyOptions): Promise<boolean> {
  const project = basename(dirname(options.log));
  const session = basename(options.log, ".jsonl");
  const path = `${project}/${session}.jsonl`;
  let bytes = readLog(options.log, options.slice);
  if (options.rewind !== undefined) bytes = withRewind(bytes, options.rewind, options.revive ?? false);
  const results = new Map<string, Buffer>();
  const dir = join(dirname(options.log), session, "tool-results");
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith(".txt")) results.set(`${project}/${relative(dirname(options.log), join(dir, f))}`, readFileSync(join(dir, f)));

  // The whole log, folded at once.
  let t = performance.now();
  const whole = claudeCodeFold({ path, session, persisted: (name) => results.get(name)?.toString("utf8") });
  if (bytes.length < 400e6) foldText(whole, bytes.toString("utf8"));
  else throw new Error("verify reads at most 400 MB whole: give --slice");
  // The tailer sends nothing until the first newline, so the host has no log yet.
  const wholeDocument = claudeCodeSessionDocument(bytes.length ? [whole.trajectory()] : [], session, whole.title, whole.cost);
  const expected = JSON.stringify(wholeDocument);
  const wholeMs = performance.now() - t;
  process.stdout.write(`whole: ${(bytes.length / 1e6).toFixed(1)} MB, ${whole.steps.length} steps, ${wholeMs.toFixed(0)} ms\n`);

  // Every channel notification the log took in (a user line's <channel> blocks, a queued prompt's) is a step of its own.
  const blocks = channelBlocks(bytes.toString("utf8"));
  const channelSteps = whole.steps.filter((s) => (s.extensions?.[NAMESPACE] as { channel?: unknown } | undefined)?.channel !== undefined).length;
  process.stdout.write(`channels: ${blocks} blocks in, ${channelSteps} steps out${blocks === channelSteps ? "" : " (DIFFERENT: a notification was lost or doubled; a rewind past one also drops it)"}\n`);
  let ok = blocks === channelSteps;
  for (let run = 0; run < options.runs; run++) {
    const rand = random(options.seed + run);
    const trace = createTrace(session);
    const pending = [...results.keys()].sort(() => rand() - 0.5);
    let offset = 0;
    let chunks = 0;
    let conflicts = 0;
    t = performance.now();
    const sendResult = () => {
      const name = pending.pop();
      if (!name) return;
      const body = results.get(name)!;
      const half = Math.floor(body.length / 2);
      trace.accept(name, 0, body.subarray(0, half));
      trace.accept(name, half, body.subarray(half), { complete: true });
    };
    while (offset < bytes.length) {
      // Cut anywhere, mostly small; now and then resend what was sent or skip ahead, as a lost answer would.
      const r = rand();
      const len = Math.max(1, Math.floor(r < 0.7 ? rand() * 4096 : r < 0.95 ? rand() * 256 * 1024 : rand() * 2 * 1024 * 1024));
      const resend = rand() < 0.03;
      const skipAhead = !resend && rand() < 0.03;
      let at = offset;
      if (resend) at = Math.max(0, offset - Math.floor(rand() * 8192));
      else if (skipAhead) at = offset + 1 + Math.floor(rand() * 100);
      const end = Math.min(bytes.length, at + len);
      const digest = prefixDigest(bytes.subarray(Math.max(0, at - PREFIX), at));
      const answer = trace.accept(path, at, bytes.subarray(at, end), { digest });
      chunks++;
      if (answer.status === 200) offset = answer.acked;
      else {
        conflicts++;
        offset = answer.expected;
      }
      if (rand() < 0.02) sendResult();
    }
    while (pending.length) sendResult();
    const document = trace.document();
    const same = JSON.stringify(document) === expected;
    ok &&= same;
    process.stdout.write(`chunked run ${run + 1}: ${chunks} chunks (${conflicts} answered 409), ${(performance.now() - t).toFixed(0)} ms: ${same ? "same as whole" : `DIFFERENT at ${firstDifference(wholeDocument, document)}`}\n`);
  }
  return ok;
}

/** Where two documents first differ: the path and the kinds of value there, never the values. */
function firstDifference(a: unknown, b: unknown, path = "document"): string | undefined {
  if (a === b) return undefined;
  const kind = (v: unknown) => (typeof v === "string" ? `string(${v.length})` : Array.isArray(v) ? `array(${v.length})` : v === null ? "null" : typeof v);
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return `${path}: ${kind(a)} vs ${kind(b)}`;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.join() !== kb.join() && !Array.isArray(a)) return `${path}: keys [${ka.join()}] vs [${kb.join()}]`;
  for (const k of new Set([...ka, ...kb])) {
    const d = firstDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    if (d) return d;
  }
  return undefined;
}

/** The <channel> blocks the main thread took in: in user lines and queued prompts, each line once (by uuid). */
function channelBlocks(text: string): number {
  const seen = new Set<string>();
  let count = 0;
  for (const line of text.split("\n")) {
    if (!line.includes("<channel ")) continue;
    let o: { type?: string; uuid?: string; isSidechain?: boolean; message?: { content?: unknown }; attachment?: { type?: string; prompt?: unknown } };
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o.isSidechain || !o.uuid || seen.has(o.uuid)) continue;
    const content = o.type === "user" ? o.message?.content : o.type === "attachment" && o.attachment?.type === "queued_command" ? o.attachment.prompt : undefined;
    const said = typeof content === "string" ? content : Array.isArray(content) ? content.map((c: { type?: string; text?: string }) => (c?.type === "text" ? (c.text ?? "") : "")).join("\n") : "";
    if (!said.includes("<channel ")) continue;
    seen.add(o.uuid);
    count += said.match(/<channel source="/g)?.length ?? 0;
  }
  return count;
}
