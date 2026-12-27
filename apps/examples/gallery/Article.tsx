// Markdown is rendered at build time from files in this repo. The two readers share this
// interactive example. Explore also decorates code blocks and headings with its controls.
import { lazy, Suspense, useMemo, type ReactNode } from "react";
import { ErrorBoundary } from "../../../workers/dashboard/src/components/ErrorBoundary.tsx";

import { Tour } from "./Tour";

const FileFormat = lazy(() => import("./FileFormat"));

export function ArticleBody({ html, enhance }: { html: string; enhance?: (element: Element, key: number) => ReactNode }) {
  return useMemo(() => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return Array.from(template.content.children, (el, i) => {
      const screen = el.querySelector<HTMLImageElement>(":scope > img[data-tour]:only-child");
      if (screen) return <Tour key={screen.dataset.tour + ":" + i} screen={screen} />;
      if (el.hasAttribute("data-bundle-example")) {
        return (
          <ErrorBoundary
            key={i}
            fallback={() => (
              <div className="wbn-pending" role="alert">
                This example didn’t open. <button onClick={() => location.reload()}>Reload</button>
              </div>
            )}
          >
            <Suspense fallback={<div className="wbn-pending">Reading hello.wbn…</div>}>
              <FileFormat />
            </Suspense>
          </ErrorBoundary>
        );
      }
      return enhance?.(el, i) ?? <div className="doc-block" key={i} dangerouslySetInnerHTML={{ __html: el.outerHTML }} />;
    });
  }, [html, enhance]);
}
