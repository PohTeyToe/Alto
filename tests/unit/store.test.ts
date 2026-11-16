import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { BundleBuilder } from "wbn";
import type { VerifiedIdentity } from "../../src/lib/swbn/identity";
import {
  lookup,
  openStore,
  parseBundle,
  readHighest,
  readMeta,
  toResponse,
  urlToPath,
  writeBundle,
} from "../../sandbox/src/store";

const html = "<!doctype html><title>T</title><script type=module src=/assets/a.js></script>";
const js = 'import("./b.js")';

function makeBundle() {
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html" }, html);
  b.addExchange("/index.html", 200, { "content-type": "text/html" }, html);
  b.addExchange("/assets/a.js", 200, { "content-type": "text/javascript" }, js);
  b.addExchange("/data.json", 200, { "content-type": "application/json", "x-test": "1" }, "[1]");
  b.setPrimaryURL("/");
  return b.createBundle();
}

const ID: VerifiedIdentity = {
  id: "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp",
  method: "key",
  signers: [],
  keys: [],
  pinnedKeys: [],
  keysChanged: false,
  sources: [],
  verifiedAt: 0,
};

const SIGNED = { swbn: new Uint8Array([1]), bundleHash: "bh", version: "1", highest: { version: "1" } };

beforeEach(() => {
  indexedDB = new IDBFactory();
});

describe("urlToPath", () => {
  it("keeps paths and drops origins and queries", () => {
    expect(urlToPath("/a/b.js")).toBe("/a/b.js");
    expect(urlToPath("https://x.example/a.js?v=1")).toBe("/a.js");
    expect(urlToPath("a.js")).toBe("/a.js");
  });
});

describe("bundle → IndexedDB → response", () => {
  it("parses every exchange and copies bodies out of the bundle", () => {
    const bytes = makeBundle();
    const parsed = parseBundle(bytes);
    expect(parsed.primaryPath).toBe("/");
    expect(parsed.records.map((r) => r.path).sort()).toEqual([
      "/",
      "/assets/a.js",
      "/data.json",
      "/index.html",
    ]);
    const data = parsed.records.find((r) => r.path === "/data.json")!;
    expect(data.body.buffer.byteLength).toBe(3);
  });

  it("serves stored responses with status, headers and body", async () => {
    const db = await openStore();
    await writeBundle(db, parseBundle(makeBundle()), "h1", ID, SIGNED);
    expect(await readMeta(db)).toEqual({ hash: "h1", bundleHash: "bh", primaryPath: "/", version: "1", identity: ID });

    const rec = await lookup(db, "/data.json", { navigate: false });
    const res = toResponse(rec!);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("x-test")).toBe("1");
    expect(await res.json()).toEqual([1]);

    const asset = await lookup(db, "/assets/a.js", { navigate: false });
    expect(await toResponse(asset!).text()).toBe(js);
  });

  it("falls back to the primary document for navigations only", async () => {
    const db = await openStore();
    await writeBundle(db, parseBundle(makeBundle()), "h1", ID, SIGNED);

    const nav = await lookup(db, "/about", { navigate: true });
    expect(nav?.path).toBe("/");
    expect(await toResponse(nav!).text()).toBe(html);

    expect(await lookup(db, "/missing.js", { navigate: false })).toBeUndefined();
  });

  it("replaces the previous bundle", async () => {
    const db = await openStore();
    await writeBundle(db, parseBundle(makeBundle()), "h1", ID, SIGNED);
    const b = new BundleBuilder("b2");
    b.addExchange("/", 200, { "content-type": "text/html" }, "new");
    b.setPrimaryURL("/");
    await writeBundle(db, parseBundle(b.createBundle()), "h2", ID, SIGNED);

    expect(await lookup(db, "/data.json", { navigate: false })).toBeUndefined();
    expect(await toResponse((await lookup(db, "/", { navigate: true }))!).text()).toBe("new");
    expect((await readMeta(db))?.hash).toBe("h2");
  });
});

describe("upgrade from version 1", () => {
  it("drops unsigned bundles stored before signing", async () => {
    const open = indexedDB.open("appos-sandbox", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("responses", { keyPath: "path" });
      open.result.createObjectStore("meta");
    };
    const v1 = await new Promise<IDBDatabase>((r) => (open.onsuccess = () => r(open.result)));
    const tx = v1.transaction(["responses", "meta"], "readwrite");
    tx.objectStore("responses").put({ path: "/", status: 200, headers: {}, body: new Uint8Array() });
    tx.objectStore("meta").put({ hash: "old", primaryPath: "/" }, "current");
    await new Promise((r) => (tx.oncomplete = () => r(undefined)));
    v1.close();

    const db = await openStore();
    expect(db.version).toBe(2);
    expect(await readMeta(db)).toBeUndefined();
    expect(await lookup(db, "/", { navigate: true })).toBeUndefined();
  });
});

describe("the highest release", () => {
  it("keeps the build with the version, so a rollback check compares builds", async () => {
    const db = await openStore();
    const signed = { ...SIGNED, version: "0.0.1", build: 3, highest: { version: "0.0.1", build: 3 } };
    await writeBundle(db, parseBundle(makeBundle()), "h1", ID, signed);
    expect(await readHighest(db)).toEqual({ version: "0.0.1", build: 3 });
    expect(await readMeta(db)).toMatchObject({ version: "0.0.1", build: 3 });
  });
});
