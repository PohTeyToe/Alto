// The cloud through its real entry points (dashboard worker, sandbox worker,
// service bindings, the cloud worker with Worker Loader and facets) under
// wrangler dev, with the mock accounts issuer. No browser.
import { expect, test } from "@playwright/test";
import { didDocument, makeApp, newSigner, PROBE_BACKEND, appOrigin } from "./apps";
import { Frame, Shell, mockHits, mockRoute } from "./client";

const uniq = () => Math.random().toString(36).slice(2, 10);

test.describe("sign-in and tokens", () => {
  test("the cloud needs an assistant-ui sign-in", async () => {
    const res = await Shell.anonymous().fetch("/api/cloud/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ app: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK" }),
    });
    expect(res.status).toBe(401);
  });

  test("a forged or garbage app token is refused", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const frame = await Frame.open(await Shell.as("alice"), app, "1.0.0");
    const [h, p] = frame.token.split(".");
    for (const token of ["garbage", `${h}.${p}.AAAA`, `${h}.${p.slice(0, -2)}xx.${frame.token.split(".")[2]}`]) {
      const res = await frame.fetch("/instance/Probe/", { token });
      expect(res.status).toBe(401);
    }
  });
});

test.describe("per-user instances", () => {
  test("each user gets their own instance with its own storage", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const alice = await Frame.open(await Shell.as("alice"), app, "1.0.0");
    const bob = await Frame.open(await Shell.as("bob"), app, "1.0.0");
    expect((await alice.fetch("/instance/Probe/", { method: "POST", body: "alice's note" })).status).toBe(200);
    expect((await alice.json("/instance/Probe/x")).body).toEqual({ path: "/x", note: "alice's note", user: "alice" });
    expect((await bob.json("/instance/Probe/")).body).toEqual({ path: "/", note: null, user: "bob" });
    const id = await alice.rpc("/instance/Probe", "identity");
    expect(id.result).toEqual({ app: app.did, user: "alice", roles: ["owner"] });
    expect((await alice.json("/whoami")).body).toEqual({ user: "alice", app: app.did });
  });

  test("a class the manifest does not declare does not exist", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const alice = await Frame.open(await Shell.as("alice"), app, "1.0.0");
    const res = await alice.rpc("/instance/Other", "version");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  test("schedule() runs onSchedule through the supervisor's alarm; notify() reaches the dashboard", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const shell = await Shell.as(`n-${uniq()}`);
    const alice = await Frame.open(shell, app, "1.0.0");
    expect((await alice.rpc("/instance/Probe", "later", 300)).status).toBe(200);
    await expect.poll(async () => (await alice.rpc("/instance/Probe", "scheduled")).result, { timeout: 15_000 }).toEqual({
      hello: "world",
    });
    expect((await alice.rpc("/instance/Probe", "notifyMe", "Board updated")).result).toBe(true);
    const notes = (await (await shell.fetch("/api/cloud/notifications")).json()) as { notifications: { title: string }[] };
    expect(notes.notifications[0].title).toBe("Board updated");
  });
});

test.describe("security", () => {
  test("no URL on an app's origin reaches its backend, even with a valid token", async () => {
    const a = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const frameA = await Frame.open(await Shell.as("alice"), a, "1.0.0");
    expect((await frameA.fetch("/instance/Probe/")).status).toBe(200);
    for (const path of ["/__appos/cloud/v1/instance/Probe/", "/__appos/cloud/v1/whoami", "/__appos/cloud/v1/health"]) {
      const res = await fetch(`${frameA.origin}${path}`, {
        headers: { authorization: `Bearer ${frameA.token}`, origin: frameA.origin },
      });
      expect(res.status, path).toBe(404);
      expect(((await res.json()) as { error: string }).error).toBe("no-fetch-path");
    }
  });

  test("only the shell's own page sends handle requests", async () => {
    const a = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const b = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const shell = await Shell.as("alice");
    const frameA = await Frame.open(shell, a, "1.0.0");
    // From an app frame (its own origin or another app's), or another site.
    for (const from of [frameA.origin, await appOrigin(b.did), "https://evil.example"]) {
      const res = await frameA.fetch("/instance/Probe/", { from });
      expect(res.status, from).toBe(403);
      expect(((await res.json()) as { error: string }).error).toBe("wrong-origin");
    }
    const cross = await frameA.fetch("/instance/Probe/", { headers: { "sec-fetch-site": "cross-site" } });
    expect(cross.status).toBe(403);
    // The person's cookies are not a credential here: no app token, no backend.
    const cookiesOnly = await shell.fetch("/api/cloud/app/v1/instance/Probe/");
    expect(cookiesOnly.status).toBe(401);
  });

  test("an unsigned or tampered backend is refused", async () => {
    const shell = await Shell.as("alice");
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    // Unsigned: the inner .wbn alone.
    const { innerBundle } = await import("../../src/lib/swbn/integrity");
    const unsigned = await shell.upload(app.did, innerBundle(app.swbn));
    expect(unsigned.status).toBe(400);
    expect(((await unsigned.json()) as { error: string }).error).toBe("unsigned");
    // Tampered: one byte of the backend source changed after signing.
    const tampered = app.swbn.slice();
    const at = Buffer.from(tampered).indexOf("this.env.appos.identity");
    expect(at).toBeGreaterThan(0);
    tampered[at] ^= 1;
    const res = await shell.upload(app.did, tampered);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { message: string }).message).toMatch(/signature does not match/);
    // A bundle whose manifest names another DID.
    const other = await makeApp({ signer: await newSigner(), version: "1.0.0", appos: { did: "did:web:evil.example.com" } });
    expect((await shell.upload(other.did, other.swbn)).status).toBe(400);
    // The token endpoint never makes a bundle runnable: an unknown hash is refused.
    const frame = new Frame(await appOrigin(app.did), await shell.appToken(app.did), "1.0.0", "0".repeat(128));
    expect((await frame.json("/instance/Probe/")).body.error).toBe("bundle-unknown");
  });

  test("an instance never runs a lower version than it has run", async () => {
    const signer = await newSigner();
    const v11 = await makeApp({ signer, version: "1.1.0" });
    const v10 = await makeApp({ signer, version: "1.0.0" });
    const shell = await Shell.as(`low-${uniq()}`);
    const new_ = await Frame.open(shell, v11, "1.1.0");
    expect((await new_.rpc("/instance/Probe", "version")).result).toBe("1.1.0");
    const old = await Frame.open(shell, v10, "1.0.0");
    // The older client is served by the newer backend; nothing switches it back.
    expect((await old.rpc("/instance/Probe", "version")).result).toBe("1.1.0");
    expect((await old.json("/instance/Probe/_info")).body.running.version).toBe("1.1.0");
  });

  test("a non-member can't reach a room; a share key makes them a member; rotating it ends old links", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const room = `/room/Probe/r-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), app, "1.0.0");
    const bob = await Frame.open(await Shell.as("bob"), app, "1.0.0");
    const carol = await Frame.open(await Shell.as("carol"), app, "1.0.0");
    expect((await alice.fetch(`${room}/`, { method: "POST", body: "hello room" })).status).toBe(200);
    const denied = await bob.json(`${room}/`);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe("not-member");
    expect((await bob.rpc(room, "version")).status).toBe(403);
    // A wrong key is refused.
    const wrong = await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key: "x".repeat(32) }) });
    expect(wrong.body.error).toBe("bad-key");
    // Only the owner rotates; members read the current key.
    const key = (await alice.json(`${room}/_invite`)).body.key as string;
    expect((await bob.json(`${room}/_invite`)).status).toBe(403);
    expect((await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) })).body).toEqual({ joined: true, role: "editor" });
    expect((await bob.json(`${room}/`)).body.note).toBe("hello room");
    expect((await bob.json(`${room}/_invite`, { method: "POST" })).status).toBe(403);
    const rotated = (await alice.json(`${room}/_invite`, { method: "POST" })).body.key as string;
    expect(rotated).not.toBe(key);
    expect((await carol.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) })).body.error).toBe("bad-key");
    expect((await carol.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key: rotated }) })).body).toEqual({
      joined: true,
      role: "editor",
    });
    // Members by id, owner only.
    const members = (await alice.json(`${room}/_members`)).body;
    expect(members).toEqual({ owner: "alice", members: ["bob", "carol"], roles: { bob: "editor", carol: "editor" } });
  });

  test("a backend with network none can't fetch; an allowlist blocks other hosts", async () => {
    const none = await makeApp({ signer: await newSigner(), version: "1.0.0", network: "none" });
    const frame = await Frame.open(await Shell.as("alice"), none, "1.0.0");
    expect((await frame.rpc("/instance/Probe", "tryFetch", "https://example.com/")).result).toMatch(/^error: .*not permitted/);
    const listed = await makeApp({ signer: await newSigner(), version: "1.0.0", network: ["api.example.com"] });
    const f2 = await Frame.open(await Shell.as("alice"), listed, "1.0.0");
    expect((await f2.rpc("/instance/Probe", "tryFetch", "https://example.org/")).result).toBe("status 403");
    expect((await f2.rpc("/instance/Probe", "tryFetch", "http://api.example.com/")).result).toBe("status 403");
  });

  test("RPC can't call platform or lifecycle methods", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.0.0" });
    const frame = await Frame.open(await Shell.as("alice"), app, "1.0.0");
    for (const m of ["__apposAttach", "fetch", "onUpgrade", "onSchedule", "constructor", "_x"]) {
      const r = await frame.rpc("/instance/Probe", m);
      expect(r.status, m).toBe(400);
    }
  });
});

test.describe("versions and upgrades", () => {
  const WEB = () => `did:web:appos-test.example.com:apps:${uniq()}`;
  const docUrl = (did: string) => `https://appos-test.example.com/apps/${did.split(":").at(-1)}/did.json`;

  test("a member's unlisted newer version can't upgrade a room; the owner approves or denies", async () => {
    const signer = await newSigner();
    const v1 = await makeApp({ signer, version: "1.0.0" });
    const v2 = await makeApp({ signer, version: "1.1.0" });
    const v3 = await makeApp({ signer, version: "1.2.0" });
    const room = `/room/Probe/u-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), v1, "1.0.0");
    await alice.json(`${room}/`); // The owner's 1.0.0 starts the room.
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bobShell = await Shell.as("bob");
    const bob = await Frame.open(bobShell, v2, "1.1.0");
    // Joining is a platform call; it never needs the version gate.
    expect((await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) })).body.joined).toBe(true);
    const pending = await bob.json(`${room}/`);
    expect(pending.status).toBe(409);
    expect(pending.body.error).toBe("upgrade-pending");
    expect(pending.body.message).toMatch(/runs 1\.0\.0; the room owner must approve 1\.1\.0/);
    // Older-or-equal clients keep working.
    expect((await alice.rpc(room, "version")).result).toBe("1.0.0");
    const info = (await alice.json(`${room}/_info`)).body;
    expect(info.pending).toMatchObject({ version: "1.1.0", by: "bob", denied: false });
    // Only the owner decides.
    expect((await bob.json(`${room}/_upgrade`, { method: "POST", body: JSON.stringify({ approve: true }) })).status).toBe(403);
    // Denied: the room keeps 1.0.0.
    expect((await alice.json(`${room}/_upgrade`, { method: "POST", body: JSON.stringify({ approve: false }) })).body).toEqual({
      upgraded: false,
    });
    expect((await bob.json(`${room}/`)).body.error).toBe("upgrade-denied");
    expect((await alice.rpc(room, "version")).result).toBe("1.0.0");
    // A newer request replaces the denied one; the owner approves it.
    const bob3 = await Frame.open(bobShell, v3, "1.2.0");
    expect((await bob3.json(`${room}/`)).body.error).toBe("upgrade-pending");
    expect((await alice.json(`${room}/_upgrade`, { method: "POST", body: JSON.stringify({ approve: true }) })).body).toEqual({
      upgraded: true,
      version: "1.2.0",
    });
    expect((await bob3.rpc(room, "version")).result).toBe("1.2.0");
    expect((await bob3.rpc(room, "upgraded")).result).toBe("1.0.0->1.2.0");
    expect((await alice.rpc(room, "version")).result).toBe("1.2.0");
  });

  test("a version listed in the publisher's feed upgrades a room by itself", async () => {
    const signer = await newSigner();
    const did = WEB();
    const feed = `https://appos-test.example.com/feeds/${uniq()}/updates.json`;
    await mockRoute(docUrl(did), didDocument(did, [signer], feed), "application/did+json");
    const v1 = await makeApp({ signer, did, version: "1.0.0" });
    const v2 = await makeApp({ signer, did, version: "1.1.0" });
    await mockRoute(feed, { versions: [{ version: "1.1.0", src: "draw-1.1.0.swbn", hash: v2.hash }] });
    const room = `/room/Probe/f-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), v1, "1.0.0");
    await alice.json(`${room}/`); // The owner's 1.0.0 starts the room.
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bob = await Frame.open(await Shell.as("bob"), v2, "1.1.0");
    await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) });
    expect((await bob.rpc(room, "version")).result).toBe("1.1.0");
    expect((await alice.rpc(room, "upgraded")).result).toBe("1.0.0->1.1.0");
  });

  test("a listed version the host fetches itself (no hash in the feed) upgrades too", async () => {
    const signer = await newSigner();
    const did = WEB();
    const feed = `https://appos-test.example.com/u/${uniq()}.json`;
    // The running version's own appos.update names the feed.
    const v1 = await makeApp({ signer, did, version: "1.0.0", update: feed });
    await mockRoute(docUrl(did), didDocument(did, [signer]), "application/did+json");
    const v2 = await makeApp({ signer, did, version: "2.0.0" });
    await mockRoute(feed, { versions: [{ version: "2.0.0", src: "https://appos-test.example.com/b/v2.swbn" }] });
    await mockRoute("https://appos-test.example.com/b/v2.swbn", v2.swbn, "application/octet-stream");
    const room = `/room/Probe/g-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), v1, "1.0.0");
    await alice.json(`${room}/`); // The owner's 1.0.0 starts the room.
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bob = await Frame.open(await Shell.as("bob"), v2, "2.0.0");
    await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) });
    expect((await bob.rpc(room, "version")).result).toBe("2.0.0");
  });

  test("a feed the client brings is ignored", async () => {
    const signer = await newSigner();
    const did = WEB();
    await mockRoute(docUrl(did), didDocument(did, [signer]), "application/did+json");
    const v1 = await makeApp({ signer, did, version: "1.0.0" });
    // The newer bundle names its own feed, which lists itself.
    const evilFeed = `https://appos-test.example.com/evil/${uniq()}.json`;
    const v2 = await makeApp({ signer, did, version: "1.1.0", update: evilFeed });
    await mockRoute(evilFeed, { versions: [{ version: "1.1.0", src: "x.swbn", hash: v2.hash }] });
    const room = `/room/Probe/e-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), v1, "1.0.0");
    await alice.json(`${room}/`); // The owner's 1.0.0 starts the room.
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bob = await Frame.open(await Shell.as("bob"), v2, "1.1.0");
    await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) });
    expect((await bob.json(`${room}/`)).body.error).toBe("upgrade-pending");
    expect((await mockHits())[evilFeed]).toBeUndefined();
  });

  test("an upgrade must be signed by a key the instance already trusts", async () => {
    const oldKey = await newSigner();
    const newKey = await newSigner();
    const did = WEB();
    await mockRoute(docUrl(did), didDocument(did, [oldKey]), "application/did+json");
    const v1 = await makeApp({ signer: oldKey, did, version: "1.0.0" });
    const room = `/room/Probe/k-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), v1, "1.0.0");
    await alice.json(`${room}/`);
    // The publisher's document now lists a second key, which signs 1.1.0 alone.
    await mockRoute(docUrl(did), didDocument(did, [oldKey, newKey]), "application/did+json");
    const v2 = await makeApp({ signer: newKey, did, version: "1.1.0" });
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bob = await Frame.open(await Shell.as("bob"), v2, "1.1.0");
    await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) });
    expect((await bob.json(`${room}/`)).body.error).toBe("upgrade-pending");
    const approve = await alice.json(`${room}/_upgrade`, { method: "POST", body: JSON.stringify({ approve: true }) });
    expect(approve.status).toBe(409);
    expect(approve.body.error).toBe("upgrade-refused");
    expect((await alice.rpc(room, "version")).result).toBe("1.0.0");
  });

  test("a user's own instance takes their newer version", async () => {
    const signer = await newSigner();
    const v1 = await makeApp({ signer, version: "1.0.0" });
    const v2 = await makeApp({ signer, version: "1.1.0" });
    const shell = await Shell.as(`own-${uniq()}`);
    expect((await (await Frame.open(shell, v1, "1.0.0")).rpc("/instance/Probe", "version")).result).toBe("1.0.0");
    const f2 = await Frame.open(shell, v2, "1.1.0");
    expect((await f2.rpc("/instance/Probe", "version")).result).toBe("1.1.0");
    expect((await f2.rpc("/instance/Probe", "upgraded")).result).toBe("1.0.0->1.1.0");
  });

  test("clients older than minClient are told to update, with the build to fetch", async () => {
    const signer = await newSigner();
    const v1 = await makeApp({ signer, version: "1.0.0" });
    const v2 = await makeApp({ signer, version: "2.0.0", minClient: "2.0.0" });
    const shell = await Shell.as(`min-${uniq()}`);
    await (await Frame.open(shell, v2, "2.0.0")).json("/instance/Probe/");
    const old = await (await Frame.open(shell, v1, "1.0.0")).json("/instance/Probe/");
    expect(old.status).toBe(426);
    expect(old.body).toMatchObject({ error: "update-required", version: "2.0.0", hash: v2.hash });
    // The build it names is public, by hash.
    const res = await Shell.anonymous().fetch(`/api/cloud/bundles/${encodeURIComponent(v2.did)}/${v2.hash}`);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(v2.swbn);
  });
});

test.describe("builds", () => {
  const WEB = () => `did:web:appos-test.example.com:apps:${uniq()}`;
  const docUrl = (did: string) => `https://appos-test.example.com/apps/${did.split(":").at(-1)}/did.json`;

  test("a feed-listed build upgrades a room started by a legacy 1.0.0, though its version reads 0.0.1", async () => {
    const signer = await newSigner();
    const did = WEB();
    const feed = `https://appos-test.example.com/feeds/${uniq()}/updates.json`;
    await mockRoute(docUrl(did), didDocument(did, [signer], feed), "application/did+json");
    const legacy = await makeApp({ signer, did, version: "1.0.0" });
    const b2 = await makeApp({ signer, did, version: "0.0.1", build: 2 });
    // The feed matches by build: the same version text with another build is not it.
    await mockRoute(feed, {
      versions: [
        { version: "0.0.1", build: 1, src: "nope.swbn" },
        { version: "0.0.1", build: 2, src: "app-0.0.1-2.swbn", hash: b2.hash },
      ],
    });
    const room = `/room/Probe/b-${uniq()}`;
    const alice = await Frame.open(await Shell.as("alice"), legacy, "1.0.0");
    await alice.json(`${room}/`);
    const key = (await alice.json(`${room}/_invite`)).body.key;
    const bob = await Frame.open(await Shell.as("bob"), b2, "0.0.1", 2);
    await bob.json(`${room}/_join`, { method: "POST", body: JSON.stringify({ key }) });
    expect((await bob.rpc(room, "version")).result).toBe("0.0.1");
    const info = (await alice.json(`${room}/_info`)).body;
    expect(info.running).toMatchObject({ version: "0.0.1", build: 2, hash: b2.hash });
    // A legacy client still connects (older builds are served as they are) but can't move it back.
    expect((await alice.rpc(room, "version")).result).toBe("0.0.1");
  });

  test("a lower build with a higher version never upgrades an instance", async () => {
    const signer = await newSigner();
    const b5 = await makeApp({ signer, version: "0.0.5", build: 5 });
    const b4 = await makeApp({ signer, version: "9.0.0", build: 4 });
    const shell = await Shell.as(`build-${uniq()}`);
    expect((await (await Frame.open(shell, b5, "0.0.5", 5)).rpc("/instance/Probe", "version")).result).toBe("0.0.5");
    expect((await (await Frame.open(shell, b4, "9.0.0", 4)).rpc("/instance/Probe", "version")).result).toBe("0.0.5");
    // A newer build with free-form version text does upgrade a user's own instance.
    const b6 = await makeApp({ signer, version: "0.0.6-dev", build: 6 });
    const f6 = await Frame.open(shell, b6, "0.0.6-dev", 6);
    expect((await f6.rpc("/instance/Probe", "version")).result).toBe("0.0.6-dev");
    expect((await f6.rpc("/instance/Probe", "upgraded")).result).toBe("0.0.5->0.0.6-dev");
  });

  test("minClient as a build number", async () => {
    const signer = await newSigner();
    const b3 = await makeApp({ signer, version: "0.0.3", build: 3, minClient: 3 });
    const b2 = await makeApp({ signer, version: "0.0.2", build: 2 });
    const shell = await Shell.as(`minb-${uniq()}`);
    await (await Frame.open(shell, b3, "0.0.3", 3)).json("/instance/Probe/");
    const old = await (await Frame.open(shell, b2, "0.0.2", 2)).json("/instance/Probe/");
    expect(old.status).toBe(426);
    expect(old.body).toMatchObject({ error: "update-required", version: "0.0.3", build: 3, hash: b3.hash });
    expect(old.body.message).toMatch(/needs build 3/);
    const info = await Shell.anonymous().fetch(`/api/cloud/bundles/${encodeURIComponent(b3.did)}/${b3.hash}/info`);
    expect(await info.json()).toMatchObject({ version: "0.0.3", build: 3 });
  });
});

test("the probe backend source mentions identity (tamper test anchor)", () => {
  expect(PROBE_BACKEND("1")).toContain("this.env.appos.identity");
});

test.describe("the App Store", () => {
  const STORE = ["/apps/catalog.json", "/apps/riff/updates.json", "/apps/riff/riff.swbn", "/apps/%72iff/riff.swbn"];

  test("is closed signed out", async () => {
    for (const path of STORE) expect((await Shell.anonymous().fetch(path)).status, path).toBe(401);
  });

  test("is closed outside the assistant-ui organization", async () => {
    const bob = await Shell.as("bob");
    for (const path of STORE) expect((await bob.fetch(path)).status, path).toBe(403);
  });

  test("opens for members, privately", async () => {
    const alice = await Shell.as("alice");
    const catalog = await alice.fetch("/apps/catalog.json");
    expect(catalog.status).toBe(200);
    expect(catalog.headers.get("cache-control")).toContain("private");
    expect(catalog.headers.get("access-control-allow-origin")).toBeNull();
    const names = ((await catalog.json()) as { apps: { name: string }[] }).apps.map((a) => a.name);
    expect(names).toContain("Riff");
    const riff = await alice.fetch("/apps/riff/riff.swbn");
    expect(riff.status).toBe(200);
    expect(riff.headers.get("content-type")).toBe("application/webbundle");
  });

  test("leaves Docs public", async () => {
    expect((await Shell.anonymous().fetch("/apps/docs/updates.json")).status).toBe(200);
  });
});
