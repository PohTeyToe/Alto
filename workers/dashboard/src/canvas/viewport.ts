// The canvas's viewport element while the canvas is mounted (Canvas.tsx sets
// it), for code outside it: folder and image drops, share previews. Its own
// module, so they don't load the canvas to ask.

let el: HTMLElement | null = null;

export const setCanvasViewport = (v: HTMLElement | null) => {
  el = v;
};

/** The canvas's viewport, if it is mounted. */
export const canvasViewport = () => el;

/** The canvas is mounted and showing (not hidden behind a page). */
export const canvasShowing = () => !!el && !el.classList.contains("hidden");
