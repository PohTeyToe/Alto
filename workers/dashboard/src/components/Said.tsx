import { useEffect, useMemo, useState } from "react";
import { Toasts, type Toast } from "alto-ui/kit/toasts";
import { SAY } from "../lib/say";

/** What the shell says (lib/say.ts), one at a time, at the top of the page. */
export function Said() {
  const [message, setMessage] = useState<Toast | null>(null);
  useEffect(() => {
    let last = 0;
    const onSay = (e: Event) => setMessage({ id: ++last, ...(e as CustomEvent<{ text: string; problem: boolean }>).detail });
    window.addEventListener(SAY, onSay);
    return () => window.removeEventListener(SAY, onSay);
  }, []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.problem ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [message]);
  // One list for one message: Toasts takes a new list as a change.
  const toasts = useMemo(() => (message ? [message] : []), [message]);
  return <Toasts toasts={toasts} top="calc(var(--header-h) + 8px)" onClose={() => setMessage(null)} />;
}
