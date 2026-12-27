#!/usr/bin/env node
/**
 * @alto-os/cli: the `alto` command from npm. It only leads to the Alto CLI (packages/cli): the first run installs the
 * release alto-os.com serves, once its signature verifies, and every run starts that one, which updates itself from then
 * on (packages/cli/src/self-update.ts). So this package needs a new version only when this file or the release keys change.
 * It isn't on npm yet.
 *
 * A CLI trusts the keys it was built with, so one that never got a release with new keys can't get past the old ones. This
 * package brings them: when it was built after the installed release and pins other keys, it installs the release anew.
 *
 * The release goes in a folder of this account's own, laid out as an npm global prefix, which is what the CLI updates.
 * npm's own global folder stays npm's: installing, updating or removing this package never meets a file the CLI wrote.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { RELEASE_KEYS, verifyRelease } from "../../cli/src/release.ts";

const SITE = "https://alto-os.com";
/** When the code this package was built from was committed, as a release's dist/stamp.json says it, in seconds (vite.config.ts). */
declare const __STAMP__: number;
const data = process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
const home = join(data, "alto-cli");
/** The CLI's command in `home`, which an update never leaves missing (self-update.ts pointAt). */
const command = join(home, "bin/alto");

/** Whether the CLI in `home` is there and trusts the right keys: this package's, or a newer release's own. */
function current(): boolean {
  if (!existsSync(command)) return false;
  try {
    const dist = join(dirname(realpathSync(command)), "../dist");
    const { stamp = 0 } = JSON.parse(readFileSync(join(dist, "stamp.json"), "utf8")) as { stamp?: number };
    if (stamp >= __STAMP__) return true;
    // Its text, not an import: Node would keep the old module for the CLI installed in its place. Each key is an Ed25519 SPKI in base64.
    return String(readFileSync(join(dist, "release.js"), "utf8").match(/MCowBQYDK2VwAyEA[\w+/]{43}=/g)) === String(RELEASE_KEYS);
  } catch {
    return false;
  }
}

async function get(path: string): Promise<Response> {
  const response = await fetch(SITE + path, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${SITE} answered ${response.status}`);
  return response;
}

/** npm beside the Node running this, else the PATH's. */
function npm(args: string[]) {
  const beside = join(dirname(process.execPath), "npm");
  return promisify(execFile)(existsSync(beside) ? beside : "npm", args);
}

/** Installs the release the site serves into `home`: made beside it, then renamed, so several runs at once each find a whole one. */
async function install(): Promise<void> {
  const { version, stamp, build, signature } = await (await get("/alto-cli.json?names=alto-cli")).json();
  const tgz = new Uint8Array(await (await get("/alto-cli.tgz")).arrayBuffer());
  if (!verifyRelease(tgz, { name: "alto-cli", version, stamp, build }, signature)) throw new Error(`the signature of the release ${SITE} serves doesn't verify`);
  mkdirSync(data, { recursive: true });
  const made = mkdtempSync(`${home}-`);
  const replaced = `${made}-replaced`;
  const clean = () => [made, replaced].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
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
      // Another run was faster, or what's there has other keys or isn't a whole CLI.
      if (current()) return;
      if (!existsSync(home)) throw error;
      renameSync(home, replaced);
      renameSync(made, home);
    }
  } finally {
    clean();
    process.off("exit", clean).off("SIGINT", stop).off("SIGTERM", stop);
  }
}

if (!current()) {
  const there = existsSync(command);
  if (process.stderr.isTTY) console.error(there ? "alto: installing the Alto CLI from alto-os.com again, for its new release keys." : "alto: getting the Alto CLI from alto-os.com. This happens once.");
  try {
    await install();
  } catch (error) {
    // npm says why on stderr; fetch, in its cause.
    const { message, cause, stderr } = error as Error & { cause?: Error; stderr?: string };
    const why = `the Alto CLI couldn't be installed from alto-os.com: ${stderr?.trim() || message}${cause ? ` (${cause.message})` : ""}`;
    if (!existsSync(command)) {
      console.error(`alto: ${why}`);
      process.exit(1);
    }
    // The one there runs meanwhile, and the next run tries again.
    if (process.stderr.isTTY) console.error(`alto: ${why}\nalto: the installed one runs until that works.`);
  }
}
await import(pathToFileURL(realpathSync(command)).href);
