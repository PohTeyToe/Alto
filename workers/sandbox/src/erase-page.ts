// ERASE_PATH's page (config.ts): erases a page's copy of an app (alto:erase), as the boot page does, without the boot
// page. The service worker never answers this path (sw.ts sends every sandbox path but the boot page and the fonts to
// the network), so a copy whose worker or boot page is broken can still be removed: what it stores lives on this
// origin, and only a page of this origin can erase it.
//   page   -> parent  alto:ready, to any page around it
//   parent -> page    alto:erase { id, key? } its own copy of `id` (the label says whose: erase-copy.ts copyOf)
//   page   -> parent  alto:erase-step { step } as it goes (erase-copy.ts EraseStep), the one the parent names if it
//                      gives up waiting
//   page   -> parent  alto:erased, or alto:error { message, code }
import { SALT_RE } from "../../dashboard/src/lib/swbn/identity";
import { originLabel } from "./config";
import { copyOf, eraseCopy } from "./erase-copy";
import { frameParent } from "./frame-policy";

const label = originLabel(location.hostname);
let busy = false;

addEventListener("message", (event) => {
  if (event.source !== window.parent || busy || (event.data as { type?: unknown } | null)?.type !== "alto:erase") return;
  const origin = event.origin;
  const reply = (data: unknown) => window.parent.postMessage(data, origin);
  const parent = frameParent(origin, window.parent === window.top);
  if ("refused" in parent) return reply({ type: "alto:error", message: parent.refused, code: "refused-parent" });
  const id = (event.data as { id?: unknown }).id;
  const rawKey = (event.data as { key?: unknown }).key;
  const key = typeof rawKey === "string" && SALT_RE.test(rawKey) ? rawKey : undefined;
  busy = true;
  void (async () => {
    if (typeof id !== "string" || !(await copyOf(label, id, origin, key).catch(() => undefined))) {
      throw Object.assign(new Error(`This origin isn't ${origin}'s copy of that app.`), { code: "not-yours" });
    }
    await eraseCopy((step) => reply({ type: "alto:erase-step", step }));
  })().then(
    () => reply({ type: "alto:erased" }),
    (error: unknown) => {
      const code = (error as { code?: unknown } | null)?.code;
      reply({ type: "alto:error", message: error instanceof Error ? error.message : String(error), code: typeof code === "string" ? code : undefined });
    },
  ).finally(() => (busy = false));
});

if (window.parent !== window && label) window.parent.postMessage({ type: "alto:ready" }, "*");
