// The Tracelake app (apps/tracelake) and its CLI against the local cloud, both built as its publish builds them: the
// page's Import line names the file by its address, and the CLI, run with no terminal (as an agent runs it), prints
// appOS's device link and code and waits. The file's owner allows it (the device page's API here), the CLI is then
// signed in to that file alone (docs/oauth.md "Device sign-in"), and `tracelake import` sends a Claude Code session
// the page then lists, with nobody at the terminal.
import { expect, test } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appFrame, clickApp, dropFile, newFromStart, signInToCloud } from "../e2e/helpers";
import { post, uniq } from "./agent";
import { Shell } from "./client";

const repoRoot = resolve(import.meta.dirname, "../..");
let dir: string;
let bundle: Buffer;
let cli: string;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "tracelake-cli-"));
  const key = join(dir, "key.pem");
  const keygen = execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "keygen", key], { encoding: "utf8" });
  const did = /did:key:\S+/.exec(keygen)![0];
  const built = join(dir, "dist");
  const env = { ...process.env, INIT_CWD: repoRoot, APPOS_TRACELAKE_DID: did, APPOS_TRACELAKE_VERSION: "0.0.1", APPOS_TRACELAKE_BUILD: "1", APPOS_TRACELAKE_OUT: built };
  const vite = join(repoRoot, "node_modules/vite/bin/vite.js");
  execFileSync(process.execPath, [vite, "build", "--bypass-lock", "-c", "apps/tracelake/vite.config.ts", "--logLevel", "warn"], { cwd: repoRoot, env });
  const out = join(dir, "tracelake.swbn");
  execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "sign", built, "--key", key, "--out", out, "--no-build"], { cwd: repoRoot, env });
  bundle = readFileSync(out);
  execFileSync(process.execPath, [vite, "build", "-c", "apps/tracelake/cli/vite.config.ts", "--outDir", join(dir, "cli")], { cwd: repoRoot });
  cli = join(dir, "cli", "tracelake.mjs");
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

const S = "99999999-8888-7777-6666-555555555555";
const T = (s: number) => new Date(Date.UTC(2026, 11, 6, 9, 0, s)).toISOString();
const at = (uuid: string, parentUuid: string | null, s: number) => ({ uuid, parentUuid, timestamp: T(s), sessionId: S, cwd: "/Users/test/lake", version: "2.0.0", gitBranch: "main" });
const session = [
  { type: "user", ...at("u1", null, 0), message: { role: "user", content: "Sort the imports" } },
  { type: "assistant", ...at("a1", "u1", 2), message: { id: "m1", role: "assistant", model: "claude-test-1", content: [{ type: "text", text: "Sorted." }], usage: { input_tokens: 10, output_tokens: 5 }, stop_reason: "end_turn" } },
  { type: "custom-title", customTitle: "Imported by an agent", sessionId: S },
];

/** The CLI with no terminal: its own config and Claude Code store, its output as it comes. */
function tracelake(args: string[], home: string) {
  const env: Record<string, string | undefined> = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), CLAUDE_CONFIG_DIR: join(home, ".claude") };
  for (const k of ["APPOS_CONFIG_DIR", "BOARD_CONFIG_DIR", "GEMINI_CLI_HOME"]) delete env[k];
  const child = spawn(process.execPath, [cli, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (b) => (out += b));
  child.stderr.on("data", (b) => (out += b));
  const done = new Promise<number>((ok) => child.on("close", (code) => ok(code ?? -1)));
  return { output: () => out, done, child };
}

test("the page's Import line signs the CLI in to that file alone after the owner allows it, and import runs unattended", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(180_000);
  const sub = `lake-${uniq()}`;
  await signInToCloud(page, sub);
  const shell = await Shell.as(sub);
  await dropFile(page, "tracelake.swbn", bundle);
  await expect(page.getByText("Added Tracelake")).toBeVisible();
  await clickApp(page, "Tracelake");
  await newFromStart(page, "Tracelake");
  const app = appFrame(page);
  // The empty file says how sessions get here: the line names the file by its address (a self-signed build has no
  // published CLI, so the line is the command alone).
  const importing = app.getByRole("region", { name: "Import from your machine" });
  const line = (await importing.locator("code").first().textContent())!;
  expect(line).toMatch(/^tracelake login http:\/\/\S+$/);
  const address = line.slice("tracelake login ".length);

  const home = join(dir, `home-${uniq()}`);
  mkdirSync(join(home, ".claude", "projects", "-Users-test-lake"), { recursive: true });
  writeFileSync(join(home, ".claude", "projects", "-Users-test-lake", `${S}.jsonl`), `${session.map((l) => JSON.stringify(l)).join("\n")}\n`);

  // Not at a terminal: it prints the link and the code, and waits.
  const login = tracelake(["login", address], home);
  await expect.poll(login.output, { timeout: 30_000 }).toMatch(/confirm the code [A-Z]{4}-[A-Z]{4}\. Waiting/);
  const said = /Open (\S+) and confirm the code ([A-Z]{4}-[A-Z]{4})/.exec(login.output())!;
  expect(new URL(said[1]!).pathname).toBe("/oauth/device");
  // The owner's Allow on the device page: it asks for the file's /api only, as the tracelake CLI on this machine.
  const asked = (await (await shell.fetch("/api/cloud/oauth/device", post({ user_code: said[2] }))).json()) as any;
  expect(asked).toMatchObject({ client: { id: "appos-cli" }, via: "cli", file: { path: `${address}/api`, under: "api" } });
  expect(asked.device).toMatch(/^tracelake on /);
  expect((await (await shell.fetch("/api/cloud/oauth/decide", post({ request: asked.request, allow: true }))).json()) as unknown).toEqual({ allowed: true });
  expect(await login.done, login.output()).toBe(0);
  expect(login.output()).toContain(`Signed in to this file only: tracelake imports into ${address}.`);
  // What it keeps is for this user's eyes only.
  const kept = join(home, ".config", "appos", "files");
  const [grant] = readdirSync(kept);
  expect(statSync(join(kept, grant!)).mode & 0o777).toBe(0o600);
  expect(JSON.parse(readFileSync(join(home, ".config", "tracelake", "config.json"), "utf8"))).toEqual({ file: `${address}/api`, grant: "file" });

  // Then import, with nobody there.
  const imported = tracelake(["import"], home);
  expect(await imported.done, imported.output()).toBe(0);
  await page.reload();
  await clickApp(page, "Tracelake");
  await expect(app.getByRole("link", { name: /Imported by an agent/ })).toBeVisible();

  // Settings, Accounts lists it; ending it there signs the CLI out of the file.
  const agents = ((await (await shell.fetch("/api/cloud/oauth/agents")).json()) as { agents: { app: string; lw: string; id: string; resource: string }[] }).agents;
  const one = agents.find((a) => a.resource === `${address}/api`)!;
  const ended = await shell.fetch("/api/cloud/oauth/agents", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: one.app, lw: one.lw, id: one.id }) });
  expect(ended.status).toBe(200);
  const after = tracelake(["import"], home);
  expect(await after.done).not.toBe(0);
  expect(after.output()).toContain(`Not signed in to this Tracelake file. Sign in again: tracelake login ${address}`);
});
