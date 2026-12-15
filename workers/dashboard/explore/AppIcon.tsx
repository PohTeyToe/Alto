// The Base design system's AppIcon, for the explore page: a drawn shape, or two glass plates carrying a glyph or the
// name's first letter, built from see-through layers of one colour family. Its colours are its own, not tokens.
// ICONS says which each App Store app gets; an app it doesn't name gets its letter, in a colour picked from its name.
import { useId, type ReactNode } from "react";
import { Icon } from "./ds";
import type { IconName } from "./ds/types";

type Shape = "document" | "orbit" | "wave" | "folder" | "picture";
type Color = "blue" | "orange" | "purple" | "green" | "yellow";

/** Each app's icon, by its name in the catalog. */
const ICONS: Record<string, { shape?: Shape; icon?: IconName; color?: Color }> = {
  Draw: { icon: "pencil-edit-02", color: "orange" },
  Riff: { shape: "wave" },
  Markdown: { shape: "document" },
  Files: { shape: "folder" },
  Lightbox: { shape: "picture" },
  CodeStorage: { icon: "layers-01", color: "purple" },
  Indexical: { icon: "sliders-horizontal", color: "yellow" },
  Board: { icon: "layout-01", color: "blue" },
  Harvest: { icon: "sparkles", color: "green" },
  "PR Summaries": { icon: "left-to-right-list-bullet", color: "purple" },
  Bakeoff: { icon: "computer-terminal-01", color: "orange" },
  Switchboard: { icon: "plug-01", color: "yellow" },
  TraceHub: { icon: "message-01", color: "blue" },
  Tracelake: { shape: "orbit", color: "blue" },
  Mint: { icon: "grid-view", color: "green" },
  Code: { icon: "laptop", color: "blue" },
  "AI Gateway": { icon: "square-lock-02", color: "orange" },
  Blueprints: { icon: "grid-table", color: "purple" },
  Calendar: { icon: "calendar-03", color: "orange" },
  "Brain Dump": { icon: "sticky-note-01", color: "yellow" },
  "appOS examples": { icon: "puzzle", color: "purple" },
  Shiplog: { icon: "sent", color: "green" },
};

/* Each family: a pale light, the body, a deep shade and a neighbouring tint that shows where layers overlap. */
const COLORS: Record<Color, { light: string; body: string; deep: string; tint: string }> = {
  blue: { light: "#8fe6ff", body: "#3f8dff", deep: "#2b4de4", tint: "#a26bff" },
  orange: { light: "#ffb655", body: "#f4743b", deep: "#dc3d2a", tint: "#ffd24d" },
  purple: { light: "#e9a6ff", body: "#b25cf2", deep: "#6c22d6", tint: "#8f7dff" },
  green: { light: "#a2f27e", body: "#52c26c", deep: "#1f7b57", tint: "#b9f6cb" },
  yellow: { light: "#ffe352", body: "#ffb32f", deep: "#ea652c", tint: "#ffcb3d" },
};
const ORDER = Object.keys(COLORS) as Color[];
const OWN: Record<Shape, Color> = { document: "blue", orbit: "orange", wave: "purple", folder: "green", picture: "yellow" };

/** The same colour for the same name, every time (FNV-1a). */
function pick(name: string): Color {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return ORDER[(h >>> 0) % ORDER.length]!;
}

/* The pictures, on a 96 by 96 field. Every layer is a little see-through, so the layers behind tint the ones in front. */
function drawing(shape: Shape | undefined, id: string): ReactNode {
  const fill = (name: string) => `url(#${id}${name})`;
  switch (shape) {
    case "document":
      return (
        <>
          <rect x="6" y="20" width="66" height="66" rx="13" fill={fill("light")} opacity="0.75" />
          <path d="M30 6h34l24 24v48a12 12 0 0 1-12 12H30a12 12 0 0 1-12-12V18A12 12 0 0 1 30 6Z" fill={fill("body")} opacity="0.92" />
          <path d="M18 86 88 38v40a12 12 0 0 1-12 12H30a12 12 0 0 1-12-4Z" fill={fill("deep")} opacity="0.6" />
          <path d="M18 78h70a12 12 0 0 1-12 12H30a12 12 0 0 1-12-12Z" fill={fill("tint")} opacity="0.55" />
          <path d="M64 6v14a10 10 0 0 0 10 10h14Z" fill={fill("light")} opacity="0.9" />
        </>
      );
    case "orbit":
      return (
        <>
          <ellipse cx="50" cy="38" rx="36" ry="20" transform="rotate(-30 50 38)" fill="none" stroke={fill("light")} strokeWidth="15" opacity="0.9" />
          <ellipse cx="42" cy="62" rx="35" ry="15" transform="rotate(-24 42 62)" fill={fill("deep")} opacity="0.78" />
          <ellipse cx="62" cy="66" rx="28" ry="14" transform="rotate(-26 62 66)" fill={fill("tint")} opacity="0.8" />
          <ellipse cx="50" cy="38" rx="36" ry="20" transform="rotate(-30 50 38)" fill="none" stroke={fill("body")} strokeWidth="15" opacity="0.45" />
        </>
      );
    case "wave":
      return (
        <>
          <rect x="3" y="36" width="24" height="24" rx="12" fill={fill("light")} opacity="0.85" />
          <rect x="69" y="36" width="24" height="24" rx="12" fill={fill("light")} opacity="0.85" />
          <rect x="19" y="24" width="24" height="48" rx="12" fill={fill("body")} opacity="0.85" />
          <rect x="53" y="24" width="24" height="48" rx="12" fill={fill("body")} opacity="0.85" />
          <rect x="36" y="6" width="24" height="84" rx="12" fill={fill("deepbody")} opacity="0.88" />
        </>
      );
    case "folder":
      return (
        <>
          <path d="M6 24a11 11 0 0 1 11-11h19c4 0 7 2 9 5l4 6h30a11 11 0 0 1 11 11v40a11 11 0 0 1-11 11H17A11 11 0 0 1 6 75Z" fill={fill("deepbody")} />
          <path d="M6 45a11 11 0 0 1 11-11h23c8 0 10-8 19-8h20a11 11 0 0 1 11 11v38a11 11 0 0 1-11 11H17A11 11 0 0 1 6 75Z" fill={fill("light")} opacity="0.72" />
          <path d="M6 75V45a11 11 0 0 1 11-11h23c4 0 6-2 9-4L14 85a11 11 0 0 1-8-10Z" fill={fill("deep")} opacity="0.5" />
        </>
      );
    case "picture":
      return (
        <>
          <circle cx="68" cy="22" r="16" fill={fill("body")} />
          <path d="M14 82 40 40 66 82Z" fill={fill("light")} stroke={fill("light")} strokeWidth="14" strokeLinejoin="round" opacity="0.92" />
          <path d="M46 82 66 56 86 82Z" fill={fill("deep")} stroke={fill("deep")} strokeWidth="12" strokeLinejoin="round" opacity="0.72" />
        </>
      );
    default:
      return (
        <>
          <rect x="6" y="20" width="62" height="62" rx="16" transform="rotate(-8 37 51)" fill={fill("light")} opacity="0.8" />
          <rect x="22" y="12" width="68" height="72" rx="17" fill={fill("body")} opacity="0.94" />
          <path d="M22 84 90 34v33a17 17 0 0 1-17 17H39a17 17 0 0 1-17-7Z" fill={fill("deep")} opacity="0.5" />
        </>
      );
  }
}

/** The icon of the app called `name`, `size` pixels square. */
export function AppIcon({ name, size = 40 }: { name: string; size?: number }) {
  const id = useId().replace(/:/g, "");
  const { shape, icon, color } = ICONS[name] ?? {};
  const c = COLORS[color ?? (shape ? OWN[shape] : pick(name))];
  const stops = (key: string, a: string, b: string, mid?: string, up?: boolean) => (
    <linearGradient id={id + key} x1="0" y1={up ? "1" : "0"} x2="1" y2={up ? "0" : "1"}>
      <stop offset="0" stopColor={a} />
      {mid ? <stop offset="0.45" stopColor={mid} /> : null}
      <stop offset="1" stopColor={b} />
    </linearGradient>
  );
  return (
    <span className="ex-appicon" aria-hidden style={{ width: size, height: size }}>
      <svg viewBox="0 0 96 96" width={size} height={size}>
        <defs>
          {stops("light", c.light, c.tint)}
          {stops("body", c.light, c.deep, c.body)}
          {stops("deepbody", c.body, c.deep)}
          {stops("deep", c.deep, c.body, undefined, true)}
          {stops("tint", c.tint, c.light)}
        </defs>
        {drawing(shape, id)}
      </svg>
      {shape ? null : (
        <span className="ex-appicon-mark" style={{ fontSize: Math.round(size * 0.4) }}>
          {icon ? <Icon name={icon} size={Math.round(size * 0.4)} /> : name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}
