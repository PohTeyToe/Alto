/**
 * The developer commands: `appos push`, `appos dev`, `appos publish` and the rest
 * are appOS's scripts/appos.mjs, so one `appos` does both. This runs that script with the same arguments: the one in
 * the appOS checkout this CLI itself runs from (its own build of the tools, as `node scripts/appos.mjs` there), else
 * the copy this package ships (dev-tool/appos.mjs: the same script built into one file with no dependencies at pack time, as
 * /__appos/cli.mjs serves it), which works anywhere.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The script's commands, as its usage() lists them; git runs git-credential, so help leaves it out. */
const LISTED = ["push", "dev", "sign", "resign", "pack", "publish", "promote", "prune", "keygen", "origin", "secrets", "git-setup"];
export const DEV_COMMANDS = new Set([...LISTED, "git-credential"]);
/** What appos help says of them, beside devTool(), which it describes. */
export const DEV_HELP = `appos ${LISTED.join(" | ")} …
                                  The developer commands: appOS's scripts/appos.mjs (the checkout's when this CLI runs
                                  from one, else the copy this install ships), as node scripts/appos.mjs runs them.`;

const SHIPPED = resolve(dirname(fileURLToPath(import.meta.url)), "../dev-tool/appos.mjs");

/**
 * The script to run: the appOS checkout's own when this CLI runs from that checkout (its source, or a link to it), else
 * the shipped copy; undefined when there is neither. Never a script found from the folder it runs in: any folder can
 * hold a scripts/appos.mjs and a package.json named "appos", and running the CLI there would run that folder's code.
 */
function devTool(): string | undefined {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    const script = join(dir, "scripts/appos.mjs");
    if (existsSync(script)) {
      try {
        if ((JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string }).name === "appos") return script;
      } catch {
        // Not the appOS repo's package.json: keep looking up.
      }
    }
    if (dirname(dir) === dir) break;
  }
  return existsSync(SHIPPED) ? SHIPPED : undefined;
}

/** Runs it with the command and its arguments, its output as its own; its exit code. */
export async function runDevTool(argv: string[], io: { err: (text: string) => void }): Promise<number> {
  const script = devTool();
  if (!script) {
    io.err("appos: this install has no developer tool. Run it from an appOS checkout (node scripts/appos.mjs), or reinstall the appOS CLI.");
    return 1;
  }
  const child = spawn(process.execPath, [script, ...argv], { stdio: "inherit" });
  return new Promise((done) => {
    child.on("error", (error) => (io.err(`appos: ${error.message}`), done(1)));
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
}
