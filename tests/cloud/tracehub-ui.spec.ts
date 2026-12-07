// The TraceHub app (apps/tracehub) against the local cloud, built as its publish builds it: a person's TraceHub file is
// a TraceHub host. The tracehub CLI, signed in to that file through appOS's OAuth, uploads a session there the way it
// uploads to an app host (gzipped, then the commit it is of), reads the .json pages back, and the page lists the
// repository and shows the trace in TraceHub's own page. A repository's traces are for people with write access to it on
// GitHub (the mock, tests/cloud/mock-github.ts): the page has appOS ask the person to let TraceHub use their GitHub, and
// the host follows that answer for the CLI too. Someone the file isn't shared with gets nothing.
// APPOS_SHOTS=<dir> saves a screenshot; TRACEHUB_SHOT_DOC=<a TraceDocument .json> uploads that trace's sessions in
// place of the made-up one, for a screenshot of a real trace (never committed).
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { appFrame, clickApp, dropFile, newFromStart, signInToCloud } from "../e2e/helpers";
import { clientDoc, connect, uniq } from "./agent";
import { Shell } from "./client";
import { connect as connectGithub, setRepos } from "./github";
import { DASHBOARD } from "./ports";

const repoRoot = resolve(import.meta.dirname, "../..");
let dir: string;
let bundle: Buffer;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "tracehub-ui-"));
  const key = join(dir, "key.pem");
  const keygen = execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "keygen", key], { encoding: "utf8" });
  const did = /did:key:\S+/.exec(keygen)![0];
  const built = join(dir, "dist");
  const env = { ...process.env, INIT_CWD: repoRoot, APPOS_TRACEHUB_DID: did, APPOS_TRACEHUB_VERSION: "0.0.1", APPOS_TRACEHUB_BUILD: "1", APPOS_TRACEHUB_OUT: built };
  execFileSync(process.execPath, [join(repoRoot, "node_modules/vite/bin/vite.js"), "build", "--bypass-lock", "-c", "apps/tracehub/vite.config.ts", "--logLevel", "warn"], { cwd: repoRoot, env });
  const out = join(dir, "tracehub.swbn");
  execFileSync(process.execPath, [join(repoRoot, "scripts/appos.mjs"), "sign", built, "--key", key, "--out", out, "--no-build"], { cwd: repoRoot, env });
  bundle = readFileSync(out);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

const TRACE = "0123456789abcdef";
const SHA = "a".repeat(40);
const made = {
  version: 1,
  owner: "assistant-ui",
  repo: "tracehub",
  traceId: TRACE,
  sessions: [
    {
      name: "claude-s1.jsonl",
      agent: "claude",
      id: "s1",
      title: "Add a host setting",
      committedAt: "2026-12-05T20:00:00.000Z",
      turns: [
        {
          at: "2026-12-05T19:50:00.000Z",
          messages: [
            { role: "user", at: "2026-12-05T19:50:00.000Z", text: "Let setup ask for the TraceHub host." },
            { role: "agent", at: "2026-12-05T19:58:00.000Z", text: "Setup now asks for the host and saves it; Enter keeps the hosted one." },
          ],
          changes: [{ path: "src/cli/commands/setup.ts", added: 12, removed: 1 }],
          runs: [],
        },
      ],
      sourcemap: {},
    },
  ],
};

test("the CLI's uploads to a TraceHub file show as on tracehub.aui.dev, for people with write access on GitHub", { tag: "@e2e" }, async ({ page }) => {
  test.setTimeout(180_000);
  const doc = process.env.TRACEHUB_SHOT_DOC ? JSON.parse(readFileSync(process.env.TRACEHUB_SHOT_DOC, "utf8")) : made;
  const sub = `member-${uniq()}`;
  const login = `gh-${uniq()}`;
  await setRepos({ [`${doc.owner}/${doc.repo}`]: { [login]: "write" }, "acme/other": { [login]: "read" } });
  await signInToCloud(page, sub);
  const shell = await Shell.as(sub);
  expect((await connectGithub(shell, login)).status).toBe(200);
  await dropFile(page, "tracehub.swbn", bundle);
  await expect(page.getByText("Added TraceHub")).toBeVisible();
  await clickApp(page, "TraceHub");
  await newFromStart(page, "TraceHub");
  // The host asks GitHub as this person once they let TraceHub use it: the page has appOS ask.
  const prompt = page.getByTestId("permission-prompt");
  await expect(prompt).toContainText("TraceHub wants to use your GitHub");
  await prompt.getByRole("button", { name: "Allow", exact: true }).click();
  const app = appFrame(page);
  await expect(app.getByText("No traces here yet.")).toBeVisible();
  // The line that sets the CLI up with this file as its host, by its address (a self-signed build publishes no CLI,
  // so the line is the command alone).
  const shown = app.locator("[data-slot=command-line] code");
  await expect(shown).toHaveText(new RegExp(`^tracehub setup --host ${DASHBOARD}/${sub}/TraceHub`));
  const address = (await shown.textContent())!.slice("tracehub setup --host ".length);
  if (process.env.APPOS_SHOTS) await page.screenshot({ path: `${process.env.APPOS_SHOTS}/tracehub-empty.png` });

  // The CLI: appOS's sign-in for this file, then the hosted API's routes at its address.
  const { access } = await connect(shell, address, await clientDoc({ application_type: "native", appos_via: "cli" }, "tracehub CLI"));
  const call = (method: string, path: string, body?: unknown, token = access) =>
    fetch(`${address}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/gzip" } : {}) },
      ...(body ? { body: gzipSync(JSON.stringify(body)) } : {}),
    });
  const repo = `/repos/${doc.owner}/${doc.repo}`;
  for (const s of doc.sessions) {
    const { agent, title, model, committedAt, turns, sourcemap } = s;
    const put = await call("PUT", `${repo}/traces/${doc.traceId}/sessions/${s.name}`, { agent, ...(title ? { title } : {}), ...(model ? { model } : {}), committedAt, turns, sourcemap });
    expect(put.status, await put.clone().text()).toBe(200);
    expect(await put.json()).toMatchObject({ name: s.name, traceId: doc.traceId, withheld: 0 });
  }
  const sha = doc === made ? SHA : (process.env.TRACEHUB_SHOT_SHA ?? SHA);
  expect((await call("PUT", `${repo}/commits/${sha}/traces/${doc.traceId}`)).status).toBe(200);
  const read = await (await call("GET", `/t/${doc.owner}/${doc.repo}/${doc.traceId}.json`)).json();
  expect(read.sessions.map((s: { name: string }) => s.name)).toEqual(doc.sessions.map((s: { name: string }) => s.name));
  expect(read.sessions[0].uploader.id).toBe(sub);
  const commit = await (await call("GET", `/c/${doc.owner}/${doc.repo}/${sha}.json`)).json();
  expect(commit.traces.map((t: { traceId: string }) => t.traceId)).toEqual([doc.traceId]);
  expect((await call("GET", `/pr/${doc.owner}/${doc.repo}/1.json`)).status).toBe(404);
  // Read access on GitHub isn't enough, as on tracehub.aui.dev.
  const other = await call("GET", `/t/acme/other/${doc.traceId}.json`);
  expect(other.status).toBe(403);
  expect((await other.json()).error).toBe("Only people with write access to acme/other on GitHub read and upload its traces.");
  // A token is for its file only, and nobody else's upload replaces a session.
  expect((await fetch(`${DASHBOARD}/${sub}/Other${repo}/traces/${doc.traceId}`, { headers: { authorization: `Bearer ${access}` } })).status).toBe(401);
  expect((await fetch(`${address}/t/${doc.owner}/${doc.repo}/${doc.traceId}.json`)).status).toBe(401);

  // The page: the repository, its trace, and the trace as TraceHub's own page shows it.
  await page.reload();
  await clickApp(page, "TraceHub");
  await app.getByRole("button", { name: new RegExp(`${doc.owner}/${doc.repo}`) }).click();
  await app.getByRole("button", { name: doc.sessions[0].title ?? `Trace ${doc.traceId}` }).click();
  const trace = app.frameLocator(`iframe[title="Trace ${doc.traceId}"]`);
  if (doc === made) {
    await expect(trace.getByText("Let setup ask for the TraceHub host.").filter({ visible: true }).first()).toBeVisible();
    await expect(trace.locator(".user").first()).not.toHaveAttribute("href", /github\.com/);
  } else await expect(trace.locator("body")).toContainText(doc.traceId);
  if (process.env.APPOS_SHOTS) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: `${process.env.APPOS_SHOTS}/tracehub-trace.png` });
    await app.getByRole("button", { name: `${doc.owner}/${doc.repo}` }).click();
    await page.screenshot({ path: `${process.env.APPOS_SHOTS}/tracehub-traces.png` });
  }
});
