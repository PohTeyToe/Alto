// The host kit (host/kit.ts): its hand-kept types name exactly what the
// built module exports, and the built module verifies bundles and tokens
// the way the cloud does.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { makeApp, newSigner } from "../cloud/apps";

const root = resolve(import.meta.dirname, "../..");
type Kit = typeof import("../../host/appos-host-kit");
let kit: Kit;

beforeAll(async () => {
  execFileSync(process.execPath, [resolve(root, "scripts/host-kit.mjs")], { cwd: root, stdio: "ignore" });
  kit = (await import(/* @vite-ignore */ pathToFileURL(resolve(root, "dist-host/appos-host-kit.js")).href)) as Kit;
}, 60_000);

describe("host kit", () => {
  it("exports what its types declare, nothing more", () => {
    const dts = readFileSync(resolve(root, "host/appos-host-kit.d.ts"), "utf8");
    const declared = [...dts.matchAll(/^export declare (?:const|function|class) (\w+)/gm)].map((m) => m[1]).sort();
    expect(Object.keys(kit).sort()).toEqual([...new Set(declared)].sort());
  });

  it("verifies a signed bundle and reads its actor module", async () => {
    const signer = await newSigner();
    const { swbn, did, hash } = await makeApp({ signer, version: "1.2.0", classes: ["Board"], backend: "export class Board {}" });
    const { record, code } = await kit.verifyDeploy(swbn, undefined);
    expect(record).toMatchObject({ did, bundleHash: hash, version: "1.2.0", backend: { main: "backend.js", classes: ["Board"] } });
    expect(code).toBe("export class Board {}");
    // Bytes changed after signing: refused.
    const bad = swbn.slice();
    bad[bad.length - 2] ^= 1;
    await expect(kit.verifyDeploy(bad, undefined)).rejects.toThrow();
  });

  it("verifies app tokens with the public half only", async () => {
    const k = await kit.generatePlatformKey();
    const signing = await kit.importSigningKey(k.kid, k.privateJwk);
    const { kty, crv, x } = k.publicJwk;
    const verifying = await kit.importVerifyingKey(k.kid, { kty, crv, x });
    const did = kit.PAIRING_DID;
    const { token } = await kit.mintAppToken(signing, { sub: "u1", aud: did, lbl: await kit.labelForId(did) });
    expect(await kit.verifyAppToken(token, [verifying])).toMatchObject({ sub: "u1", aud: did });
    const other = await kit.generatePlatformKey();
    const wrong = await kit.importVerifyingKey(k.kid, other.publicJwk);
    await expect(kit.verifyAppToken(token, [wrong])).rejects.toThrow(/bad signature/);
  });

  it("carries the cloud's actor wrapper", () => {
    const mods = kit.backendModules("export class Board {}", ["Board"]);
    expect(Object.keys(mods).sort()).toEqual(["app.js", "appos.js"]);
    expect(mods["appos.js"].js).toContain('export const Board = wrap(app["Board"], "Board");');
  });
});
