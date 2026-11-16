import { describe, expect, it } from "vitest";
import {
  checkIdentity,
  decodeDomainLabel,
  encodeDomainLabel,
  fetchPublisherKeys,
  keyAppId,
  labelForId,
  parseAppId,
  parseDnsAnswer,
  parseLabel,
  parseTxtRecord,
  parseWellKnown,
  txtData,
  type KeyResolver,
} from "../../src/lib/swbn/identity";
import { formatKey, keyHash, toBase64Url } from "../../src/lib/swbn/keys";
import { originLabel } from "../../sandbox/src/config";

const raw1 = new Uint8Array(32).fill(1);
const raw2 = new Uint8Array(32).fill(2);
const K1 = formatKey({ type: "ed25519", raw: raw1 });
const K2 = formatKey({ type: "ed25519", raw: raw2 });

describe("app ids", () => {
  it("classifies domain, key and dev ids", async () => {
    expect(parseAppId("todo.simonfarshid.com")).toEqual({
      kind: "domain",
      id: "todo.simonfarshid.com",
      app: "todo",
      domain: "simonfarshid.com",
    });
    const k = await keyAppId(raw1);
    expect(k).toMatch(/^k-[a-z2-7]{32}$/);
    expect(parseAppId(k)).toEqual({ kind: "key", id: k, hash: await keyHash(raw1) });
    expect(parseAppId(await keyAppId(raw1, "dev"))?.kind).toBe("dev");
  });

  it("rejects ids that are not lowercase DNS names with an app and a domain", () => {
    for (const bad of [
      "simonfarshid.com", // no app label
      "Todo.simonfarshid.com",
      "todo..com",
      "-todo.example.com",
      "todo-.example.com",
      "todo.example.123",
      "1.2.3.4",
      "a_b.example.com",
      `${"a".repeat(64)}.example.com`,
      `${"a.".repeat(127)}com`,
      "k-short",
      "",
    ]) {
      expect(parseAppId(bad), bad).toBeUndefined();
    }
  });

  it("reserves the k, dev, h and plc app names", () => {
    for (const app of ["k", "dev", "h", "plc", "k-x", "dev-x", "h-x", "plc-x"]) {
      expect(parseAppId(`${app}.example.com`), app).toBeUndefined();
    }
    expect(parseAppId("kk.example.com")?.kind).toBe("domain");
    expect(parseAppId("devtools.example.com")?.kind).toBe("domain");
  });
});

describe("origin labels", () => {
  it("encodes domain ids reversibly", async () => {
    const cases: [string, string][] = [
      ["todo.simonfarshid.com", "todo-simonfarshid-com"],
      ["my-app.example.com", "my--app-example-com"],
      ["a.b-c.d-e-f.io", "a-b--c-d--e--f-io"],
      ["xn--bcher-kva.example.com", "xn----bcher--kva-example-com"],
    ];
    for (const [id, label] of cases) {
      expect(await labelForId(id)).toBe(label);
      expect(encodeDomainLabel(id)).toBe(label);
      expect(decodeDomainLabel(label)).toBe(id);
      expect(parseLabel(label)).toEqual({ kind: "domain", id });
    }
  });

  it("hashes domain ids over 63 characters", async () => {
    const id = `${"a".repeat(30)}.${"b".repeat(30)}.example.com`;
    const label = await labelForId(id);
    expect(label).toMatch(/^h-[a-z2-7]{32}$/);
    expect(label.length).toBeLessThanOrEqual(63);
    expect(parseLabel(label)).toEqual({ kind: "hashed" });
    expect(await labelForId(`${id.slice(0, -3)}org`)).not.toBe(label);
  });

  it("uses key and dev ids as their own labels", async () => {
    const k = await keyAppId(raw1);
    expect(await labelForId(k)).toBe(k);
    expect(parseLabel(k)).toEqual({ kind: "key", id: k });
    const d = await keyAppId(raw1, "dev");
    expect(parseLabel(d)).toEqual({ kind: "dev", id: d });
    expect(d).not.toBe(k);
  });

  it("keeps the kinds apart: no domain label looks like a key, dev, hash or plc label", async () => {
    const k = await keyAppId(raw1);
    // The domain decoder never accepts reserved shapes.
    expect(decodeDomainLabel(k)).toBeUndefined();
    expect(decodeDomainLabel(`dev-${k.slice(2)}`)).toBeUndefined();
    expect(decodeDomainLabel(`h-${k.slice(2)}`)).toBeUndefined();
    expect(parseLabel("plc-abc")).toEqual({ kind: "reserved" });
    // And no valid domain id encodes to one: every domain label starts with
    // its app name, which can't be k, dev, h or plc.
    for (const app of ["k", "dev", "h", "plc"]) {
      await expect(labelForId(`${app}.${k.slice(2)}.com`)).rejects.toThrow();
    }
    // Labels that decode to nothing valid are not app origins.
    for (const junk of ["mac-mini", "localhost", "a---b-com", "-a-b-c", "test"]) {
      expect(parseLabel(junk), junk).toBeUndefined();
    }
  });

  it("only per-app hosts have a label", () => {
    expect(originLabel("todo-simonfarshid-com.apps.auiusercontent.com")).toBe("todo-simonfarshid-com");
    expect(originLabel("K-ABC.localhost")).toBe("k-abc");
    expect(originLabel("apps.auiusercontent.com")).toBeUndefined();
    expect(originLabel("a.b.apps.auiusercontent.com")).toBeUndefined();
    expect(originLabel("mac-mini.taile68139.ts.net")).toBeUndefined();
    expect(originLabel("localhost")).toBeUndefined();
  });
});

describe("publisher key lists", () => {
  const b64std = Buffer.from(raw1).toString("base64");

  it("reads .well-known/appos.json", () => {
    const json = { apps: { todo: { keys: [`ed25519:${b64std}`, K2, "junk", 5, K2] }, other: { keys: [K1] } } };
    expect(parseWellKnown(json, "todo")).toEqual([K1, K2]);
    expect(parseWellKnown(json, "notes")).toEqual([]);
    expect(parseWellKnown({ apps: { todo: { keys: "x" } } }, "todo")).toEqual([]);
    expect(parseWellKnown(null, "todo")).toEqual([]);
    expect(parseWellKnown({ apps: [] }, "todo")).toEqual([]);
    expect(parseWellKnown({ apps: {} }, "constructor")).toEqual([]);
  });

  it("reads TXT records", () => {
    expect(parseTxtRecord(`v=appos1; app=todo; k=${K1}`, "todo")).toEqual([K1]);
    expect(parseTxtRecord(`v=appos1;app=todo;k=${K1};k=${K2}`, "todo")).toEqual([K1, K2]);
    expect(parseTxtRecord(`v=appos1; app=notes; k=${K1}`, "todo")).toEqual([]);
    expect(parseTxtRecord(`v=appos2; app=todo; k=${K1}`, "todo")).toEqual([]);
    expect(parseTxtRecord(`app=todo; k=${K1}`, "todo")).toEqual([]);
    expect(txtData(`"v=appos1; app=todo; " "k=${K1}"`)).toBe(`v=appos1; app=todo; k=${K1}`);
    expect(txtData(`"say \\"hi\\" \\059"`)).toBe('say "hi" ;');
  });

  it("counts DNS answers only with DNSSEC (AD: true)", () => {
    const answer = (AD: boolean, Status = 0) => ({
      Status,
      AD,
      Answer: [
        { name: "_appos.example.com.", type: 16, data: `"v=appos1; app=todo; k=${K1}"` },
        { name: "_appos.example.com.", type: 16, data: `"v=appos1; app=notes; k=${K2}"` },
        { name: "x", type: 5, data: "cname.example." },
      ],
    });
    expect(parseDnsAnswer(answer(true), "todo")).toEqual({ keys: [K1], secure: true });
    expect(parseDnsAnswer(answer(false), "todo")).toEqual({ keys: [], secure: false });
    expect(parseDnsAnswer(answer(true, 2), "todo").keys).toEqual([]);
    expect(parseDnsAnswer({ AD: true }, "todo").keys).toEqual([]);
  });
});

/** A fake fetch for the sandbox's /__appos endpoints. */
function fakeFetch(opts: { wellKnown?: unknown; wkStatus?: number; dns?: unknown; offline?: boolean }) {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    if (opts.offline) throw new TypeError("Failed to fetch");
    if (url.startsWith("/__appos/wellknown")) {
      if (opts.wellKnown === undefined) return Response.json({ error: "none" }, { status: opts.wkStatus ?? 404 });
      return Response.json(opts.wellKnown);
    }
    return Response.json(opts.dns ?? { Status: 3, AD: true });
  };
  return { fetcher, calls };
}

describe("checkIdentity", () => {
  const ID = "todo.example.com";
  const LABEL = "todo-example-com";

  it("accepts a key app signed by its own key, refuses other keys", async () => {
    const k = await keyAppId(raw1);
    const ok = await checkIdentity(k, [K1], k);
    expect(ok).toMatchObject({ kind: "key", keys: [K1], keysChanged: false });
    await expect(checkIdentity(k, [K2], k)).rejects.toThrow(/not signed by the key/);
  });

  it("refuses ids that don't belong on this origin", async () => {
    const k = await keyAppId(raw1);
    await expect(checkIdentity(k, [K1], await keyAppId(raw2))).rejects.toThrow(/does not run on this origin/);
    await expect(checkIdentity(ID, [K1], "other-example-com")).rejects.toThrow(/does not run on this origin/);
    await expect(checkIdentity(ID, [K1], undefined)).rejects.toThrow(/does not belong/);
    await expect(checkIdentity("bogus", [K1], "bogus")).rejects.toThrow(/not a valid app id/);
  });

  it("accepts a domain app vouched for by .well-known", async () => {
    const { fetcher, calls } = fakeFetch({ wellKnown: { apps: { todo: { keys: [K1] } } } });
    const ok = await checkIdentity(ID, [K1], LABEL, { fetcher, now: 5 });
    expect(ok).toMatchObject({ kind: "domain", keys: [K1], pinnedKeys: [K1], sources: ["well-known"], verifiedAt: 5 });
    expect(calls).toEqual([
      "/__appos/wellknown?domain=example.com",
      "/__appos/dns?name=_appos.example.com&type=TXT",
    ]);
  });

  it("accepts a domain app vouched for by DNSSEC TXT only", async () => {
    const dns = { Status: 0, AD: true, Answer: [{ type: 16, data: `"v=appos1; app=todo; k=${K2}"` }] };
    const ok = await checkIdentity(ID, [K2], LABEL, { fetcher: fakeFetch({ dns }).fetcher });
    expect(ok.sources).toEqual(["dns"]);
    // Without AD the same record counts for nothing.
    const insecure = fakeFetch({ dns: { ...dns, AD: false } }).fetcher;
    await expect(checkIdentity(ID, [K2], LABEL, { fetcher: insecure })).rejects.toThrow(/does not list any signing keys/);
  });

  it("refuses a domain app signed by an unlisted key", async () => {
    const { fetcher } = fakeFetch({ wellKnown: { apps: { todo: { keys: [K1] } } } });
    await expect(checkIdentity(ID, [K2], LABEL, { fetcher })).rejects.toThrow(/does not list the key/);
  });

  it("uses the cached key list offline, and only then", async () => {
    const online = fakeFetch({ wellKnown: { apps: { todo: { keys: [K1] } } } }).fetcher;
    const first = await checkIdentity(ID, [K1], LABEL, { fetcher: online, now: 1 });
    const offline = fakeFetch({ offline: true }).fetcher;
    const again = await checkIdentity(ID, [K1], LABEL, { fetcher: offline, previous: first, now: 2 });
    expect(again).toMatchObject({ offline: true, keys: [K1], verifiedAt: 1 });
    await expect(checkIdentity(ID, [K2], LABEL, { fetcher: offline, previous: first })).rejects.toThrow(/does not list/);
    await expect(checkIdentity(ID, [K1], LABEL, { fetcher: offline })).rejects.toThrow(/Could not reach/);
    // 5xx from the proxies (publisher down) counts as unreachable too.
    const down = async () => Response.json({ error: "down" }, { status: 502 });
    expect(await checkIdentity(ID, [K1], LABEL, { fetcher: down, previous: first })).toMatchObject({ offline: true });
  });

  it("pins the first key list and flags changes the domain vouches for", async () => {
    const v1 = fakeFetch({ wellKnown: { apps: { todo: { keys: [K1] } } } }).fetcher;
    const first = await checkIdentity(ID, [K1], LABEL, { fetcher: v1 });
    const v2 = fakeFetch({ wellKnown: { apps: { todo: { keys: [K2] } } } }).fetcher;
    const rotated = await checkIdentity(ID, [K2], LABEL, { fetcher: v2, previous: first });
    expect(rotated).toMatchObject({ keys: [K2], pinnedKeys: [K1], keysChanged: true });
    // The old key is no longer listed, so a bundle signed with it is refused.
    await expect(checkIdentity(ID, [K1], LABEL, { fetcher: v2, previous: rotated })).rejects.toThrow(/does not list/);
  });

  it("takes a pluggable key resolver", async () => {
    const resolver: KeyResolver = {
      resolveAllowedKeys: async ({ app, domain }) => ({
        keys: app === "todo" && domain === "example.com" ? [K2] : [],
        sources: ["test"],
        reached: true,
      }),
    };
    expect((await checkIdentity(ID, [K2], LABEL, { resolver })).sources).toEqual(["test"]);
  });

  it("fetchPublisherKeys merges both sources", async () => {
    const dns = { Status: 0, AD: true, Answer: [{ type: 16, data: `"v=appos1; app=todo; k=${K2}"` }] };
    const { fetcher } = fakeFetch({ wellKnown: { apps: { todo: { keys: [K1, `ed25519:${toBase64Url(raw2)}`] } } }, dns });
    expect(await fetchPublisherKeys({ app: "todo", domain: "example.com" }, fetcher)).toEqual({
      keys: [K1, K2],
      sources: ["well-known", "dns"],
      reached: true,
    });
  });
});
