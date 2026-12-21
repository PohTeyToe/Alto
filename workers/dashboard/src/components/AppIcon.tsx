import { useState } from "react";

/** Hues that read well as tiles in both themes (no olive or mustard). */
const MONOGRAM_HUES = [255, 285, 320, 25, 50, 165, 145, 220];

/** A stable monogram hue for an app key. */
function keyHue(key: string): number {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MONOGRAM_HUES[h % MONOGRAM_HUES.length];
}

export function AppIcon({
  name,
  icon,
  appKey,
}: {
  name: string;
  icon?: string;
  appKey: string;
}) {
  const [small, setSmall] = useState(false);
  const [broken, setBroken] = useState(false);

  if (!icon || broken) {
    const letter = [...name.trim()][0]?.toUpperCase() ?? "?";
    return (
      <span
        className="icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover monogram bg-[oklch(0.62_0.11_var(--hue))] text-white text-[length:calc(var(--icon,72px)_*_0.42)] font-book tracking-[-0.02em]"
        style={{ "--hue": keyHue(appKey) } as React.CSSProperties}
        aria-hidden
      >
        {letter}
      </span>
    );
  }
  return (
    <span className={`icon-tile w-[var(--icon,72px)] h-[var(--icon,72px)] shrink-0 grid place-items-center overflow-hidden rounded-[22%] relative [&_img]:w-full [&_img]:h-full [&_img]:object-cover${small ? " small [&.small_img]:w-1/2 [&.small_img]:h-1/2 [&.small_img]:object-contain [&.small_img]:[image-rendering:auto]" : ""}`} aria-hidden>
      <img
        src={icon}
        alt=""
        draggable={false}
        onLoad={(e) => {
          const img = e.currentTarget;
          // Favicons are often 16–32 px; show them centred, not stretched. Never an SVG, which is drawn at any size and
          // whose natural width an iPhone gives as small or none (the dock's Trash came out half its size there).
          if (!/^data:image\/svg|\.svg(?:[?#]|$)/.test(icon) && img.naturalWidth > 0 && img.naturalWidth < 64) setSmall(true);
        }}
        onError={() => setBroken(true)}
      />
    </span>
  );
}
