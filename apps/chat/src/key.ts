// Whether Alto's assistant still needs an AI key of the person's, which it answers with. Alto tells Chat alone, yes or no, with a
// message that the SDK doesn't have (workers/dashboard/src/runtime/sandbox/messages/watches.ts alto:ai-key): once asked, now and
// each time it changes. The key itself is typed in Alto's own window and never comes here.
import { useEffect, useState } from "react";

/** Where Anthropic makes one. */
export const KEYS_PAGE = "https://platform.claude.com/settings/keys";

/** Undefined until Alto says so, and in an Alto from before it did. */
export function useKeyNeeded(): boolean | undefined {
  const [needed, setNeeded] = useState<boolean>();
  useEffect(() => {
    if (window.parent === window) return;
    const hear = (e: MessageEvent) => {
      if (e.source === window.parent && e.data?.type === "alto:ai-key" && typeof e.data.needed === "boolean") setNeeded(e.data.needed);
    };
    addEventListener("message", hear);
    window.parent.postMessage({ type: "alto:ai-key" }, "*");
    return () => removeEventListener("message", hear);
  }, []);
  return needed;
}

/** Alto asks for one, right at the person's press that sends a message: whether one is there now. */
export const askForKey = () =>
  new Promise<boolean>((there) => {
    const hear = (e: MessageEvent) => {
      if (e.source !== window.parent || e.data?.type !== "alto:ai-key" || typeof e.data.needed !== "boolean") return;
      removeEventListener("message", hear);
      there(!e.data.needed);
    };
    addEventListener("message", hear);
    window.parent.postMessage({ type: "alto:ai-key", ask: true }, "*");
  });

/** Alto's own window to add one, right at the person's press. */
export const addKey = () => window.parent.postMessage({ type: "alto:ai-key", add: true }, "*");
