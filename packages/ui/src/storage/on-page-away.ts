/** A phone may end a hidden page without pagehide. Some editors have a separate last write when the page actually leaves. `first`: before what sends or keeps the page's changes hears it, as a field gives its words to that. */
export function onPageAway(save: () => void, leave = save, first = false): () => void {
  const hidden = () => {
    if (document.visibilityState === "hidden") save();
  };
  const pagehide = () => leave();
  document.addEventListener("visibilitychange", hidden, first);
  window.addEventListener("pagehide", pagehide, first);
  return () => {
    document.removeEventListener("visibilitychange", hidden, first);
    window.removeEventListener("pagehide", pagehide, first);
  };
}

/**
 * The Save shortcut is Alto's, which saves a draft to a folder and says Saved. While `waiting()` says text here still
 * needs saving, the key waits for `flush()` and goes on to Alto only once that went through.
 */
export function onSaveKey(waiting: () => boolean, flush: () => Promise<boolean>): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key?.toLowerCase() !== "s" || !waiting()) return;
    e.preventDefault();
    const { key, metaKey, ctrlKey } = e;
    void flush().then((ok) => ok && document.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey, ctrlKey, bubbles: true, cancelable: true })));
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}
