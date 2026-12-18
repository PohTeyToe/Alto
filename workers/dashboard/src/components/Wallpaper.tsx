// Home's wallpaper (src/lib/theme.ts): the kit's, colour that flows slowly behind Home, in the look of the shell's
// theme. Its colours show at once, still; the shader that moves them is loaded after, over them. With Motion off in
// Settings' Appearance it holds still.
import { Suspense, lazy, useSyncExternalStore } from "react";
import { bgColors, bgGradient } from "appos-ui/kit/bg-colors";
import { background, backgroundMotion, onThemeChanged, shellScheme } from "../lib/theme";

const Bg = lazy(() => import("appos-ui/kit/bg").then((m) => ({ default: m.Bg })));

/** Behind the header and the page, on the pane, so it stays put while Home scrolls over it. Nothing for no background. */
export function Wallpaper() {
  const name = useSyncExternalStore(onThemeChanged, background);
  const motion = useSyncExternalStore(onThemeChanged, backgroundMotion);
  const dark = useSyncExternalStore(onThemeChanged, shellScheme) === "dark";
  if (name === "none") return null;
  return (
    <div className="wallpaper" aria-hidden style={{ background: bgGradient(bgColors(name, dark)) }}>
      <Suspense fallback={null}>
        <Bg name={name} dark={dark} motion={motion} style={{ position: "absolute", inset: 0 }} />
      </Suspense>
    </div>
  );
}
