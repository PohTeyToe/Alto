import { useEffect, useRef, useState } from "react";
import { askKey, type KeyAsked, type KeyThen } from "../account/key-ask";

/**
 * Waits for a key that was asked for (`asked`): `onKey` gets it, or undefined as its window closed without one. Alto can't
 * be pressed while that window is open: a press on it closes the window.
 */
export function KeyWait({ label, asked, onKey }: { label: string; asked: KeyAsked; onKey: (key: string | undefined) => void }) {
  const cover = useRef<HTMLDialogElement>(null);
  const got = useRef(onKey);
  got.current = onKey;
  /** The ask this shows: none once it is gone. */
  const here = useRef<KeyAsked>(undefined);
  useEffect(() => {
    here.current = asked;
    let over = false;
    void asked.key.then((key) => over || got.current(key));
    if (asked.window && !cover.current?.open) cover.current?.showModal();
    return () => {
      over = true;
      here.current = undefined;
      // Not where React only runs this once more for the same one (StrictMode).
      queueMicrotask(() => here.current !== asked && asked.close());
    };
  }, [asked]);
  return (
    asked.window && (
      <dialog
        ref={cover}
        className="fixed inset-0 size-full max-w-none max-h-none m-0 p-0 border-0 bg-transparent outline-none backdrop:bg-transparent"
        aria-label={`${label}: in its own window`}
        onClose={(e) => (e.stopPropagation(), got.current(undefined))}
        onClick={(e) => (e.stopPropagation(), got.current(undefined))}
      />
    )
  );
}

/**
 * "Add a key": the one way a key or another secret of the person's gets into Alto, from Settings, Agents, a
 * connection's question and Alto's assistant. The key is typed on a page of its own, in a small window; `onKey` gets it as
 * that closes. Where no window opens the tab goes there and comes back, and `then` says what the key was for.
 */
export function AddKey({ label, then, onKey, disabled, className, children = "Add a key" }: { label: string; then: KeyThen; onKey: (key: string) => void; disabled?: boolean; className?: string; children?: string }) {
  const [asked, setAsked] = useState<KeyAsked>();
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setAsked(askKey(label, then))}>
        {children}
      </button>
      {asked && <KeyWait label={label} asked={asked} onKey={(key) => (setAsked(undefined), key !== undefined && onKey(key))} />}
    </>
  );
}
