// What the kit's shaders share (the orb, the wallpaper): whether the page can draw them, and whether they should move.
import { useSyncExternalStore } from "react";

const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const onCalm = (changed: () => void) => {
  CALM.addEventListener("change", changed);
  return () => CALM.removeEventListener("change", changed);
};
/** Somebody asked for less motion: a shader stays still. */
export const useCalm = () => useSyncExternalStore(onCalm, () => CALM.matches);

let webgl: boolean | undefined;
/** Asked once: a page can have only so many of them, so the one it asks with is let go. */
export function hasWebGL() {
  if (webgl === undefined) {
    const gl = document.createElement("canvas").getContext("webgl2");
    webgl = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl;
}
