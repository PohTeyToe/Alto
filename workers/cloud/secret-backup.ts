// Here for one deploy, and then gone: hands the secret that seals (ai-keys.ts) to its owner, for their password manager.
// Cloudflare shows a Worker's secret to nobody but the Worker. scripts/backup-secret.mjs calls this over a remote service
// binding, which takes Cloudflare credentials that may edit this Worker; no Worker binds it, so no request, app, file
// owner or agent on a file has a path here. The secret leaves encrypted to a key that exists only in that script's
// memory. Each call is logged with that key's hash, which the script prints, so a second caller shows.
import { WorkerEntrypoint } from "cloudflare:workers";
import { hex } from "../dashboard/src/lib/swbn/digest";
import { b64 } from "./b64";
import { log, type Env } from "./worker";

/** It answers until this moment only: 90 minutes from its landing. */
const UNTIL = 1798129298000;

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

export class SecretBackup extends WorkerEntrypoint<Env> {
  /** `to`: an RSA-OAEP public key (SPKI, base64). The secret encrypted to it, and the secret's SHA-256 to check a copy by. */
  async take(to: string): Promise<{ box: string; hash: string }> {
    if (Date.now() > UNTIL) throw new Error("The backup is closed.");
    const secret = this.env.APPOS_AI_KEYS_SECRET;
    if (!secret) throw new Error("APPOS_AI_KEYS_SECRET is not set.");
    const spki = Uint8Array.from(atob(to), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("spki", spki, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const plain = new TextEncoder().encode(secret);
    const box = b64(new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, plain)));
    log("secret-backup", { to: (await sha256(spki)).slice(0, 16) });
    // 32 random bytes: their hash tells nothing of them.
    return { box, hash: await sha256(plain) };
  }
}
