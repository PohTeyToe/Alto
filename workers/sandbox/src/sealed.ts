// A sealed copy (config.ts sealedHost): an app that reaches its own address and the page around it, and no server. A site asks for
// one with unstable_network: "none" (packages/shell/src/embed.ts). Its host name alone says so, to the sandbox's server
// (worker.ts) and to the service worker (sw.ts): both put `seal` on every answer they give there. Nothing stored decides it, since the app can
// write everything its origin stores.
//
// What holds it is the browser: `Connection-Allowlist` (https://wicg.github.io/connection-allowlists/) lets no fetch, navigation, worker, WebRTC,
// WebTransport or name lookup of the answer's page leave for another origin. A page of the address without the header would be a way out, as a page of the same origin
// can use its window: so no page there frames one (frame-src) or opens one (sandbox, without allow-popups). Cloudflare answers some paths of every
// address itself (/cdn-cgi/), without our headers. And no two open copies share an address (packages/shell/src/sealed.ts): one
// could send its own frame to such a page and the other use it.
//
// A browser that doesn't know the header lets everything through, so the boot page runs nothing before it has seen the
// browser hold it (`held`).
import { KEEP_LABEL, SEALED_FLAGS, WARM_PATH, originSuffix } from "./config.ts";

/** What a bundle's own headers may not say there: the browser itself connects for them, or they would loosen the seal. */
const DROPPED = ["connection-allowlist", "connection-allowlist-report-only", "link", "nel", "refresh", "report-to", "reporting-endpoints", "service-worker-allowed", "speculation-rules"];

/** `headers` of an answer on a sealed address: the bundle's or the sandbox's own, with the seal over them. */
export function seal(headers: Headers, own = false): Headers {
  if (!own) for (const name of DROPPED) headers.delete(name);
  headers.set("Connection-Allowlist", "(response-origin)");
  // A policy beside the answer's own: each holds.
  headers.append("Content-Security-Policy", `frame-src blob: data:; object-src 'none'; sandbox ${SEALED_FLAGS}`);
  headers.set("X-DNS-Prefetch-Control", "off");
  return headers;
}

/** An address of the sandbox's on another origin, which answers any page: what a sealed page must not reach. */
export const elsewhere = (at: { protocol: string; hostname: string; port: string }) =>
  `${at.protocol}//${KEEP_LABEL}.${originSuffix(at.hostname)}${at.port ? `:${at.port}` : ""}${WARM_PATH}`;

/** The worker the boot page asks the same of (api.ts answers it at PROBE_PATH). */
export const PROBE = `onmessage=(e)=>fetch(e.data,{mode:"no-cors",cache:"no-store"}).then(()=>postMessage("out"),()=>postMessage("held"))`;

const HELD_MS = 3000;
const within = <T>(promise: Promise<T>) => Promise.race([promise, new Promise<undefined>((r) => setTimeout(r, HELD_MS))]);

/** Whether a request from here to `url` is stopped. One that fails for another reason (no network) looks the same. */
export const stopped = (url: string) =>
  within(
    fetch(url, { mode: "no-cors", cache: "no-store" }).then(
      () => false,
      () => true,
    ),
  ).then((held) => held === true);

/** The browser's own word: refusing a WebRTC connection, it reports the list it enforces, at once and without a network. */
function reported(): Promise<boolean | undefined> {
  type Report = { body?: { connection?: unknown; disposition?: unknown; allowlist?: unknown } };
  const Observer = (globalThis as { ReportingObserver?: new (cb: (reports: Report[]) => void, o: object) => { observe(): void; disconnect(): void } }).ReportingObserver;
  if (!Observer || typeof RTCPeerConnection !== "function") return Promise.resolve(false);
  return within(
    new Promise<boolean>((resolve) => {
      const observer = new Observer(
        (reports) => {
          for (const { body } of reports) {
            const list = body?.allowlist;
            if (body?.connection !== "webrtc" || body.disposition !== "enforce") continue;
            observer.disconnect();
            resolve(Array.isArray(list) && list.length === 1 && list[0] === location.origin);
            return;
          }
        },
        { types: ["connection-allowlist"], buffered: true },
      );
      observer.observe();
      try {
        new RTCPeerConnection().close();
      } catch {
        // Refused so: the report says by what.
      }
    }),
  );
}

/** Whether this browser holds this page to its address: it says so, and neither the page nor a worker of its gets out. */
export async function held(probePath: string): Promise<boolean> {
  const url = elsewhere(location);
  const worker = new Worker(probePath);
  try {
    const byWorker = new Promise<boolean>((resolve) => {
      worker.onmessage = (e) => resolve(e.data === "held");
      worker.onerror = () => resolve(false);
      worker.postMessage(url);
    });
    // Each has to say yes; the first that doesn't settles it.
    const asked = [reported(), stopped(url), within(byWorker)].map((ok) => ok.then((yes) => (yes === true ? true : Promise.reject(new Error("not held")))));
    return await Promise.all(asked).then(() => true, () => false);
  } finally {
    worker.terminate();
  }
}
