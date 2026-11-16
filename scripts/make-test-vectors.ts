// Writes known-answer vectors for the swbn unit tests, made with wbn-sign
// (the reference signer from WICG/webpackage). Run once; the output is
// committed in tests/fixtures/swbn-vectors.json.
//   node scripts/make-test-vectors.ts
import crypto from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BundleBuilder } from "wbn";
import { NodeCryptoSigningStrategy, SignedWebBundle } from "wbn-sign";

const ED_SEED = Buffer.alloc(32, 7);
// PKCS#8 prefix for a raw Ed25519 seed.
const edKey = crypto.createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), ED_SEED]),
  format: "der",
  type: "pkcs8",
});
const ecKey = crypto.createPrivateKey({
  key: {
    kty: "EC",
    crv: "P-256",
    d: Buffer.alloc(32, 9).toString("base64url"),
    // Public part derived below.
    ...(() => {
      const ecdh = crypto.createECDH("prime256v1");
      ecdh.setPrivateKey(Buffer.alloc(32, 9));
      const pub = ecdh.getPublicKey();
      return { x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") };
    })(),
  },
  format: "jwk",
});

const b = new BundleBuilder("b2");
b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, "<!doctype html><title>Vector</title>hi");
b.setPrimaryURL("/");
const wbn = b.createBundle();

async function sign(id: string, keys: crypto.KeyObject[]) {
  const signed = await SignedWebBundle.fromWebBundle(
    wbn,
    keys.map((k) => new NodeCryptoSigningStrategy(k)),
    { webBundleId: id },
  );
  return Buffer.from(signed.getSignedWebBundleBytes()).toString("base64");
}

const rawEd = crypto.createPublicKey(edKey).export({ format: "jwk" }).x!;
const ecdh = crypto.createECDH("prime256v1");
ecdh.setPrivateKey(Buffer.alloc(32, 9));
const rawEc = Buffer.from(ecdh.getPublicKey(null, "compressed")).toString("base64url");

const vectors = {
  generator: "wbn-sign 0.3.3",
  wbn: Buffer.from(wbn).toString("base64"),
  ed25519Seed: ED_SEED.toString("hex"),
  ed25519PublicKey: `ed25519:${rawEd}`,
  ecdsaP256PublicKey: `ecdsa-p256:${rawEc}`,
  ed25519Domain: { id: "todo.example.com", swbn: await sign("todo.example.com", [edKey]) },
  ecdsaDomain: { id: "todo.example.com", swbn: await sign("todo.example.com", [ecKey]) },
  bothKeys: { id: "todo.example.com", swbn: await sign("todo.example.com", [edKey, ecKey]) },
};
const out = resolve(import.meta.dirname, "../tests/fixtures/swbn-vectors.json");
writeFileSync(out, JSON.stringify(vectors, null, 2) + "\n");
console.log(`wrote ${out}`);
