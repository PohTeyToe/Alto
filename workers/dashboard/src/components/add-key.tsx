import { useEffect, useRef, useState } from "react";
import { askKey, type KeyAsked, type KeyThen } from "../account/key-ask";

/**
 * "Add a key": the one way a key or another secret of the person's gets into Alto, from Settings, Agents and a
 * connection's question. The key is typed on a page of its own (pages/key.tsx), in a small window; `onKey` gets it as
 * that closes. Where no window opens the tab goes there and comes back, and `then` says what the key was for.
 */
export function AddKey({ label, then, onKey, disabled, className, children = "Add a key" }: { label: string; then: KeyThen; onKey: (key: string) => void; disabled?: boolean; className?: string; children?: string }) {
  const [asked, setAsked] = useState<KeyAsked>();
  const cover = useRef<HTMLDialogElement>(null);
  const got = useRef(onKey);
  got.current = onKey;
  useEffect(() => {
    if (!asked) return;
    let over = false;
    void asked.key.then((key) => {
      if (over) return;
      setAsked(undefined);
      if (key !== undefined) got.current(key);
    });
    // Alto can't be pressed while the window is open: a press on it closes the window.
    if (asked.window) cover.current?.showModal();
    return () => ((over = true), asked.close());
  }, [asked]);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setAsked(askKey(label, then))}>
        {children}
      </button>
      {asked?.window && (
        <dialog
          ref={cover}
          className="fixed inset-0 size-full max-w-none max-h-none m-0 p-0 border-0 bg-transparent outline-none backdrop:bg-transparent"
          aria-label={`${label}: in its own window`}
          onClose={(e) => (e.stopPropagation(), setAsked(undefined))}
          onClick={(e) => (e.stopPropagation(), setAsked(undefined))}
        />
      )}
    </>
  );
}
