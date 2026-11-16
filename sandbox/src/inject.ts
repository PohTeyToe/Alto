// A small script the service worker puts at the top of every HTML document
// it serves. It forwards the app's console output and errors to the appOS
// parent (for the log panel and get_app_logs) and reports the current path,
// so a dev reload can come back to the same page.

/** Runs inside the app's page. Kept free of imports; it is stringified. */
function apposAgent(parents: string[]) {
  if (window.parent === window) return;
  let origin: string | undefined;
  try {
    origin = location.ancestorOrigins?.[0];
  } catch {
    origin = undefined;
  }
  if (!origin || !parents.includes(origin)) return;
  const target = origin;
  const post = (data: unknown) => {
    try {
      window.parent.postMessage(data, target);
    } catch {
      // Unclonable or detached; nothing to do.
    }
  };
  const fmt = (a: unknown): string => {
    if (typeof a === "string") return a;
    if (a instanceof Error) return a.stack || `${a.name}: ${a.message}`;
    try {
      const s = JSON.stringify(a);
      return s === undefined ? String(a) : s;
    } catch {
      return String(a);
    }
  };
  const send = (level: string, args: unknown[]) =>
    post({
      type: "appos:log",
      level,
      text: args.map(fmt).join(" ").slice(0, 4000),
      time: Date.now(),
      path: location.pathname,
    });
  const c = console as unknown as Record<string, (...a: unknown[]) => void>;
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const original = c[level];
    c[level] = function (this: unknown, ...args: unknown[]) {
      send(level, args);
      return original.apply(this, args);
    };
  }
  window.addEventListener(
    "error",
    (e) => {
      const el = e.target as (Element & { src?: string; href?: string }) | null;
      if (el && el !== (window as unknown) && "tagName" in el) {
        send("error", [`Failed to load ${el.src || el.href || el.tagName}`]);
        return;
      }
      const ev = e as ErrorEvent;
      send("error", [
        ev.error ?? `${ev.message} (${ev.filename}:${ev.lineno}:${ev.colno})`,
      ]);
    },
    true,
  );
  window.addEventListener("unhandledrejection", (e) =>
    send("error", ["Unhandled rejection:", e.reason]),
  );
  const where = () =>
    post({
      type: "appos:location",
      path: location.pathname + location.search + location.hash,
    });
  where();
  for (const name of ["pushState", "replaceState"] as const) {
    const original = history[name];
    history[name] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = original.apply(this, args);
      where();
      return result;
    } as History["pushState"];
  }
  window.addEventListener("popstate", where);
  window.addEventListener("hashchange", where);
}

export function agentScript(parents: string[]): string {
  return `<script>(${apposAgent.toString()})(${JSON.stringify(parents)});</script>`;
}

/** Puts `script` first in the document's head, or as early as it can. */
export function injectIntoHtml(html: string, script: string): string {
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  const doc = /<html(\s[^>]*)?>/i.exec(html);
  if (doc) {
    const at = doc.index + doc[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) {
    const at = doctype[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  return script + html;
}
