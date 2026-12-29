// A field of the shell's for a key or another secret. After a press in an app's page a browser lets that page take the
// keyboard back whenever it likes (user activation), from the shell's own fields too, and the person's next keys would be
// the app's to read. In Chromium that lasts 5 s, so the field takes no keys until the last press in any app is that long
// ago, which it is before most people get to it.
//
// Tried on Dec 28, 2026 with a page in a sandboxed frame that asks for the keyboard every 2 ms. Never pressed, it gets no
// key in Chromium 159 and 161 and in WebKit 27.2, and all of them in Chromium 149 and 156. Pressed once, it gets them for
// 5 s in Chromium, and for as long as it lives in WebKit, where the wait here is no help. Firefox wasn't tried. A browser
// that isn't here is tried before anything counts on it.
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { pressedInFrame } from "../runtime/sandbox/frame-focus";

const LOOK_MS = 100;

/** What the field says meanwhile. */
const SOON = "Ready in a moment";

export function SecretInput({ placeholder, ...rest }: Omit<ComponentProps<"input">, "type" | "autoComplete" | "readOnly" | "ref">) {
  const field = useRef<HTMLInputElement>(null);
  /** The person was in it while it waited: then the caret is there once it is ready. */
  const wanted = useRef(false);
  const [ready, setReady] = useState(() => !pressedInFrame());
  useEffect(() => {
    // Also once it is ready: a press in an app beside it begins the wait again.
    const timer = setInterval(() => {
      const waits = pressedInFrame();
      setReady(!waits);
      // A page that took the keyboard keeps it until somebody takes it back: here, until its press is over.
      if (waits && wanted.current && document.activeElement instanceof HTMLIFrameElement) field.current?.focus();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!ready || !wanted.current) return;
    wanted.current = false;
    const at = document.activeElement;
    // Not from another field of the shell's they went on to.
    if (at === document.body || at instanceof HTMLIFrameElement) field.current?.focus();
  }, [ready]);
  return (
    <>
      <input
        {...rest}
        ref={field}
        type="password"
        autoComplete="off"
        readOnly={!ready}
        placeholder={ready ? placeholder : SOON}
        onFocus={() => void (wanted.current ||= !ready)}
        // What is pasted here is here: only keys may go elsewhere.
        onPaste={(e) => {
          if (ready) return;
          e.preventDefault();
          const input = e.currentTarget;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, e.clipboardData.getData("text").trim());
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }}
      />
      <span className="sr-only" role="status">
        {ready ? "" : SOON}
      </span>
    </>
  );
}
