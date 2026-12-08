// @vitest-environment happy-dom
// appos.install(bundle) (src/lib/app-install.ts): what appOS's prompt says about a bundle an app hands it, read before
// anything installs; only signed bundles; nothing installs until the person says so. A bundle of an installed app is an
// update, and only a newer release is one; for one that isn't, the asking app hears what a no gives. The apps are installed for real, on fake-indexeddb.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installBundle, listApps, resetMigration } from "../../src/lib/apps";
import { MAX_INSTALL_BYTES, answerInstallPrompt, currentInstallPrompt, describeBundle, requestInstall } from "../../src/lib/app-install";
import { type CloudError } from "../../src/lib/cloud";
import { resetDb } from "../../src/lib/db";
import { packFiles } from "../../src/lib/pack";
import { signBundle, webCryptoSigner } from "../../src/lib/swbn/integrity";

const DID = "did:key:z6MktfJVjN5zNWygy5ns8djv4CrD9w8he7xNnoXdZKo9uzHz";
const wbn = (appos: object, release: { version?: string; build?: number } = {}) =>
  packFiles([
    { path: "/index.html", body: '<!doctype html><link rel="manifest" href="/manifest.json"><title>T</title>' },
    {
      path: "/manifest.json",
      body: JSON.stringify({ name: "Tic-tac-toe", version: release.version, appos: { ...appos, ...(release.build ? { build: release.build } : {}) } }),
    },
  ]);
async function signed(appos: object, release?: { version?: string; build?: number }): Promise<ArrayBuffer> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const bytes = await signBundle(wbn(appos, release), DID, [webCryptoSigner(pair.privateKey, raw)]);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
const build = (n: number) => signed({ network: "none" }, { version: `1.${n}`, build: n });
const asker = { name: "Bakeoff", key: "bakeoff", icon: undefined };

/** The prompt requestInstall shows, answered `yes`, and what requestInstall did. */
async function ask(bytes: ArrayBuffer, yes: boolean) {
  const done = requestInstall(asker, bytes);
  await expect.poll(() => currentInstallPrompt()).toBeDefined();
  const prompt = currentInstallPrompt()!;
  answerInstallPrompt(prompt.id, yes);
  return { prompt, done };
}

/** requestInstall as far as appOS's prompt, left unanswered; settled() says whether the asking app has heard yet. */
async function shown(bytes: ArrayBuffer) {
  let settled = false;
  const done = requestInstall(asker, bytes);
  done.then(
    () => (settled = true),
    () => (settled = true),
  );
  await expect.poll(() => currentInstallPrompt()).toBeDefined();
  // Let anything already queued run: nothing may answer before the person does.
  await new Promise((r) => setTimeout(r, 20));
  return { prompt: currentInstallPrompt()!, done, settled: () => settled };
}

beforeEach(() => {
  indexedDB = new IDBFactory();
  resetDb();
  resetMigration();
});

describe("appos.install", () => {
  it("reads a signed bundle's name, DID and network for the prompt, and refuses anything else", async () => {
    expect(await describeBundle(await signed({ network: "none" }))).toEqual({ name: "Tic-tac-toe", did: DID, network: "none" });
    expect((await describeBundle(await signed({}))).network).toBe("none");
    expect((await describeBundle(await signed({ network: ["api.example.com"] }))).network).toBe("some");
    const unsigned = wbn({});
    await expect(describeBundle(unsigned.buffer.slice(unsigned.byteOffset, unsigned.byteOffset + unsigned.byteLength))).rejects.toThrow("Only signed bundles");
    await expect(describeBundle("https://example.com/app.swbn")).rejects.toThrow("ArrayBuffer");
    await expect(describeBundle(new ArrayBuffer(MAX_INSTALL_BYTES + 1))).rejects.toThrow("32 MB");
    await expect(describeBundle(new ArrayBuffer(100))).rejects.toMatchObject({ code: "unsigned" });
  });

  it("installs only once the person says so in appOS's prompt", async () => {
    const declined = await ask(await signed({ network: "none" }), false);
    expect(declined.prompt).toMatchObject({ appName: "Bakeoff", name: "Tic-tac-toe", did: DID, network: "none" });
    expect(declined.prompt.installed).toBeUndefined();
    await expect(declined.done).rejects.toMatchObject({ code: "declined", message: "Tic-tac-toe wasn't installed." });
    expect(await listApps()).toEqual([]);

    const yes = await ask(await signed({ network: "none" }), true);
    expect((await yes.done).name).toBe("Tic-tac-toe");
    expect((await listApps()).map((a) => [a.bundleId, a.source])).toEqual([[DID, { kind: "file", value: "Tic-tac-toe.swbn" }]]);
    expect(currentInstallPrompt()).toBeUndefined();
  });

  it("offers a newer release of an installed app as an update", async () => {
    const { id } = await (await ask(await build(4), true)).done;
    const declined = await ask(await build(5), false);
    expect(declined.prompt.installed).toEqual({ name: "Tic-tac-toe", from: "1.4 (4)", to: "1.5 (5)", kind: "update" });
    await expect(declined.done).rejects.toMatchObject({ code: "declined", message: "Tic-tac-toe wasn't installed." });
    expect((await listApps()).map((a) => a.build)).toEqual([4]);

    const updated = await ask(await build(5), true);
    expect(await updated.done).toMatchObject({ id, build: 5, version: "1.5" });
    expect((await listApps()).map((a) => [a.id, a.build])).toEqual([[id, 5]]);
  });

  // The asking app may hold another app's signed builds: what it hears must not say whether that app is installed, or
  // on which release.
  it("tells the person when a release isn't newer, and the asking app hears only what a no gives, once they close it", async () => {
    await (await ask(await build(4), true)).done;
    const heard: unknown[] = [];
    for (const [n, kind] of [[3, "current"], [4, "current"], [5, "update"]] as const) {
      const pending = await shown(await build(n));
      expect(pending.prompt.installed).toMatchObject({ kind, from: "1.4 (4)", to: `1.${n} (${n})` });
      // Nothing comes back before the person answers, whatever the release.
      expect(pending.settled()).toBe(false);
      answerInstallPrompt(pending.prompt.id, false);
      const error = (await pending.done.catch((e: unknown) => e)) as CloudError;
      heard.push({ code: error.code, message: error.message, details: error.details });
    }
    expect(heard).toEqual(Array(3).fill({ code: "declined", message: "Tic-tac-toe wasn't installed.", details: {} }));
    // Even a yes on the notice installs nothing.
    const yes = await shown(await build(3));
    answerInstallPrompt(yes.prompt.id, true);
    await expect(yes.done).rejects.toMatchObject({ code: "declined", message: "Tic-tac-toe wasn't installed." });
    expect((await listApps()).map((a) => a.build)).toEqual([4]);
  });

  // The asking frame sees the prompt open, so the work before it is the same whether the app is installed or not.
  it("hashes the bundle before reading the installed apps, whether or not its app is installed", async () => {
    for (const installed of [false, true]) {
      if (installed) await (await ask(await build(4), true)).done;
      const bytes = await build(5);
      // The hash (sha256Hex's digest) and the read of the installed apps (listApps' IndexedDB transaction).
      const digest = vi.spyOn(crypto.subtle, "digest");
      const read = vi.spyOn(IDBDatabase.prototype, "transaction");
      const what = await describeBundle(bytes);
      expect(what.installed?.kind).toBe(installed ? "update" : undefined);
      expect(digest.mock.calls).toEqual([["SHA-256", bytes]]);
      expect(read).toHaveBeenCalled();
      expect(digest.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
      digest.mockRestore();
      read.mockRestore();
    }
  });

  it("only opens an installed app when handed the very bundle it runs (Play pressed again)", async () => {
    const bytes = await build(4);
    const { id, hash } = await (await ask(bytes, true)).done;
    const again = await ask(bytes, true);
    expect(again.prompt.installed).toEqual({ name: "Tic-tac-toe", from: "1.4 (4)", to: "1.4 (4)", kind: "open" });
    expect(await again.done).toMatchObject({ id, hash });
  });
});

describe("a dropped or pushed bundle of an installed app (installBundle)", () => {
  it("replaces it with the same release or a newer one, and refuses an older one, which its sandbox would refuse to run", async () => {
    const { id } = await installBundle(await build(4), { kind: "file", value: "t4.swbn" });
    await expect(installBundle(await build(3), { kind: "file", value: "t3.swbn" })).rejects.toThrow(
      "This is Tic-tac-toe 1.3 (3), older than 1.4 (4), which is installed. Downgrades are refused.",
    );
    expect((await listApps()).map((a) => [a.id, a.build, a.source?.value])).toEqual([[id, 4, "t4.swbn"]]);
    await installBundle(await build(4), { kind: "file", value: "t4-again.swbn" });
    await installBundle(await build(6), { kind: "file", value: "t6.swbn" });
    expect((await listApps()).map((a) => [a.id, a.build, a.source?.value])).toEqual([[id, 6, "t6.swbn"]]);
  });
});
