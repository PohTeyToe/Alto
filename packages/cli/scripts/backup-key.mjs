#!/usr/bin/env node
// The backup release key (docs/release-keys.md), kept in its owner's Bitwarden, encrypted with a code that is only on
// paper. A person runs this in a terminal, on a computer no agent runs on, from a commit somebody has read:
//   node scripts/backup-key.mjs make    makes an Ed25519 key, puts its private half (PEM, encrypted) into Bitwarden as a
//                                       secure note, reads it back from there and shows the code, once, and the public half
//   node scripts/backup-key.mjs check   asks for the code, opens the note with it, and says which keys src/release.ts pins
//                                       on main, as `git fetch` last got it: read as text, never run
//   node scripts/backup-key.mjs open    asks for the code and gives the private half to a pipe, for the deploy runner
//   --server <https address>            an account that isn't on bitwarden.com: https://vault.bitwarden.eu, say
// The private half goes nowhere else: no file, no clipboard, not the terminal, and Bitwarden's own command line (bw) gets
// it encrypted. bw asks for the sign-in itself, keeps what it syncs in a folder made for this run, and is signed out after.
import { spawnSync } from "node:child_process";
import { createPrivateKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { isatty } from "node:tty";
import { fileURLToPath } from "node:url";
import { RELEASE_KEYS, fingerprint, releaseKeyOf } from "../src/release.ts";

const NAME = "Alto backup release key";
const [mode, flag, server] = process.argv.slice(2);
if (!["make", "check", "open"].includes(mode) || (flag !== undefined && (flag !== "--server" || !/^https:\/\/\S+$/.test(server ?? "")))) stop("Usage: node scripts/backup-key.mjs make | check | open [--server <https address>]");
if (!isatty(0)) stop("Run this yourself, in a terminal, on a computer no agent runs on (docs/release-keys.md).");
if (mode === "open" && isatty(1)) stop("This gives a private key: pipe it to where it goes (docs/release-keys.md), not to the terminal.");

const folder = mkdtempSync(join(tmpdir(), "alto-backup-key-"));
const env = { ...process.env, BITWARDENCLI_APPDATA_DIR: folder };
delete env.BW_SESSION;
/** Signs out of Bitwarden and deletes what bw synced (the vault, encrypted). */
function leave() {
  if (env.BW_SESSION) spawnSync("bw", ["logout"], { env, stdio: "ignore" });
  delete env.BW_SESSION;
  rmSync(folder, { recursive: true, force: true });
}
process.on("exit", leave);
// They reach bw too, which ends; then this does, through `exit`.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(1));

function stop(why) {
  console.error(why);
  process.exit(1);
}

/** The note's name, once Bitwarden was asked to keep it. */
let made;

/** What bw answers. Its questions and errors go to the terminal, what it answers only here. */
function bw(args, input) {
  const { status, stdout, error } = spawnSync("bw", args, { env, input, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: [input === undefined ? "inherit" : "pipe", "pipe", "inherit"] });
  if (error?.code === "ENOENT") stop("Bitwarden's command line isn't here: brew install bitwarden-cli");
  if (error || status !== 0) stop(`Bitwarden's bw ${args[0]} failed. ${made ? `If there is a note "${made}" in Bitwarden, delete it, then run this again.` : "Run this again."}`);
  return stdout;
}

/** A code of 25 letters and digits, 5 bits each, with no I, O, 0 or 1. */
const newCode = () => Array.from(randomBytes(25), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b & 31]).join("");
/** The code as it was typed: spaces, dashes and small letters don't matter. */
const codeOf = (typed) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** The key in a note, opened with the code; undefined when the code isn't its. */
function opened(note, code) {
  try {
    const pem = /-----BEGIN ENCRYPTED PRIVATE KEY-----[\s\S]*-----END ENCRYPTED PRIVATE KEY-----/.exec(note)?.[0];
    const key = pem && createPrivateKey({ key: pem, passphrase: code });
    return key?.asymmetricKeyType === "ed25519" ? key : undefined;
  } catch {
    return undefined;
  }
}

/** The keys src/release.ts pins on main. Only as text: code of a commit nobody read doesn't run here. */
function pinnedOnMain() {
  const { status, stdout: text } = spawnSync("git", ["-C", dirname(fileURLToPath(import.meta.url)), "show", "origin/main:packages/cli/src/release.ts"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (status !== 0) stop("src/release.ts on main can't be read here: fetch it first (docs/release-keys.md).");
  const one = (line) => {
    const found = [...text.matchAll(line)];
    if (found.length !== 1) stop("src/release.ts on main doesn't pin its keys in the form this knows, so nothing can be said of them. Say so before anything is released.");
    return found[0][1];
  };
  one(/^(export const RELEASE_KEYS: readonly string\[\] = \[FIRST_KEY, BACKUP_KEY\]\.filter\(\(k\) => k !== undefined\);)$/gm);
  const first = one(/^const FIRST_KEY = "([^"\n]+)";$/gm);
  const backup = one(/^const BACKUP_KEY: string \| undefined = (?:"([^"\n]+)"|undefined);$/gm);
  // Any other key written anywhere in the file is told too.
  return { first, backup, others: [...new Set(text.match(/MCowBQYDK2VwAyEA[\w+/]{43}=/g))].filter((key) => key !== first && key !== backup) };
}

function ask(question) {
  return new Promise((answer) => {
    const lines = createInterface({ input: process.stdin, output: process.stderr });
    lines.on("SIGINT", () => stop(""));
    lines.question(question, (said) => (lines.close(), answer(said)));
  });
}

if (server) bw(["config", "server", server]);
console.error("Sign in to Bitwarden:");
env.BW_SESSION = bw(["login", "--raw"]).trim();
// bw leaves the terminal as its password question needed it, where Ctrl-C does nothing.
spawnSync("stty", ["sane"], { stdio: ["inherit", "ignore", "ignore"] });
if (mode === "make") {
  const { privateKey } = generateKeyPairSync("ed25519");
  const ours = releaseKeyOf(privateKey);
  const code = newCode();
  const name = `${NAME}, ${new Date().toISOString().slice(0, 10)} (${fingerprint(ours).slice(0, 8)})`;
  const pem = privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: code });
  made = name;
  // A secure note in the person's own vault, which Bitwarden's apps show only after the master password again.
  const item = { type: 2, secureNote: { type: 0 }, name, notes: `Public half: ${ours}\nPrivate half, encrypted with the code on paper:\n${pem}`, reprompt: 1 };
  const { id } = JSON.parse(bw(["create", "item"], Buffer.from(JSON.stringify(item)).toString("base64")));
  bw(["sync", "--force"]);
  const kept = opened(bw(["get", "notes", id]), code);
  if (!kept || releaseKeyOf(kept) !== ours) stop(`Bitwarden doesn't give the key back as it was made. Delete the note "${name}" there and run this again.`);
  leave();
  console.log(`\nThe key is in Bitwarden, as "${name}".\n
1. Write this code on paper. It is shown only now, and the key can't be opened without it.
   Keep the paper away from any computer, and don't put the code into Bitwarden:\n
   ${code.match(/.{5}/g).join(" ")}\n
2. Send this, the public half. It isn't secret:\n
   ${ours}
   fingerprint ${fingerprint(ours)}\n
Then close this window, so the code doesn't stay on the screen.\n`);
} else {
  bw(["sync"]);
  const notes = JSON.parse(bw(["list", "items", "--search", NAME])).flatMap(({ name, notes }) => (notes?.includes("BEGIN ENCRYPTED PRIVATE KEY") ? [{ name, notes, half: /^Public half: (\S+)$/m.exec(notes)?.[1] }] : []));
  leave();
  if (!notes.length) stop(`Bitwarden has no note named "${NAME}" with a key in it.`);
  let mine;
  for (let tries = 3; !mine; tries--) {
    const code = codeOf(await ask("The code on your paper: "));
    mine = notes.map((note) => ({ ...note, key: opened(note.notes, code) })).find(({ key }) => key);
    if (!mine) console.error(`That code opens none of these: ${notes.map(({ name }) => `"${name}"`).join(", ")}.`);
    if (!mine && tries === 1) stop("If the paper can't be read any more, make a new backup key.");
  }
  const ours = releaseKeyOf(mine.key);
  if (mode === "open") {
    process.stdout.write(mine.key.export({ type: "pkcs8", format: "pem" }));
    console.error(`Gave the private half of "${mine.name}".`);
  } else {
    const { first, backup, others } = pinnedOnMain();
    console.log(`\nThe code opens "${mine.name}".\n\nsrc/release.ts on main pins:`);
    /** Whose a key is, as far as this commit and the person's own Bitwarden know. */
    const whose = (key) => (key === ours ? "yours, the one you just opened" : key === RELEASE_KEYS[0] ? "the first key, as this commit knows it" : notes.find(({ half }) => half === key)?.name);
    const said = (what, key) => console.log(`- ${what}: ${key} (${whose(key) ?? "UNKNOWN"})`);
    said("first key", first);
    if (backup) said("backup key", backup);
    else console.log("- backup key: none yet");
    for (const key of others) said("another key in the file", key);
    if ([first, backup, ...others].some((key) => key && !whose(key))) stop("\nNOT GOOD: a key there is unknown. Say so before anything is released.");
    if (backup !== ours) stop(`\nNOT PINNED: your key isn't the backup key there${backup ? "" : " yet"}.`);
    console.log("\nGOOD: your key is the backup key there, and no key is unknown.");
  }
}
