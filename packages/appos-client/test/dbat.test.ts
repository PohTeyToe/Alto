// appos.dbat.fetch's host and build checks (src/dbat.ts): the app's own calls go to the host its file names, never one
// the page names, and never on an older build than the app ran on that file here.
// Run (Node strips types but not model.ts's parameter properties, so bundle first):
//   esbuild --bundle --platform=node --format=esm packages/appos-client/test/dbat.test.ts --outfile=/tmp/dbat.test.mjs && node --test /tmp/dbat.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { directFetch, directHost, fileHost } from "../src/dbat.ts";

const SHELL = "https://appos.example";

/** A Storage stand-in: what the app's origin keeps. */
function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

const cloudFile = { id: "f1", actor: "cloud-Board-abc" };

test("a file names its host; a cloud file, or none, is on the shell the browser names", () => {
  assert.equal(fileHost("home.example.com-Board-abc", SHELL), "https://home.example.com");
  assert.equal(fileHost("localhost:8787-Board-abc", SHELL), "http://localhost:8787");
  assert.equal(fileHost("cloud-Board-abc", SHELL), SHELL);
  assert.equal(fileHost(undefined, SHELL), SHELL);
  assert.equal(fileHost("cloud-Board-abc", "http://evil.example"), undefined);
});

test("the normal path: the shell's broker on the file's host, the call goes there with the app's token", async () => {
  const to = directHost({ build: 3, grain: cloudFile, dbat: { host: SHELL } }, SHELL, memoryStore());
  assert.deepEqual(to, { host: SHELL });
  const seen: { url: string; auth: string | null }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), auth: new Headers(init.headers).get("authorization") });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    const res = await directFetch(
      { host: SHELL, token: async () => "tok", build: async () => "h".repeat(128), version: "1.0", buildNumber: 3 },
      "/actor/cloud-Board-abc/_rpc",
      { method: "POST", headers: new Headers(), body: new ArrayBuffer(2) },
    );
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(seen, [{ url: `${SHELL}/api/cloud/app/v1/actor/cloud-Board-abc/_rpc`, auth: "Bearer tok" }]);
});

test("a page naming another host is refused", () => {
  const store = memoryStore();
  // A cloud file in a page that names some other host for it.
  assert.deepEqual(directHost({ grain: cloudFile, dbat: { host: "https://evil.example" } }, SHELL, store), { refused: "wrong-host" });
  // A file on home.example.com in a page whose broker is elsewhere.
  assert.deepEqual(
    directHost({ grain: { id: "f2", actor: "home.example.com-Board-abc" }, dbat: { host: SHELL } }, SHELL, store),
    { refused: "wrong-host" },
  );
  // A page that frames the app on its own origin but names the real host: the cloud file is the framing page's.
  assert.deepEqual(directHost({ grain: cloudFile, dbat: { host: SHELL } }, "https://evil.example", store), { refused: "wrong-host" });
  // No broker named: no host to ask at all.
  assert.equal(directHost({ grain: cloudFile }, SHELL, store), undefined);
});

test("an older build than the app ran on the file here is refused; newer and the same pass", () => {
  const store = memoryStore();
  const at = (build: number, grain = cloudFile) => directHost({ build, grain, dbat: { host: SHELL } }, SHELL, store);
  assert.deepEqual(at(5), { host: SHELL });
  assert.deepEqual(at(4), { refused: "older-build" });
  assert.deepEqual(at(5), { host: SHELL });
  assert.deepEqual(at(6), { host: SHELL });
  assert.deepEqual(at(5), { refused: "older-build" });
  // Another file keeps its own: build 5 is its first.
  assert.deepEqual(at(5, { id: "f3", actor: "cloud-Board-xyz" }), { host: SHELL });
  // Storage blocked: only a cache, so the build passes.
  assert.deepEqual(directHost({ build: 1, grain: cloudFile, dbat: { host: SHELL } }, SHELL, undefined), { host: SHELL });
});

test("a site opens no file: its own copy of the app goes to the host the site names", () => {
  assert.deepEqual(directHost({ site: true, dbat: { host: SHELL } }, "https://site.example", memoryStore()), { host: SHELL });
});
