// A trace as tracehub.aui.dev shows it: TraceHub's own page (its views, styles and script, upstream/) rendered to
// HTML and shown in a frame of its own. The frame is sandboxed without this origin: what a message holds never runs
// beside the app, and its policy lets in only the page's own style and script, data: fonts and https pictures.
import { createElement } from "react";
import type { TraceDocument } from "../upstream/src/protocol/pages";
import { renderHtml } from "../upstream/tracehub/src/web/render";
import { CSS } from "../upstream/tracehub/src/web/styles";
import { PAGE_SCRIPT, TracePage } from "../upstream/tracehub/src/web/views";
import sans from "../upstream/tracehub/public/fonts/public-sans.woff2?inline";
import mono from "../upstream/tracehub/public/fonts/jetbrains-mono.woff2?inline";
import type { Person } from "./api";

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src https: data:";

/**
 * The page of one trace. Its uploaders are appOS people, not GitHub accounts: where TraceHub's page links a GitHub
 * login to its profile and picture, it shows the person's name and appOS picture instead.
 */
export function tracePageHtml(owner: string, repo: string, doc: TraceDocument, people: Person[]): string {
  const body = renderHtml(createElement(TracePage, { owner, repo, traceId: doc.traceId, doc }));
  const page = new DOMParser().parseFromString(`<main>${body}</main>`, "text/html");
  const byId = new Map(people.map((p) => [p.id, p]));
  for (const u of doc.sessions.map((s) => s.uploader)) {
    const person = byId.get(u.id);
    const github = `https://github.com/${encodeURIComponent(u.login)}`;
    for (const img of page.querySelectorAll<HTMLImageElement>(`img[src^="${github}.png"]`)) {
      if (person?.image) img.src = person.image;
      else img.remove();
    }
    for (const a of page.querySelectorAll<HTMLAnchorElement>(`a[href="${github}"]`)) {
      const span = page.createElement("span");
      span.className = a.className;
      span.append(...a.childNodes);
      for (const t of span.childNodes) if (t.nodeType === Node.TEXT_NODE && t.textContent === u.login) t.textContent = person?.name ?? u.name;
      a.replaceWith(span);
    }
    // Anywhere else the login is text (a rail's facts), the name.
    const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent === u.login) n.textContent = person?.name ?? u.name;
  }
  // Links out open in a tab of their own; links inside (the rail, the outline) stay in the page.
  for (const a of page.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')) {
    a.target = "_blank";
    a.rel = "noreferrer";
  }
  const css = CSS.replace("/fonts/public-sans.woff2", sans).replace("/fonts/jetbrains-mono.woff2", mono);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${page.body.innerHTML}<script>${PAGE_SCRIPT}</script></body></html>`;
}
