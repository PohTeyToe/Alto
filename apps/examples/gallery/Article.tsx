// Markdown is rendered at build time from files in this repo. The two readers share this
// interactive example. Explore also decorates code blocks and headings with its controls.
import { lazy, Suspense, useMemo, type ReactNode } from "react";

const FileFormat = lazy(() => import("./FileFormat"));

export function ArticleBody({ html, enhance }: { html: string; enhance?: (element: Element, key: number) => ReactNode }) {
  return useMemo(() => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return Array.from(template.content.children, (el, i) => {
      if (el.hasAttribute("data-bundle-example")) {
        return (
          <Suspense key={i} fallback={<div className="wbn-pending">Reading hello.wbn…</div>}>
            <FileFormat />
          </Suspense>
        );
      }
      return enhance?.(el, i) ?? <div className="doc-block" key={i} dangerouslySetInnerHTML={{ __html: el.outerHTML }} />;
    });
  }, [html, enhance]);
}
