// @vitest-environment happy-dom
// appos.install(bundle) (src/lib/app-install.ts): what appOS's prompt says about a bundle an app hands it, read before
// anything installs; only signed bundles; nothing installs until the person says so.
import { describe, expect, it, vi } from "vitest";
import { packFiles } from "../../src/lib/pack";
import { signBundle, webCryptoSigner } from "../../src/lib/swbn/integrity";

const installed: { bytes: ArrayBuffer; source: unknown }[] = [];
vi.mock("../../src/lib/apps", () => ({
  installBundle: async (bytes: ArrayBuffer, source: unknown) => {
    installed.push({ bytes, source });
    return { id: "app-1", name: "Tic-tac-toe", bundleId: "did:key:zApp" };
  },
}));
const { MAX_INSTALL_BYTES, answerInstallPrompt, currentInstallPrompt, describeBundle, requestInstall } = await import("../../src/lib/app-install");

const DID = "did:key:z6MktfJVjN5zNWygy5ns8djv4CrD9w8he7xNnoXdZKo9uzHz";
const wbn = (appos: object) =>
  packFiles([
    { path: "/index.html", body: '<!doctype html><link rel="manifest" href="/manifest.json"><title>T</title>' },
    { path: "/manifest.json", body: JSON.stringify({ name: "Tic-tac-toe", appos }) },
  ]);
async function signed(appos: object): Promise<ArrayBuffer> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const bytes = await signBundle(wbn(appos), DID, [webCryptoSigner(pair.privateKey, raw)]);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
const asker = { name: "Bakeoff", key: "bakeoff", icon: undefined };

describe("appos.install", () => {
  it("reads a signed bundle's name, DID and network for the prompt, and refuses anything else", async () => {
    expect(describeBundle(await signed({ network: "none" }))).toEqual({ name: "Tic-tac-toe", did: DID, network: "none" });
    expect(describeBundle(await signed({})).network).toBe("none");
    expect(describeBundle(await signed({ network: ["api.example.com"] })).network).toBe("some");
    const unsigned = wbn({});
    expect(() => describeBundle(unsigned.buffer.slice(unsigned.byteOffset, unsigned.byteOffset + unsigned.byteLength))).toThrow("Only signed bundles");
    expect(() => describeBundle("https://example.com/app.swbn")).toThrow("ArrayBuffer");
    expect(() => describeBundle(new ArrayBuffer(MAX_INSTALL_BYTES + 1))).toThrow("32 MB");
    expect(() => describeBundle(new ArrayBuffer(100))).toThrow();
  });

  it("installs only once the person says so in appOS's prompt", async () => {
    const declined = requestInstall(asker, await signed({ network: "none" }));
    const asked = currentInstallPrompt()!;
    expect(asked).toMatchObject({ appName: "Bakeoff", name: "Tic-tac-toe", did: DID, network: "none" });
    answerInstallPrompt(asked.id, false);
    await expect(declined).rejects.toMatchObject({ code: "declined" });
    expect(installed).toEqual([]);

    const yes = requestInstall(asker, await signed({ network: "none" }));
    answerInstallPrompt(currentInstallPrompt()!.id, true);
    expect((await yes).name).toBe("Tic-tac-toe");
    expect(installed.map((i) => i.source)).toEqual([{ kind: "file", value: "Tic-tac-toe.swbn" }]);
    expect(currentInstallPrompt()).toBeUndefined();
  });
});
