// Signed test apps for nested.spec.ts: a probe that counts its runs in its own localStorage and asks for AI, and
// hosting apps whose page runs nested/host.ts, built once with Vite and inlined, so the page loads nothing from
// elsewhere.
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, type Rolldown } from "vite";
import { BundleBuilder } from "wbn";
import { didKeyFor } from "../../../src/lib/swbn/identity";
import { signBundle, webCryptoSigner } from "../../../src/lib/swbn/integrity";

/** Each page: how many times it ran on this origin before (#runs), its origin (#origin), then one more run. */
const COUNT = `<output id="runs"></output> <output id="origin"></output>
<script>
const runs = Number(localStorage.getItem("runs") ?? 0);
document.getElementById("runs").textContent = String(runs);
document.getElementById("origin").textContent = location.origin;
localStorage.setItem("runs", String(runs + 1));
</script>`;

const PROBE = `<!doctype html><html><head><meta charset="utf-8"><title>Leaf</title></head><body>${COUNT}
<button id="ask">Ask</button><pre id="out"></pre><output id="ancestors"></output>
<script>
// What the browser shows the app of the pages around it, whatever appOS does.
document.getElementById("ancestors").textContent = location.ancestorOrigins ? JSON.stringify([...location.ancestorOrigins]) : "none";
document.getElementById("ask").onclick = () => {
  const out = document.getElementById("out");
  out.textContent = "";
  const ch = new MessageChannel();
  ch.port1.onmessage = (e) => {
    const d = e.data;
    if (d.part && d.part.type === "text-delta") out.textContent += d.part.delta;
    else if (d.error) out.textContent = d.error.code + ": " + d.error.message;
  };
  ch.port1.start();
  window.parent.postMessage({ type: "appos:ai" }, "*", [ch.port2]);
  ch.port1.postMessage({ op: "stream", model: "probe-model", options: { prompt: [{ role: "user", content: [{ type: "text", text: "ping" }] }] } });
};
</script></body></html>`;

let script: Promise<string> | undefined;
/** nested/host.ts and what it imports, as one module. */
function hostScript(): Promise<string> {
  script ??= build({
    configFile: false,
    logLevel: "silent",
    plugins: [react()],
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: false,
      lib: { entry: resolve(import.meta.dirname, "host.ts"), formats: ["es"], fileName: "host" },
      rollupOptions: { output: { codeSplitting: false } },
    },
  }).then((out) => {
    const chunk = (Array.isArray(out) ? out[0] : (out as Rolldown.RolldownOutput)).output[0];
    return (chunk as { code: string }).code;
  });
  return script;
}

export type App = { did: string; bytes: Uint8Array };

async function sign(html: string): Promise<App> {
  const b = new BundleBuilder("b2");
  b.addExchange("/", 200, { "content-type": "text/html; charset=utf-8" }, html);
  b.setPrimaryURL("/");
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const did = didKeyFor(raw);
  return { did, bytes: await signBundle(b.createBundle(), did, [webCryptoSigner(pair.privateKey, raw)]) };
}

/** The leaf app: counts its runs, asks for AI. */
export const leafApp = () => sign(PROBE);

/** A hosting app: <AppOSApp> of `inner`, or (raw) a frame of an origin it picks itself, sent `bundle`. */
export async function hostApp(
  sandbox: string,
  what: { inner: App } | { raw: { origin: string; path?: string; bundle?: App } },
): Promise<App> {
  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  const config =
    "inner" in what
      ? { sandbox, src: b64(what.inner.bytes) }
      : { sandbox, raw: { origin: what.raw.origin, path: what.raw.path, bundle: what.raw.bundle && b64(what.raw.bundle.bytes) } };
  const code = (await hostScript()).replace(/<\/script/gi, "<\\/script");
  return sign(`<!doctype html><html><head><meta charset="utf-8"><title>Host</title></head><body>${COUNT}
<output id="said"></output><output id="err"></output><div id="root"></div>
<script>window.nested = ${JSON.stringify(config)};</script>
<script type="module">${code}</script></body></html>`);
}
