import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { claudeCodeFold, foldText, type ClaudeCodeFoldOptions } from "@assistant-ui/trajectory/convert";
import type { VerifyOptions } from "./verify.ts";

function checkSize(size: number) {
  if (size > 400e6) throw new Error("verify reads at most 400 MB whole: give --slice");
}

export function readLog(path: string, slice: number | undefined): Buffer {
  const fd = openSync(path, "r");
  try {
    const size = Math.min(fstatSync(fd).size, slice ?? Infinity);
    checkSize(size);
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

/** Try user lines from the requested fraction, then work back from there. A repeated uuid doesn't move the tip. */
function rewindTargets(lines: string[], at: number) {
  const start = Math.floor(lines.length * at);
  type User = { uuid: string; sessionId?: string; timestamp?: string };
  const earlier: User[] = [];
  const later: User[] = [];
  const seen = new Set<string>();
  let tip: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    let o: Partial<User> & { type?: string; attachment?: { type?: string; prompt?: unknown } };
    try {
      o = JSON.parse(lines[i]!);
    } catch {
      continue;
    }
    if (typeof o?.uuid !== "string" || !o.uuid || seen.has(o.uuid)) continue;
    seen.add(o.uuid);
    if (o.type === "user")
      (i < start ? earlier : later).push({
        uuid: o.uuid,
        sessionId: o.sessionId,
        timestamp: o.timestamp,
      });
    const prompt =
      o.type === "attachment" && o.attachment?.type === "queued_command"
        ? o.attachment.prompt
        : undefined;
    if (
      o.type === "user" ||
      o.type === "assistant" ||
      o.type === "system" ||
      typeof prompt === "string" ||
      Array.isArray(prompt)
    )
      tip = o.uuid;
  }
  return { tip, users: later.concat(earlier.reverse()) };
}

/** A sibling can keep every step (parallel tool results, for example). Let the fold decide which branch rewinds. */
export function foldLog(bytes: Buffer, config: ClaudeCodeFoldOptions, { rewind, revive }: VerifyOptions) {
  const text = bytes.toString("utf8");
  const fold = () => foldText(claudeCodeFold(config), text);
  let whole = fold();
  if (rewind === undefined) return { bytes, whole };

  const lines = text.split("\n");
  const { tip, users } = rewindTargets(lines, rewind);
  lines.pop(); // readLog ends at a newline.
  const originalLines = lines.length;
  // The fold can renumber steps in place, or rebuild them from scratch on replay.
  const before = whole.steps.map((step) => ({ ...step }));
  const keepsPrefix = () => before.every((step, i) => isDeepStrictEqual(step, whole.steps[i]));
  const append = (line: string) => {
    const n = lines.push(line);
    whole.line(line, n);
    const replay = whole.replay;
    if (replay) for (let i = 0; i < replay.upTo; i++) whole.replayLine(lines[i]!, i + 1);
  };
  const rewinds = (line: string) => {
    whole.takeChanges();
    append(line);
    const { changed } = whole.takeChanges();
    // Dropping a failed probe can also set `removed`. Skip a full comparison when only the new prompt changed.
    if (
      whole.steps.length === before.length + 1 &&
      changed.size === 1 &&
      changed.has(whole.steps[before.length]!)
    )
      return false;
    return !keepsPrefix();
  };
  for (const o of users) {
    if (o.uuid === tip) continue;
    const prompt = (parentUuid: string, content: string) =>
      JSON.stringify({
        type: "user",
        uuid: crypto.randomUUID(),
        parentUuid,
        sessionId: o.sessionId,
        timestamp: new Date(Date.parse(o.timestamp ?? "") + 1000 || 0).toISOString(),
        message: { role: "user", content },
      });
    const branch = prompt(o.uuid, "(trajectory-tail verify: a rewind)");
    if (!rewinds(branch)) continue;
    // Reuse the fold for probes. If any failed, check the winner alone so only its lines reach the verifier.
    if (lines.length > originalLines + 1) {
      lines.length = originalLines;
      whole = fold();
      if (!rewinds(branch)) continue;
    }
    if (revive && tip) {
      append(prompt(tip, "(trajectory-tail verify: back)"));
      // Their number alone: the fold keeps the board owner's name over a replay, so a message from before it was known
      // has it now. What is in them, the chunked runs compare.
      if (whole.steps.length !== before.length + 1)
        throw new Error("--revive could not restore the original steps after the rewind.");
    }
    const added = Buffer.from(`${lines.slice(originalLines).join("\n")}\n`);
    checkSize(bytes.length + added.length);
    return { bytes: Buffer.concat([bytes, added]), whole };
  }
  throw new Error(
    "--rewind could not drop or change any earlier step. Try a longer log or omit --rewind.",
  );
}
