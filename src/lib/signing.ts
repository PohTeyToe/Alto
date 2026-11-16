// Local signing for apps made on this device. Each app gets its own Ed25519
// key, generated with WebCrypto and stored non-extractable in IndexedDB. The
// app's identity is that key's did:key, so re-signing with the same key
// keeps its origin and its data.
import { KEYS, req, store } from "./db";
import { didKeyFor } from "./swbn/identity";
import { signBundle, webCryptoSigner, type Signer } from "./swbn/integrity";

interface StoredKey {
  did: string;
  privateKey: CryptoKey;
  publicRaw: Uint8Array;
  createdAt: number;
}

/** Makes a new signing key. Returns its did:key. */
export async function createSigningKey(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const did = didKeyFor(publicRaw);
  const record: StoredKey = { did, privateKey: pair.privateKey, publicRaw, createdAt: Date.now() };
  await req((await store("readwrite", KEYS)).put(record));
  return did;
}

export async function getSigner(did: string): Promise<Signer | undefined> {
  const record = (await req((await store("readonly", KEYS)).get(did))) as StoredKey | undefined;
  return record && webCryptoSigner(record.privateKey, record.publicRaw);
}

/** True if this device holds the private key of a did:key. */
export async function hasKey(did: string): Promise<boolean> {
  return (await req((await store("readonly", KEYS)).count(did))) > 0;
}

/** Signs a .wbn (or re-signs a .swbn's contents) as the key's did:key. */
export async function signWithKey(bytes: Uint8Array, did: string): Promise<Uint8Array> {
  const signer = await getSigner(did);
  if (!signer) throw new Error("The signing key for this app is not on this device.");
  return signBundle(bytes, did, [signer]);
}

/** Signs an unsigned bundle with a brand-new key. */
export async function signWithNewKey(bytes: Uint8Array): Promise<{ bundle: Uint8Array; did: string }> {
  const did = await createSigningKey();
  return { bundle: await signWithKey(bytes, did), did };
}
