import { useEffect, useRef } from "react";
import type { FirstContent } from "../../packages/protocol/src/perf-reports";

/** The first paint with the content the person opened, independent of the frame's own first paint. */
export function useFirstContent(content: FirstContent | undefined) {
  const sent = useRef(false);
  useEffect(() => {
    if (!content || sent.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        sent.current = true;
        performance.mark(`alto:content:${content}`);
        const origin = (window as unknown as Record<string, unknown>)["alto:parent"];
        if (window.parent !== window && typeof origin === "string") window.parent.postMessage({ type: "alto:content", content }, origin);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [content]);
}
