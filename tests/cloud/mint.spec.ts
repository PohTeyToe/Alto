// Mint (cloud/mint.ts) end to end on the local cloud, as its CLI calls it: a deploy is restamped, signed with the
// app's key Mint holds, kept by the cloud and public by hash, and verifies against the DID document Mint serves;
// promote puts it in the app's production feed; rollback restamps an older build as a new, higher one. A store is its
// owner's alone.
import { expect, test } from "@playwright/test";
import { DASHBOARD } from "./apps";
import { auiToken } from "./client";
import { packFiles } from "../../src/lib/pack";
import { labelForId } from "../../src/lib/swbn/identity";
import { innerBundle, parseSignedBundle } from "../../src/lib/swbn/integrity";
import { readBundleFile, readManifest } from "../../src/lib/swbn/manifest";
import { verifyBundle } from "../../src/lib/swbn/verify";

const uniq = () => Math.random().toString(36).slice(2, 8);

function bundle(name: string, text: string, version?: string) {
  return packFiles([
    { path: "/index.html", body: `<!doctype html><link rel="manifest" href="/manifest.json"><p>${text}</p>` },
    { path: "/manifest.json", body: JSON.stringify({ name, ...(version ? { version } : {}), appos: { did: "did:key:z6MkLocalDevKey" } }) },
  ]);
}

async function as(sub: string) {
  const token = await auiToken(sub);
  const call = async (op: string, input: Record<string, unknown> = {}) => {
    const res = await fetch(`${DASHBOARD}/api/cloud/cli/mint/call`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ op, input }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const deploy = async (q: Record<string, string>, bytes: Uint8Array) => {
    const res = await fetch(`${DASHBOARD}/api/cloud/cli/mint/deploy?${new URLSearchParams(q)}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: bytes as BodyInit,
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  return { token, call, deploy };
}

/** A public file, from the dashboard (Mint's links name production's host; the path is the same). */
async function pub(url: string) {
  const u = new URL(url);
  const res = await fetch(`${DASHBOARD}${u.pathname}`);
  return { status: res.status, type: res.headers.get("content-type"), body: res.ok ? ((await res.json()) as any) : null };
}

async function build(url: string): Promise<Uint8Array> {
  const res = await fetch(`${DASHBOARD}${new URL(url).pathname}`);
  expect(res.status).toBe(200);
  return new Uint8Array(await res.arrayBuffer());
}

test("deploy, promote, rollback: one identity, signed by Mint, verified like any app", async () => {
  test.setTimeout(60_000);
  const store = `s-${uniq()}`;
  const alice = await as(`mint-${uniq()}`);

  expect((await alice.call("store")).body).toEqual({ store: null });
  // No store yet, and none named: the deploy says how.
  expect((await alice.deploy({ app: "todo" }, bundle("Todo", "one"))).body.error).toBe("no-store");

  const first = await alice.deploy({ app: "todo", store, note: "first try" }, bundle("Todo", "one", "1.0.0"));
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  const did = `did:web:appos.assistant-ui.workers.dev:mint:${store}:todo`;
  expect(first.body).toMatchObject({ did, replacedDid: "did:key:z6MkLocalDevKey", deployment: { app: "todo", build: 1, version: "1.0.0", note: "first try" } });
  const d1 = first.body.deployment;
  expect(d1.id).toMatch(/^d_[a-z2-7]{20}$/);
  expect(d1.links.bundle).toBe(`https://appos.assistant-ui.workers.dev/api/cloud/bundles/${encodeURIComponent(did)}/${d1.hash}`);
  expect(d1.links.open).toBe(`${DASHBOARD}/?install=${encodeURIComponent(d1.links.bundle)}`);

  // The build: signed as the app's DID, its manifest restamped, and it verifies against Mint's DID document.
  const swbn = await build(d1.links.bundle);
  expect(parseSignedBundle(swbn).webBundleId).toBe(did);
  expect(readManifest(innerBundle(swbn))).toMatchObject({ did, build: 1, update: `https://appos.assistant-ui.workers.dev/mint/${store}/todo/updates.json` });
  const doc = await pub(`https://x/mint/${store}/todo/did.json`);
  expect(doc).toMatchObject({ status: 200, type: "application/did+json", body: { id: did } });
  const fetcher = async () => new Response(JSON.stringify(doc.body), { headers: { "content-type": "application/json" } });
  expect((await verifyBundle(swbn, await labelForId(did), { fetcher })).manifest.build).toBe(1);

  // Not in production until promoted.
  expect((await pub(`https://x/mint/${store}/todo/updates.json`)).body).toEqual({ versions: [] });
  expect((await pub(`https://x/mint/${store}/catalog.json`)).body.apps).toEqual([]);
  const p1 = await alice.call("promote", { app: "todo", deployment: d1.id });
  expect(p1.body.production).toMatchObject({ id: d1.id, build: 1 });
  expect((await pub(`https://x/mint/${store}/todo/updates.json`)).body).toEqual({ versions: [{ version: "1.0.0", build: 1, src: d1.links.bundle }] });
  expect((await pub(`https://x/mint/${store}/catalog.json`)).body.apps).toEqual([
    { id: did, name: "Todo", description: "", publisher: store, feed: `https://appos.assistant-ui.workers.dev/mint/${store}/todo/updates.json`, bundle: d1.links.bundle },
  ]);
  // Promoting it again changes nothing.
  expect((await alice.call("promote", { app: "todo", deployment: d1.id })).body).toMatchObject({ unchanged: true });

  // A second deploy is the same app at the next build; promoted, the feed lists it.
  const d2 = (await alice.deploy({ app: "todo" }, bundle("Todo", "two", "1.1.0"))).body.deployment;
  expect(d2).toMatchObject({ build: 2, version: "1.1.0" });
  await alice.call("promote", { app: "todo", deployment: d2.id });
  expect((await pub(`https://x/mint/${store}/todo/updates.json`)).body.versions).toEqual([{ version: "1.1.0", build: 2, src: d2.links.bundle }]);

  // Rollback: build 1's contents as build 3, so installed copies (which ran build 2) take it.
  const back = await alice.call("rollback", { app: "todo" });
  expect(back.status, JSON.stringify(back.body)).toBe(200);
  expect(back.body).toMatchObject({ rollbackOf: d1.id, production: { build: 3, version: "1.0.0", rollbackOf: d1.id, note: "first try" } });
  const d3 = back.body.production;
  const feed = (await pub(`https://x/mint/${store}/todo/updates.json`)).body.versions;
  expect(feed).toEqual([{ version: "1.0.0", build: 3, src: d3.links.bundle }]);
  const rolled = innerBundle(await build(d3.links.bundle));
  expect(readManifest(rolled)).toMatchObject({ did, build: 3 });
  expect(new TextDecoder().decode(readBundleFile(rolled, "/index.html"))).toContain("<p>one</p>");

  // Promoting an older deployment by id is a rollback too.
  const again = await alice.call("promote", { app: "todo", deployment: d2.id });
  expect(again.body).toMatchObject({ rollbackOf: d2.id, production: { build: 4, version: "1.1.0" } });

  const listed = await alice.call("app", { app: "todo" });
  expect(listed.body.app).toMatchObject({ slug: "todo", name: "Todo", did, deployments: 4, production: { build: 4 } });
  expect(listed.body.deployments.map((d: { build: number }) => d.build)).toEqual([4, 3, 2, 1]);
  expect(listed.body.promotions.map((p: { build: number }) => p.build)).toEqual([4, 3, 2, 1]);
  expect((await alice.call("apps")).body.apps).toHaveLength(1);
});

test("a store is its owner's: one each, names unique, nobody else's calls reach it", async () => {
  const store = `s-${uniq()}`;
  const alice = await as(`mint-${uniq()}`);
  const bob = await as(`mint-${uniq()}`);
  expect((await alice.call("create-store", { store })).body.store).toMatchObject({ slug: store });
  expect((await alice.call("create-store", { store: `${store}-2` })).body.error).toBe("has-store");
  expect((await bob.call("create-store", { store })).status).toBe(409);
  expect((await bob.call("create-store", { store: "Bad Name" })).body.error).toBe("bad-name");
  const d = (await alice.deploy({ app: "notes" }, bundle("Notes", "n"))).body.deployment;
  // Bob has no store: nothing of Alice's is his to promote, and naming her store on a deploy doesn't make it his.
  expect((await bob.call("promote", { app: "notes", deployment: d.id })).body.error).toBe("no-store");
  expect((await bob.deploy({ app: "notes", store }, bundle("Notes", "evil"))).status).toBe(409);
  // A wrong id, an unknown app.
  expect((await alice.call("promote", { app: "notes", deployment: "d_aaaaaaaaaaaaaaaaaaaa" })).status).toBe(404);
  expect((await alice.call("app", { app: "nope" })).status).toBe(404);
  // Not a bundle.
  expect((await alice.deploy({ app: "notes" }, new TextEncoder().encode("hello"))).body.error).toBe("not-a-bundle");
  // Unknown public files are 404; a store's catalog is there before it has an app in production.
  expect((await pub(`https://x/mint/${store}/nope/did.json`)).status).toBe(404);
  expect((await pub(`https://x/mint/${store}/catalog.json`)).body).toEqual({ name: store, apps: [] });
});

test("the CLI route takes only a device login's token, never a browser", async () => {
  const token = await auiToken(`mint-${uniq()}`);
  const body = JSON.stringify({ op: "store" });
  expect((await fetch(`${DASHBOARD}/api/cloud/cli/mint/call`, { method: "POST", body })).status).toBe(401);
  const fromPage = await fetch(`${DASHBOARD}/api/cloud/cli/mint/call`, { method: "POST", body, headers: { authorization: `Bearer ${token}`, origin: DASHBOARD } });
  expect(fromPage.status).toBe(403);
});

test("the mint CLI deploys a built folder (packed on the machine), promotes it and rolls back", async () => {
  test.setTimeout(90_000);
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join, resolve } = await import("node:path");
  const repo = resolve(import.meta.dirname, "../..");
  const dir = mkdtempSync(join(tmpdir(), "mint-cli-"));
  try {
    execFileSync(process.execPath, [join(repo, "node_modules/vite/bin/vite.js"), "build", "--bypass-lock", "-c", "apps/mint/cli/vite.config.ts", "--outDir", join(dir, "cli")], { cwd: repo });
    const token = await auiToken(`mint-${uniq()}`);
    const mint = (args: string[], cwd = dir) =>
      execFileSync(process.execPath, [join(dir, "cli", "mint.mjs"), ...args], { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: dir, MINT_HOST: DASHBOARD, MINT_TOKEN: token } });
    const project = join(dir, "hello");
    mkdirSync(join(project, "dist"), { recursive: true });
    writeFileSync(join(project, "package.json"), JSON.stringify({ name: "@me/hello" }));
    const write = (text: string) => {
      writeFileSync(join(project, "dist", "index.html"), `<!doctype html><link rel="manifest" href="/manifest.json"><p>${text}</p>`);
      writeFileSync(join(project, "dist", "manifest.json"), JSON.stringify({ name: "Hello", version: text }));
    };
    const store = `s-${uniq()}`;
    write("1.0.0");
    const first = mint(["deploy", "--store", store, "--note", "first"], project);
    expect(first).toMatch(/^Deployed hello 1\.0\.0 \(1\) from .*dist \(packed here\): d_[a-z2-7]{20}$/m);
    const d1 = /: (d_[a-z2-7]{20})$/m.exec(first)![1]!;
    expect(first).toContain(`Open it in appOS: ${DASHBOARD}/?install=`);
    expect(mint(["promote", "hello", d1])).toContain("hello production: 1.0.0 (1).");
    write("2.0.0");
    const d2 = JSON.parse(mint(["deploy", "--json"], project)).deployment.id;
    mint(["promote", "hello", d2]);
    expect(mint(["rollback", "hello"])).toMatch(/hello production: 1\.0\.0 \(3\) \(a rollback: the contents of d_\w+, signed again as build 3\)/);
    expect(mint(["apps"])).toMatch(/^hello {2}Hello {2}production 1\.0\.0 \(3\) {2}3 deploys$/m);
    expect(mint(["store"])).toContain(`Your store: ${store}.`);
    const feed = (await pub(`https://x/mint/${store}/hello/updates.json`)).body.versions;
    expect(feed).toMatchObject([{ version: "1.0.0", build: 3 }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
