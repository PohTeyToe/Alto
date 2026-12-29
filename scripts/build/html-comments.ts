import type { Plugin } from "vite";

/**
 * `html` without its comments: they are notes for who edits the page, and each one sent is read by nobody. What is
 * inside a script or a style is left as it is (its bytes are what the page's CSP names: workers/dashboard/csp.ts).
 */
export function withoutComments(html: string): string {
  let out = "";
  for (let at = 0; at < html.length; ) {
    const raw = /^<(script|style)\b/i.exec(html.slice(at, at + 8));
    if (raw) {
      const close = html.toLowerCase().indexOf(`</${raw[1]!.toLowerCase()}`, at);
      const end = close < 0 ? html.length : close;
      out += html.slice(at, end);
      at = end;
    } else if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      if (end < 0) throw new Error("html-comments: a comment that doesn't end");
      at = end + 3;
      // The line it stood on alone goes with it.
      const line = out.lastIndexOf("\n") + 1;
      if (!out.slice(line).trim() && html[at] === "\n") out = out.slice(0, line), at++;
    } else out += html[at++];
  }
  return out;
}

/** The pages of a build go out without their comments. Before the plugins that read the page (first-home.ts, pwa.ts). */
export const noHtmlComments: Plugin = { name: "alto-no-html-comments", apply: "build", transformIndexHtml: { order: "post", handler: (html) => withoutComments(html) } };
