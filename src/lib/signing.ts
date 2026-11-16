// Local signing for key apps: apps made or installed unsigned on this device.
// Each gets its own Ed25519 key, generated with WebCrypto and stored
// non-extractable in IndexedDB. The app's id is k-<key hash> (dev-<key hash>
// in the dev viewer), so re-signing with the same key keeps its origin and
// its data.
import { KEYS, req, store } from "./db";
import { keyAppId } from "./swbn/identity";
import { signBundle, webCryptoSigner, type Signer } from "./swbn/integrity";
import { keyHash } from "./swbn/keys";

interface StoredKey {
  hash: string;
  privateKey: CryptoKey;
  publicRaw: Uint8Array;
  createdAt: number;
}

/** Makes a new signing key. Returns its hash (the part after k-/dev-). */
export async function createSigningKey(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const hash = await keyHash(publicRaw);
  const record: StoredKey = { hash, privateKey: pair.privateKey, publicRaw, createdAt: Date.now() };
  await req((await store("readwrite", KEYS)).put(record));
  return hash;
}

export async function getSigner(hash: string): Promise<Signer | undefined> {
  const record = (await req((await store("readonly", KEYS)).get(hash))) as StoredKey | undefined;
  return record && webCryptoSigner(record.privateKey, record.publicRaw);
}

export async function hasKey(hash: string): Promise<boolean> {
  return (await req((await store("readonly", KEYS)).count(hash))) > 0;
}

export async function deleteSigningKey(hash: string): Promise<void> {
  await req((await store("readwrite", KEYS)).delete(hash));
}

/** Signs a .wbn (or re-signs a .swbn's contents) as k-<hash> or dev-<hash>. */
export async function signWithKey(
  bytes: Uint8Array,
  hash: string,
  kind: "key" | "dev" = "key",
): Promise<{ bundle: Uint8Array; id: string }> {
  const signer = await getSigner(hash);
  if (!signer) throw new Error("The signing key for this app is not on this device.");
  const id = await keyAppId(signer.key.raw, kind);
  return { bundle: await signBundle(bytes, id, [signer]), id };
}

/** Signs an unsigned bundle with a brand-new key. */
export async function signWithNewKey(
  bytes: Uint8Array,
  kind: "key" | "dev" = "key",
): Promise<{ bundle: Uint8Array; id: string; hash: string }> {
  const hash = await createSigningKey();
  return { ...(await signWithKey(bytes, hash, kind)), hash };
}
