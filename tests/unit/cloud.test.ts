// The cloud's pure parts: app tokens, routing and origin checks, manifest
// backend declarations, and deploy verification (the sandbox's checks).
import { describe, expect, it } from "vitest";
import { generatePlatformKey, importSigningKey, importVerifyingKey, mintAppToken, verifyAppToken, TOKEN_LIFETIME_S } from "../../cloud/token";
import { bearerOf, checkShell, instanceName, isPlatformHost, parseTarget, type InstanceTarget } from "../../cloud/routing";
import { minRelease, releaseLess, verifyDeploy } from "../../cloud/deploy";
import { backendModules } from "../../cloud/runtime";
import { labelForId, updateFeedsFromDidDocument } from "../../src/lib/swbn/identity";
import { innerBundle } from "../../src/lib/swbn/integrity";
import { parseBackend } from "../../src/lib/swbn/manifest";
import { parseUpdateManifest } from "../../src/lib/swbn/updates";
import { makeApp, newSigner } from "../cloud/apps";

async function keys() {
  const k = await generatePlatformKey();
  return { signing: await importSigningKey(k.kid, k.privateJwk), verifying: await importVerifyingKey(k.kid, k.publicJwk) };
}

describe("app tokens", () => {
  it("round-trip with the claims, and expire after an hour", async () => {
    const { signing, verifying } = await keys();
    const now = Date.UTC(2026, 10, 16);
    const { token } = await mintAppToken(signing, { sub: "u1", aud: "did:key:x", lbl: "abc" }, now);
    const c = await verifyAppToken(token, [verifying], now + 1000);
    expect(c).toMatchObject({ iss: "appos-cloud", sub: "u1", aud: "did:key:x", lbl: "abc", scope: "instances" });
    expect(c.exp - c.iat).toBe(TOKEN_LIFETIME_S);
    await expect(verifyAppToken(token, [verifying], now + (TOKEN_LIFETIME_S + 120) * 1000)).rejects.toThrow("expired");
  });

  it("refuse other keys, edits and other token types", async () => {
    const a = await keys();
    const b = await keys();
    const { token } = await mintAppToken(a.signing, { sub: "u1", aud: "did:key:x", lbl: "abc" });
    await expect(verifyAppToken(token, [b.verifying])).rejects.toThrow();
    const [h, p, s] = token.split(".");
    const edited = JSON.parse(Buffer.from(p, "base64url").toString());
    edited.aud = "did:key:other";
    const forged = `${h}.${Buffer.from(JSON.stringify(edited)).toString("base64url")}.${s}`;
    await expect(verifyAppToken(forged, [a.verifying])).rejects.toThrow("bad signature");
    const otherType = `${Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "x" })).toString("base64url")}.${p}.${s}`;
    await expect(verifyAppToken(otherType, [a.verifying])).rejects.toThrow("wrong token type");
    await expect(verifyAppToken("a.b", [a.verifying])).rejects.toThrow("malformed");
  });
});

describe("routing", () => {
  it("parses instance and room paths; underscore paths are the platform's", () => {
    expect(parseTarget("/v1/whoami")).toEqual({ kind: "whoami" });
    expect(parseTarget("/v1/instance/Notes/a/b")).toEqual({ kind: "user", className: "Notes", call: undefined, path: "/a/b" });
    expect(parseTarget("/v1/room/Board/kitchen/_join")).toEqual({
      kind: "room",
      className: "Board",
      name: "kitchen",
      call: "_join",
      path: "/",
    });
    expect(parseTarget("/v1/room/Board/kitchen/sw/stream")).toMatchObject({ path: "/sw/stream" });
    expect(parseTarget("/v1/room/Board/kitchen/_secret")).toBeUndefined();
    expect(parseTarget("/v1/instance/lowercase")).toBeUndefined();
    expect(parseTarget("/v1/room/Board/has space")).toBeUndefined();
    expect(parseTarget("/elsewhere")).toBeUndefined();
  });

  it("names instances so users and rooms never collide", () => {
    const t = parseTarget("/v1/instance/Notes") as InstanceTarget;
    expect(instanceName("did:key:a", t, "u1")).toBe("user\ndid:key:a\nNotes\nu1");
    const r = parseTarget("/v1/room/Notes/u1") as typeof t;
    expect(instanceName("did:key:a", r, "u2")).toBe("room\ndid:key:a\nNotes\nu1");
  });

  it("reads the token from Authorization or the WebSocket subprotocol", () => {
    expect(bearerOf(new Request("https://x/", { headers: { authorization: "Bearer abc" } }))).toBe("abc");
    expect(bearerOf(new Request("https://x/", { headers: { "sec-websocket-protocol": "appos, appos.bearer.t.o.k" } }))).toBe("t.o.k");
    expect(bearerOf(new Request("https://x/"))).toBeUndefined();
  });

  it("takes handle requests only from the shell's own page", async () => {
    const did = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
    const lbl = await labelForId(did);
    const shell = "https://appos.assistant-ui.workers.dev";
    const at = (headers: Record<string, string> = {}, claims = { aud: did, lbl }) =>
      checkShell(new Request("https://appos-cloud.internal/v1/whoami", { headers }), claims, [shell]);
    await expect(at()).resolves.toBe(lbl);
    await expect(at({ origin: shell, "sec-fetch-site": "same-origin" })).resolves.toBe(lbl);
    // An app frame (another site) or any other page.
    await expect(at({ origin: `https://${lbl}.apps.auiusercontent.com` })).rejects.toThrow("refused");
    await expect(at({ origin: "https://evil.example" })).rejects.toThrow("refused");
    await expect(at({ "sec-fetch-site": "cross-site" })).rejects.toThrow("shell");
    // A token whose label is not its DID's.
    await expect(at({}, { aud: "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH", lbl })).rejects.toThrow("does not run");
  });

  it("never lets a backend fetch an appOS or private host", () => {
    for (const h of ["x.apps.auiusercontent.com", "auiusercontent.com", "appos.assistant-ui.workers.dev", "appos-cloud.assistant-ui.workers.dev"]) {
      expect(isPlatformHost(h)).toBe(true);
    }
    expect(isPlatformHost("api.example.com")).toBe(false);
    expect(isPlatformHost("notauiusercontent.com")).toBe(false);
  });
});

describe("manifest backends", () => {
  it("accepts a well-formed declaration; network defaults to none", () => {
    expect(parseBackend({ backend: { main: "backend.js", classes: ["Board"] } })).toEqual({
      network: "none",
      backend: { main: "backend.js", classes: ["Board"] },
      actors: { Board: { main: "backend.js" } },
    });
    expect(parseBackend({ backend: { main: "/dist/b.mjs", classes: ["A", "B"], minClient: "1.2" }, network: ["api.example.com"] })).toEqual({
      network: ["api.example.com"],
      backend: { main: "dist/b.mjs", classes: ["A", "B"], minClient: "1.2" },
      actors: { A: { main: "dist/b.mjs" }, B: { main: "dist/b.mjs" } },
    });
  });

  it("refuses paths out of the bundle, odd class names, bad networks", () => {
    for (const bad of [
      { backend: { main: "../x.js", classes: ["A"] } },
      { backend: { main: "x.ts", classes: ["A"] } },
      { backend: { main: "x.js", classes: [] } },
      { backend: { main: "x.js", classes: ["lower"] } },
      { backend: { main: "x.js", classes: ["A", "A"] } },
      { backend: { main: "x.js", classes: ["A"], minClient: "latest" } },
      { backend: { main: "x.js", classes: ["A"] }, network: "*" },
      { backend: { main: "x.js", classes: ["A"] }, network: ["https://x.com"] },
    ]) {
      expect(parseBackend(bad).backendError, JSON.stringify(bad)).toBeTruthy();
    }
  });

  it("reads AppOSUpdates feeds from a DID document, https only", () => {
    const did = "did:web:example.com";
    expect(
      updateFeedsFromDidDocument(
        {
          id: did,
          service: [
            { type: "AppOSUpdates", serviceEndpoint: "https://example.com/updates.json" },
            { type: ["AppOSUpdates"], serviceEndpoint: "http://example.com/plain.json" },
            { type: "Other", serviceEndpoint: "https://example.com/x" },
          ],
        },
        did,
      ),
    ).toEqual(["https://example.com/updates.json"]);
    expect(updateFeedsFromDidDocument({ id: "did:web:other.com", service: [] }, did)).toEqual([]);
  });

  it("keeps a feed entry's hash only when it is a SHA-512", () => {
    const [a, b] = parseUpdateManifest(
      { versions: [{ version: "1.0.0", src: "a.swbn", hash: "f".repeat(128) }, { version: "1.1.0", src: "b.swbn", hash: "nope" }] },
      "https://example.com/u.json",
    );
    expect(a.hash).toBe("f".repeat(128));
    expect(b.hash).toBeUndefined();
  });
});

describe("deploy verification", () => {
  it("verifies a signed backend and reads it out", async () => {
    const app = await makeApp({ signer: await newSigner(), version: "1.2.0", network: ["api.example.com"] });
    const { record, code } = await verifyDeploy(app.swbn, undefined);
    expect(record).toMatchObject({ did: app.did, version: "1.2.0", bundleHash: app.hash, network: ["api.example.com"] });
    expect(record.backend.classes).toEqual(["Probe"]);
    expect(code).toContain("export class Probe");
  });

  it("refuses unsigned, tampered, rolled-back and backend-less bundles", async () => {
    const signer = await newSigner();
    const v2 = await makeApp({ signer, version: "2.0.0" });
    await expect(verifyDeploy(innerBundle(v2.swbn), undefined)).rejects.toMatchObject({ code: "unsigned" });
    const tampered = v2.swbn.slice();
    tampered[tampered.length - 10] ^= 1;
    await expect(verifyDeploy(tampered, undefined)).rejects.toThrow();
    const { record } = await verifyDeploy(v2.swbn, undefined);
    const v1 = await makeApp({ signer, version: "1.0.0" });
    await expect(verifyDeploy(v1.swbn, record)).rejects.toMatchObject({ code: "rollback", status: 409 });
    const other = await makeApp({ signer: await newSigner(), version: "3.0.0" });
    await expect(verifyDeploy(other.swbn, record)).rejects.toMatchObject({ code: "wrong-app" });
    const broken = await makeApp({ signer, version: "3.0.0", appos: { backend: { main: "missing.js", classes: ["Probe"] } } });
    await expect(verifyDeploy(broken.swbn, undefined)).rejects.toThrow("has no missing.js");
  });

  it("compares versions without builds, as before", () => {
    expect(releaseLess("1.0.0", "1.0.1")).toBe(true);
    expect(releaseLess("1.10", "1.9")).toBe(false);
    expect(releaseLess(undefined, "0.1")).toBe(true);
    expect(releaseLess("junk", "1.0")).toBe(false);
  });

  it("compares builds: the instance's one-way release and minClient", () => {
    // A stored record from before builds holds highest as a string.
    expect(releaseLess("1.0.0", { version: "0.0.1", build: 1 })).toBe(true);
    expect(releaseLess({ version: "0.0.1", build: 2 }, { version: "9.0.0" })).toBe(false);
    expect(releaseLess({ version: "0.0.1", build: 2 }, { version: "0.0.1", build: 3 })).toBe(true);
    expect(releaseLess({ version: "0.0.1", build: 2 }, { version: "0.0.1", build: 2 })).toBe(false);
    expect(minRelease(5)).toEqual({ build: 5 });
    expect(minRelease("1.2.0")).toEqual({ version: "1.2.0" });
    expect(releaseLess({ version: "x", build: 4 }, minRelease(5))).toBe(true);
    expect(releaseLess({ version: "1.0.0" }, minRelease(1))).toBe(true);
  });

  it("records the build and the highest release, and refuses a lower build", async () => {
    const signer = await newSigner();
    const b2 = await makeApp({ signer, version: "0.0.1", build: 2 });
    const { record } = await verifyDeploy(b2.swbn, undefined);
    expect(record).toMatchObject({ version: "0.0.1", build: 2, highest: { version: "0.0.1", build: 2 } });
    const b1 = await makeApp({ signer, version: "9.9.9", build: 1 });
    await expect(verifyDeploy(b1.swbn, record)).rejects.toMatchObject({ code: "rollback" });
    // A legacy record (highest "1.0.0") takes a build.
    const legacy = await makeApp({ signer, version: "1.0.0" });
    const old = (await verifyDeploy(legacy.swbn, undefined)).record;
    expect(old.highest).toEqual({ version: "1.0.0" });
    expect((await verifyDeploy(b2.swbn, { ...old, highest: "1.0.0" })).record.highest).toEqual({ version: "0.0.1", build: 2 });
    // minClient may be a build number.
    const min = await makeApp({ signer, version: "0.0.2", build: 3, minClient: 3 });
    expect((await verifyDeploy(min.swbn, undefined)).record.backend.minClient).toBe(3);
  });
});

describe("the facet runtime", () => {
  it("wraps exactly the declared classes", () => {
    const m = backendModules("export class A {}", ["A", "B"]);
    expect(m["app.js"].js).toBe("export class A {}");
    expect(m["appos.js"].js).toContain(`export const A = wrap(app["A"], "A");`);
    expect(m["appos.js"].js).toContain(`export const B = wrap(app["B"], "B");`);
    expect(m["appos.js"].js).toContain('"onUpgrade"');
  });
});
