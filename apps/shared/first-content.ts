import { useEffect, useRef } from "react";
import type { FirstContent } from "../../packages/protocol/src/perf-reports";
import { NO_CHECKED_PARENT, parentOrigin } from "../../packages/sdk/src/page/parent-origin";

/** Tells Alto of the first paint with the content the person opened, once, however long after the frame's own first paint. */
export function useFirstContent(content: FirstContent | undefined) {
  const sent = useRef(false);
  useEffect(() => {
    if (!content || sent.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        sent.current = true;
        performance.mark(`alto:content:${content}`);
        const origin = parentOrigin();
        if (origin && origin !== NO_CHECKED_PARENT) window.parent.postMessage({ type: "alto:content", content }, origin);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [content]);
}
