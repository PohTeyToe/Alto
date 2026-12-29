import { resolve } from "node:path";
import { DEV_COMMANDS } from "../src/dev-tool.ts";
import { printable } from "../src/remote.ts";

/** The folder the command was typed in: pnpm runs this script in the repo root and names that folder INIT_CWD. */
export const typedIn = process.env.INIT_CWD ?? process.cwd();
/** A path argument, as typed in that folder. */
export const pathArg = (path) => resolve(typedIn, path);
/** Set by `alto dev`: errors throw (and the watch goes on) instead of exiting. */
let keepAlive = false;

export function keepWatchingOnError() {
  keepAlive = true;
}

export function serverLine(text) {
  console.log(process.stdout.isTTY && typeof text === "string" ? printable(text) : text);
}

export function die(message) {
  if (keepAlive) throw new Error(message);
  console.error(printable(message));
  process.exit(1);
}

/** What `--version` printed when these commands were a script of their own (scripts/alto.mjs): Alto's version. */
const CLI_VERSION = "0.0.1";

const USAGE =
  "usage:\n" +
  "  alto push <dir|file.wbn> [--name <slot>] [--key <keyfile>] [--did <did>]\n" +
  "             [--url <alto-url>] [--token <token>] [--no-build]\n" +
  "  alto dev <dir> [--url <alto-url>] [--port <port>] [--no-build] [--no-open] [--json]\n" +
  "             serve the app on this computer in dev mode, open the link it prints (Alto's /dev/run), and\n" +
  "             rebuild on every change; the link is the only way a dev build opens, and only while this runs.\n" +
  "             A manifest's did:web or did:plc runs as the dev key's did:key. --url: the Alto the link names\n" +
  "             ($ALTO_URL, default https://alto-os.com). --port: another port than the folder's own.\n" +
  "             --json: one JSON line per event ({\"link\"}, {\"build\"}, {\"error\"})\n" +
  "  alto sign <dir|file.wbn> --key <keyfile> [--did <did>] [--out <file.wbn> | --in-place]\n" +
  "             [--build <n>] [--no-build]\n" +
  "             prints the file it wrote: <dir>.wbn for a folder; for app.wbn a second file beside it, app.signed.wbn,\n" +
  "             app.wbn staying as it is (before Dec 27, 2026 it was overwritten). --in-place: overwrite it. --out:\n" +
  "             the file to write\n" +
  "             --build: the build, for a manifest with no alto.build and no update feed\n" +
  "  alto pack <dir> [--out <file.wbn>] [--no-build]\n" +
  "             an unsigned .wbn, for a site that embeds it (@alto-os/sdk)\n" +
  "  alto publish <dir> --key <keyfile> [--did <did>] --out <dir> [--channel <name>] [--feed <file>]\n" +
  "                [--keep <n>] [--no-build]\n" +
  "             a manifest without alto.build gets 1 + the highest build its feeds list\n" +
  "  alto prune <dir|feed.json> --keep <n>\n" +
  "             a feed keeps its newest n builds and those marked \"pinned\": true; the others' bundles go\n" +
  "             unless another .json feed in the folder lists them\n" +
  "  alto promote <dir> --from <channel|feed.json> --to <channel|feed.json> [--build <n>]\n" +
  "  alto keygen [<keyfile>] [--did did:web:<host>[:path]]\n" +
  "  alto origin <did> --parent <origin> [--sandbox <origin template>]\n" +
  "             the app's origin in the page at <origin> that embeds it. A page that adds a salt (Alto does)\n" +
  "             runs it on an origin only it knows: in Alto, App info shows it\n" +
  "  alto secrets <dir> [--key <keyfile> | --mint <origin>] [--did <did>] [--env <file> | --clear] [--cloud <Alto origin>]\n" +
  "             the app's server env (not NEXT_PUBLIC_*), for its server Worker and LiveWorkers in the Alto\n" +
  "             cloud: a Next app's .env files, else <dir>/.env; --env <file> (relative to <dir>) reads only that file; without --key, Mint signs their digest\n" +
  "             with the key it holds for the app (alto login): the Alto cloud's, or --mint's for another host.\n" +
  "             Each upload replaces the app's whole set: a secret it doesn't name is removed. It says which\n" +
  "             names it set and removed, never a value. With no secret to send it stops, and changes nothing;\n" +
  "             --clear removes them all, reading no .env\n" +
  "  alto git-setup [<Alto origin>]\n" +
  "             git signs in to Alto's files (git clone <Alto>/<handle>/<name>.git) through alto git-credential:\n" +
  "             sets credential.<Alto origin>.helper and .useHttpPath in your global Git config, nothing else\n" +
  "  alto git-credential --origin <Alto origin> <get|store|erase>\n" +
  "             git's credential helper (git runs it)\n" +
  "  alto --version\n" +
  "  token: push's --token, $ALTO_TOKEN, or a .alto-token file in the Alto repo or this folder\n" +
  "  url:   push's --url, $ALTO_URL, default http://localhost:10031 (Alto's dev server)\n" +
  "  cloud: secrets' --cloud or git-setup's origin, else $ALTO_SITE, else https://alto-os.com (secrets: its older\n" +
  "         address, https://appos.assistant-ui.workers.dev, while you are signed in only there)\n" +
  "  ALTO_NO_BROWSER=1: git's sign-in (git-credential) asks you to paste the page it lands on, opening no browser\n" +
  "  did:   the key's did:key by default; did:web:… or did:plc:… for published apps\n" +
  "  build: alto.build in the manifest, one number per bundle. alto.minimumBuild (1 up to the build) is the\n" +
  "         oldest build a copy that ran this one may go back to";

function usage(code = 1) {
  console.error(USAGE);
  process.exit(code);
}

/** The flags that take a value: each one USAGE names with its value (`--key <keyfile>`). */
const VALUE_FLAGS = new Set([...USAGE.matchAll(/--([a-z]+) </g)].map((m) => m[1]));

/** A command used wrong: says why in one line, then the command's own lines of USAGE (all of it for an unknown command). */
export function misuse(why, cmd) {
  const lines = USAGE.split("\n");
  const at = lines.findIndex((l) => l.startsWith(`  alto ${cmd} `));
  let own = [];
  if (at >= 0) {
    own = [lines[at]];
    for (let i = at + 1; i < lines.length && /^ {5,}/.test(lines[i]); i++) own.push(lines[i]);
  }
  console.error(`alto: ${why}`);
  console.error(own.length ? `usage:\n${own.join("\n")}` : USAGE);
  process.exit(1);
}

function parseArgs(argv, cmd) {
  const out = { _: [], build: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-build") out.build = false;
    else if (a === "--build") {
      // A build number (sign, promote), not the build step --no-build skips.
      if (argv[i + 1] === undefined) misuse("--build needs a value.", cmd);
      out.buildNumber = argv[++i];
    } else if (a.startsWith("--build=")) out.buildNumber = a.slice("--build=".length);
    else if (a === "--no-open") out.open = false;
    else if (a === "--json") out.json = true;
    else if (a === "--in-place" && cmd === "sign") out.inPlace = true;
    else if (a === "--clear" && cmd === "secrets") out.clear = true;
    else if (a === "-h" || a === "--help") usage(0);
    else if (a.startsWith("--")) {
      const [k, v] = a.includes("=") ? a.slice(2).split(/=(.*)/s) : [a.slice(2), argv[++i]];
      if (!VALUE_FLAGS.has(k)) misuse(`${cmd ? `${cmd} ` : ""}takes no --${k}.`, cmd);
      if (v === undefined) misuse(`--${k} needs a value.`, cmd);
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

export function developerCommands(handlers) {
  const named = new Set([...USAGE.matchAll(/^  alto ([a-z][a-z0-9-]*) /gm)].map((m) => m[1]));
  for (const cmd of new Set([...DEV_COMMANDS.keys(), ...named, ...Object.keys(handlers)])) {
    if (!DEV_COMMANDS.has(cmd) || !named.has(cmd) || !Object.hasOwn(handlers, cmd)) throw new Error(`alto ${cmd} needs a name in dev-tool.ts, a usage line and a handler.`);
  }
  return async function devCommand([cmd, ...rest]) {
    if (cmd === "--version" || cmd === "version") {
      console.log(CLI_VERSION);
      process.exit(0);
    }
    const opts = parseArgs(rest, cmd);
    const command = DEV_COMMANDS.get(cmd);
    if (command && (opts._.length === 1 || (command.optionalTarget && !opts._.length))) {
      const run = handlers[cmd];
      await run(opts._[0], opts);
    } else if (!USAGE.includes(`  alto ${cmd} `)) usage();
    else misuse(`${cmd} takes ${command?.optionalTarget ? "at most one argument" : "one argument"}, not ${opts._.length}.`, cmd);
  };
}
