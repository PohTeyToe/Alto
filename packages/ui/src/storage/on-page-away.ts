/** A phone may end a hidden page without pagehide. Some editors have a separate last write when the page actually leaves. */
export function onPageAway(save: () => void, leave = save): () => void {
  const hidden = () => {
    if (document.visibilityState === "hidden") save();
  };
  const pagehide = () => leave();
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", pagehide);
  return () => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", pagehide);
  };
}
