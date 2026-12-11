// An appOS app that hosts another app (nested.spec.ts), built into the app's page by nested-apps.ts. What it does
// comes from window.nested, set by the page before this runs:
//   { src }                     <AppOSApp src> of a signed bundle (base64), with no services and AI denied, so any
//                               answer the app gets came from further up
//   { raw: { origin, path?, bundle? } }   no appos-host: frames `origin` itself (the boot page, or `path` on it) and
//                               sends it `bundle` (base64) on appos:ready, as a hosting app that picks the origin would
// It shows what the frame said (#said) and any error (#err).
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { AppOSApp } from "../../../packages/appos-host/src/react";

type Config = { src?: string; sandbox: string; raw?: { origin: string; path?: string; bundle?: string } };
const config = (window as unknown as { nested: Config }).nested;
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const said = document.getElementById("said")!;
const err = document.getElementById("err")!;
const root = document.getElementById("root")!;

if (config.raw) {
  const { origin, path, bundle } = config.raw;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-downloads");
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return;
    const d = e.data as { type?: string; message?: string };
    said.textContent += `${d.type} `;
    if (d.type === "appos:ready" && bundle) {
      const copy = bytes(bundle).buffer;
      frame.contentWindow!.postMessage({ type: "appos:load", bundle: copy, hash: "raw", ack: true }, origin, [copy]);
    }
    if (d.type === "appos:loaded") frame.contentWindow!.postMessage({ type: "appos:loaded:reply" }, origin);
    if (d.type === "appos:error") err.textContent = d.message ?? "";
  });
  frame.src = `${origin}${path ?? "/__appos/boot.html"}`;
  root.append(frame);
} else {
  createRoot(root).render(
    createElement(AppOSApp, {
      src: bytes(config.src!),
      sandbox: config.sandbox,
      // The hosting app's own answer: nested, appos-host asks up instead of using it.
      permissions: { ai: "denied" },
      onError: (e) => (err.textContent = e.message),
      style: { height: 400 },
    }),
  );
}
