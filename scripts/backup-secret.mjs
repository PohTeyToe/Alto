#!/usr/bin/env node
// Copies Alto Cloud's sealing secret into its owner's Bitwarden, and proves the copy.
//   node scripts/backup-secret.mjs
//
// Once, with SecretBackup (workers/cloud/secret-backup.ts) live until its UNTIL: run this, check that the cloud's
// logs have one "secret-backup" and its "to" is this run's, then revert the commit, which removes both files.
//
// Its owner runs it, in a terminal: Bitwarden's own CLI asks them for their password and code. The secret is only ever
// in this process and in what it pipes to that CLI: never printed, on the clipboard, in a file or in an argument. The CLI
// works in a folder of its own, deleted at the end. --local reaches a `wrangler dev` of the cloud Worker instead.
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, privateDecrypt, constants } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { getPlatformProxy } from "wrangler";

const local = process.argv.includes("--local");
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("Run this yourself in a terminal: Bitwarden asks for your password.");
  process.exit(2);
}
const NAME = "Alto Cloud sealing secret 1";
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const dir = mkdtempSync(join(tmpdir(), "alto-backup-"));
let session = "";
let signedIn = false;
const bwEnv = () => ({ ...process.env, BITWARDENCLI_APPDATA_DIR: join(dir, "bw"), BW_SESSION: session });
const cleanUp = () => {
  if (signedIn) spawnSync("bw", ["logout"], { stdio: "ignore", env: bwEnv() });
  signedIn = false;
  rmSync(dir, { recursive: true, force: true });
};
// The terminal may be gone (its connection closed): nothing it can't show stops the clean-up.
for (const o of [process.stdout, process.stderr]) o.on("error", () => {});
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
// Ctrl-C, or the connection to this Mac closing.
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => (cleanUp(), process.exit(130)));

class Stopped extends Error {}
/** One bw command: what it answers, or undefined when it failed. What it asks and its errors go to the terminal. */
const tryBw = (args, input) => {
  const r = spawnSync("bw", args, { input, stdio: [input === undefined ? "inherit" : "pipe", "pipe", "inherit"], encoding: "utf8", env: bwEnv() });
  if (r.error) throw new Error(`Bitwarden's CLI doesn't start (${r.error.code}).`);
  if (r.signal || r.status === 130) throw new Stopped("Stopped.");
  return r.status === 0 ? r.stdout.trim() : undefined;
};
const bw = (args, input) => {
  const out = tryBw(args, input);
  if (out === undefined) throw new Error(`Bitwarden's "${args[0]}" failed.`);
  return out;
};
const ask = async (question) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const stop = new AbortController();
  rl.on("SIGINT", () => stop.abort());
  rl.on("close", () => stop.abort());
  try {
    return (await rl.question(question, { signal: stop.signal })).trim().toLowerCase();
  } catch {
    throw new Stopped("Stopped.");
  } finally {
    rl.close();
  }
};

/** Until a sign-in worked: a wrong password or code, or the wrong region, only asks again. */
async function signIn() {
  for (;;) {
    let region;
    while (!["com", "eu"].includes(region)) region = (await ask("Is your Bitwarden account on bitwarden.com or bitwarden.eu? Type com or eu: ")).replace(/^.*\./, "");
    bw(["config", "server", `https://vault.bitwarden.${region}`]);
    console.log(`
Sign in with your Bitwarden email and master password. Nothing you type is kept.
Bitwarden may email you a code, because this is a new device for it.
`);
    let key = false;
    for (;;) {
      if (!key) session = tryBw(["login", "--raw"]) ?? "";
      else if (signedIn || tryBw(["login", "--apikey"]) !== undefined) {
        signedIn = true;
        session = tryBw(["unlock", "--raw"]) ?? "";
      }
      if (session) return void (signedIn = true);
      console.log(`
That didn't work. Nothing is lost: try as often as you like.
  Enter   try again
  region  pick bitwarden.com or bitwarden.eu again
  key     you sign in with a passkey, a security key or SSO, which can't work here: use Bitwarden's API key instead.
          In its web vault: Settings, Security, Keys, View API key. This then asks for its client_id and
          client_secret, and for your master password. No master password at all: type stop and tell nom.
  stop    end here; nothing was copied`);
      const next = await ask("> ");
      if (next === "stop") throw new Stopped("Stopped. Nothing was copied.");
      if (next === "key") key = true;
      if (next === "region") {
        if (signedIn) bw(["logout"]);
        signedIn = false;
        break;
      }
    }
  }
}

let proxy;
try {
  await signIn();
  console.log("\nSigned in. Fetching the secret, encrypted, from Alto's cloud…");
  const pair = generateKeyPairSync("rsa", { modulusLength: 4096 });
  const spki = pair.publicKey.export({ type: "spki", format: "der" });
  const configPath = join(dir, "wrangler.json");
  const service = { binding: "BACKUP", service: "appos-cloud", entrypoint: "SecretBackup", ...(local ? {} : { remote: true }) };
  writeFileSync(configPath, JSON.stringify({ name: "alto-backup", compatibility_date: "2026-12-01", account_id: "5c52327048f352f85fb041947c406ab4", services: [service] }));
  proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: !local });
  console.log(`  this run:    ${sha256(spki).slice(0, 16)}`);
  const { box, hash } = await proxy.env.BACKUP.take(spki.toString("base64"));
  const secret = privateDecrypt({ key: pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(box, "base64")).toString();
  if (sha256(secret) !== hash) throw new Error("What arrived isn't what the cloud has. Nothing was saved.");

  console.log("Saving it in Bitwarden, and reading it back…");
  const notes = `The Worker secret APPOS_AI_KEYS_SECRET of appos-cloud, copied ${new Date().toISOString()}. Everything Alto Cloud keeps sealed needs it: never delete this. SHA-256 of the password field: ${hash}. What it seals: workers/cloud/ai-keys.ts in assistant-ui/alto.`;
  const item = { type: 1, name: NAME, notes, favorite: false, fields: [], reprompt: 0, login: { username: "APPOS_AI_KEYS_SECRET", password: secret, uris: [] } };
  const { id } = JSON.parse(bw(["create", "item"], Buffer.from(JSON.stringify(item)).toString("base64")));
  // Read back from Bitwarden's server, not from what this CLI still holds.
  bw(["sync", "--force"]);
  const kept = JSON.parse(bw(["get", "item", id])).login.password;
  if (sha256(kept) !== hash) throw new Error(`"${NAME}" in Bitwarden isn't what the cloud has. Delete it there and run this again.`);
  console.log(`\nDone. Saved as "${NAME}", read back, and the same as the cloud's. Send nom these two lines (neither is a secret):\n  its SHA-256: ${hash}\n  this run:    ${sha256(spki).slice(0, 16)}`);
} catch (e) {
  console.error(`\n${e instanceof Error ? e.message : String(e)}${e instanceof Stopped ? "" : "\nTell nom what it says above, and the \"this run\" line if there is one."}`);
  process.exitCode = 1;
} finally {
  await proxy?.dispose();
  cleanUp();
}
