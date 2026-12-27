#!/usr/bin/env node
/**
 * @alto-os/cli: the `alto` command from npm. It only leads to the Alto CLI (packages/cli): the first run installs the
 * release alto-os.com serves, once its signature verifies, and every run starts that one, which updates itself from then
 * on (packages/cli/src/self-update.ts). So this package needs a new version only when this file or the release keys change
 * (packages/cli/docs/release-keys.md).
 *
 * The release goes in a folder of this account's own, laid out as an npm global prefix, which is what the CLI updates.
 * npm's own global folder stays npm's: installing, updating or removing this package never meets a file the CLI wrote.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { verifyRelease } from "../../cli/src/release.ts";

const SITE = "https://alto-os.com";
const windows = process.platform === "win32";
const data = process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
const home = join(data, "alto-cli");
/** The CLI in `home`: on POSIX its command, which an update never leaves missing (self-update.ts pointAt). */
const command = join(home, windows ? "node_modules/alto-cli/bin/alto.js" : "bin/alto");

async function get(path: string): Promise<Response> {
  const response = await fetch(SITE + path, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${SITE} answered ${response.status}`);
  return response;
}

/** npm beside the Node running this, else the PATH's. On Windows npm is a script Node can't start, so its JavaScript is run. */
function npm(args: string[]) {
  const bin = dirname(process.execPath);
  if (windows) return promisify(execFile)(process.execPath, [join(bin, "node_modules/npm/bin/npm-cli.js"), ...args]);
  const beside = join(bin, "npm");
  return promisify(execFile)(existsSync(beside) ? beside : "npm", args);
}

/** Installs the release the site serves into `home`: made beside it, then renamed, so several first runs at once each find a whole one. */
async function install(): Promise<void> {
  const { version, stamp, build, signature } = await (await get("/alto-cli.json?names=alto-cli")).json();
  const tgz = new Uint8Array(await (await get("/alto-cli.tgz")).arrayBuffer());
  if (!verifyRelease(tgz, { name: "alto-cli", version, stamp, build }, signature)) throw new Error(`the signature of the release ${SITE} serves doesn't verify`);
  mkdirSync(data, { recursive: true });
  const made = mkdtempSync(`${home}-`);
  const clean = () => rmSync(made, { recursive: true, force: true });
  const stop = () => process.exit(130);
  process.on("exit", clean).on("SIGINT", stop).on("SIGTERM", stop);
  try {
    const file = join(made, "alto-cli.tgz");
    writeFileSync(file, tgz);
    // As self-update.ts installs a release.
    await npm(["install", "--global", "--prefix", made, "--allow-file=all", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error", file]);
    rmSync(file);
    try {
      renameSync(made, home);
    } catch (error) {
      // Another first run was faster, or what's there isn't a whole CLI.
      if (existsSync(command)) return;
      if (!existsSync(home)) throw error;
      rmSync(home, { recursive: true, force: true });
      renameSync(made, home);
    }
  } finally {
    clean();
    process.off("exit", clean).off("SIGINT", stop).off("SIGTERM", stop);
  }
}

if (!existsSync(command)) {
  if (process.stderr.isTTY) console.error("alto: getting the Alto CLI from alto-os.com. This happens once.");
  try {
    await install();
  } catch (error) {
    // npm says why on stderr; fetch, in its cause.
    const { message, cause, stderr } = error as Error & { cause?: Error; stderr?: string };
    console.error(`alto: the Alto CLI couldn't be installed from alto-os.com: ${stderr?.trim() || message}${cause ? ` (${cause.message})` : ""}`);
    process.exit(1);
  }
}
await import(pathToFileURL(realpathSync(command)).href);
