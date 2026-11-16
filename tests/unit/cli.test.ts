import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { Bundle } from "wbn";
import { checkIdentity, labelForId } from "../../src/lib/swbn/identity";
import { parseSignedBundle, verifySignatures } from "../../src/lib/swbn/integrity";
import { manifestDid } from "../../src/lib/swbn/manifest";

const run = promisify(execFile);
const CLI = resolve(import.meta.dirname, "../../scripts/appos.mjs");

let dir: string;
let env: NodeJS.ProcessEnv;

function cli(...args: string[]) {
  return run(process.execPath, [CLI, ...args], { cwd: dir, env });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "appos-cli-"));
  env = { ...process.env, APPOS_KEYS_DIR: join(dir, "keys"), INIT_CWD: dir };
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, "app/index.html"), "<!doctype html><title>CLI</title>hi");
  writeFileSync(join(dir, "app/main.js"), "console.log(1)");
});

describe("appos keygen / sign / origin", () => {
  it("keygen writes a 600 key and prints the did:key and a did.json", async () => {
    const { stdout } = await cli("keygen", "my.key", "--did", "did:web:example.com:apps:todo");
    expect(statSync(join(dir, "my.key")).mode & 0o777).toBe(0o600);
    expect(stdout).toMatch(/did:key:\s+did:key:z6Mk/);
    expect(stdout).toContain("https://example.com/apps/todo/did.json");
    const doc = JSON.parse(stdout.slice(stdout.indexOf("{"), stdout.lastIndexOf("}") + 1));
    expect(doc.id).toBe("did:web:example.com:apps:todo");
    expect(doc.verificationMethod[0].publicKeyMultibase).toMatch(/^z6Mk/);
    await expect(cli("keygen", "my.key")).rejects.toThrow(/not overwriting/);
  });

  it("sign makes a .swbn the sandbox's verifier accepts as the key's did:key", async () => {
    const { stdout: keyOut } = await cli("keygen", "k2.key");
    const did = /did:key:\s+(did:key:\S+)/.exec(keyOut)![1];
    await cli("sign", "app", "--key", "k2.key", "--no-build");
    const bytes = new Uint8Array(readFileSync(join(dir, "app.swbn")));
    const signed = parseSignedBundle(bytes);
    expect(signed.webBundleId).toBe(did);
    expect([...bytes.subarray(10, 16)]).toEqual([0x44, 0x32, 0x62, 0, 0, 0xa1]); // version 2b
    const signers = await verifySignatures(signed);
    expect((await checkIdentity(did, signers, await labelForId(did))).method).toBe("key");
    expect(new Bundle(signed.bundle).urls.map((u) => new URL(u, "https://x/").pathname).sort()).toEqual(["/", "/index.html", "/main.js"]);
  });

  it("sign --did signs as a did:web the document must list", async () => {
    await cli("keygen", "k3.key");
    const { stdout } = await cli("sign", "app", "--key", "k3.key", "--did", "did:web:example.com:apps:todo", "--out", "web.swbn", "--no-build");
    expect(stdout).toMatch(/must list z6Mk/);
    const signed = parseSignedBundle(new Uint8Array(readFileSync(join(dir, "web.swbn"))));
    expect(signed.webBundleId).toBe("did:web:example.com:apps:todo");
    await expect(cli("sign", "app", "--key", "k3.key", "--did", "todo.example.com", "--no-build")).rejects.toThrow(/not a supported DID/);
    await expect(
      cli("sign", "app", "--key", "k3.key", "--did", "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp", "--no-build"),
    ).rejects.toThrow(/different key/);
  });

  it("the built-in signer writes the same bytes as wbn-sign", async () => {
    await cli("keygen", "k5.key");
    await cli("sign", "app", "--key", "k5.key", "--out", "a.swbn", "--no-build");
    await run(process.execPath, [CLI, "sign", "app", "--key", "k5.key", "--out", "b.swbn", "--no-build"], {
      cwd: dir,
      env: { ...env, APPOS_BUILTIN_SIGNER: "1" },
    });
    expect(readFileSync(join(dir, "b.swbn")).equals(readFileSync(join(dir, "a.swbn")))).toBe(true);
  });

  it("origin prints the origin for a DID", async () => {
    const did = "did:web:simonfarshid.com:apps:todo";
    const { stdout } = await cli("origin", did);
    expect(stdout.trim()).toBe(`https://${await labelForId(did)}.apps.auiusercontent.com`);
  });
});

describe("appos push", () => {
  it("signs folders with a stable per-folder key", async () => {
    const bodies: Buffer[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        bodies.push(Buffer.concat(chunks));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "installed", appId: "a1", name: "CLI" }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await cli("push", "app", "--url", url, "--token", "t", "--no-build");
      writeFileSync(join(dir, "app/main.js"), "console.log(2)");
      await cli("push", "app", "--url", url, "--token", "t", "--no-build");
    } finally {
      server.close();
    }
    const [a, b] = bodies.map((body) => parseSignedBundle(new Uint8Array(body)));
    expect(a.webBundleId).toMatch(/^did:key:z6Mk/);
    expect(b.webBundleId).toBe(a.webBundleId);
    await verifySignatures(b);
    const keyFiles = readdirSync(join(dir, "keys"));
    expect(keyFiles).toHaveLength(1);
    expect(keyFiles[0]).toMatch(/^app-[0-9a-f]{12}\.pem$/);
    expect(statSync(join(dir, "keys", keyFiles[0])).mode & 0o777).toBe(0o600);
  });
});

describe("manifest appos.did", () => {
  it("sign uses manifest.appos.did and refuses a different --did", async () => {
    mkdirSync(join(dir, "pub"));
    writeFileSync(join(dir, "pub/index.html"), '<!doctype html><link rel="manifest" href="/app.webmanifest"><title>P</title>');
    writeFileSync(join(dir, "pub/app.webmanifest"), JSON.stringify({ id: "/", appos: { did: "did:web:example.com:apps:p" } }));
    await cli("keygen", "k4.key");
    await cli("sign", "pub", "--key", "k4.key", "--no-build");
    const signed = parseSignedBundle(new Uint8Array(readFileSync(join(dir, "pub.swbn"))));
    expect(signed.webBundleId).toBe("did:web:example.com:apps:p");
    expect(manifestDid(signed.bundle)).toBe("did:web:example.com:apps:p");
    await expect(cli("sign", "pub", "--key", "k4.key", "--did", "did:web:example.com:other", "--no-build")).rejects.toThrow(/appos.did/);
  });
});
