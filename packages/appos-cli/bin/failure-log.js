// A CLI's failures, for whoever watches this machine (nomOS Server reads ~/.local/state/<tool>/cli-errors.log as error
// cases): one line each, its time, the command's name (its first words, never its arguments or values) and what
// happened: the exit code, or a crash's error class and the file it came from. Never throws.
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The command's name: up to two leading words that look like subcommands. */
export function commandName(tool, argv) {
  const words = [];
  for (const a of argv) {
    if (words.length === 2 || !/^[a-z][a-z0-9-]{0,30}$/.test(a)) break;
    words.push(a);
  }
  return [tool, ...words].join(" ");
}

/** A crash as a line says it: the error's class, and the file of its first frame that's the CLI's own. */
export function crashText(error) {
  const name = error instanceof Error ? error.name || "Error" : typeof error;
  const frame = error instanceof Error ? /\((?:file:\/\/)?[^()]*?((?:packages|apps|dist|bin|src)\/[^():]+)/.exec(error.stack ?? "")?.[1] : undefined;
  return `crashed: ${name}${frame ? ` at ${frame}` : ""}`;
}

export function logFailure(tool, argv, what) {
  try {
    const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), tool);
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "cli-errors.log"), `${new Date().toISOString()} ${commandName(tool, argv)}: ${what}\n`);
  } catch {
    // Nowhere to write: the failure is the command's own to say.
  }
}
