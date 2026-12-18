// The shell's look: its theme, Light, Dark, or System (the default), Home's background and whether it moves, all kept
// per browser and picked in Settings' Appearance. startup.ts applies the kept theme before the first paint as
// <html data-theme="light|dark">, which styles.css keys its dark set on; this keeps it current when a choice changes
// (here or in another tab) and, on System, when the system's does. Home's wallpaper is components/Wallpaper.tsx. The
// shell's frames follow the theme (sandbox.ts). Shell only: importing it sets the page's theme, so nothing @alto-os/host
// ships may import it.
import { BACKGROUND_KEY, THEME_KEY } from "../../startup";
import type { IconName } from "../components/Icon";
import type { ColorScheme } from "./color-scheme";

export type Theme = ColorScheme | "system";

/** The themes, as the avatar menu and Settings offer them. System follows the device. */
export const THEMES: { value: Theme; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun-03" },
  { value: "dark", label: "Dark", icon: "moon-02" },
  { value: "system", label: "System", icon: "computer" },
];

/**
 * Home's backgrounds: the kit's wallpapers by their names (alto-ui/kit/bg-colors), colour that flows slowly, the
 * muted ones after the others, and none. components/Wallpaper.tsx draws the one picked.
 */
export const BACKGROUNDS = [
  { value: "dawn", label: "Dawn" },
  { value: "sky", label: "Sky" },
  { value: "meadow", label: "Meadow" },
  { value: "dusk", label: "Dusk" },
  { value: "lagoon", label: "Lagoon" },
  { value: "ember", label: "Ember" },
  { value: "mist", label: "Mist" },
  { value: "graphite", label: "Graphite" },
  { value: "slate", label: "Slate" },
  { value: "sage", label: "Sage" },
  { value: "sand", label: "Sand" },
  { value: "mauve", label: "Mauve" },
  { value: "none", label: "None" },
] as const;

export type Background = (typeof BACKGROUNDS)[number]["value"];
/** The one Home has until another is picked. */
const DEFAULT_BACKGROUND: Background = "graphite";

/** Where the shell keeps that Home's background holds still; none is that it moves. */
const MOTION_KEY = "appos:background-motion"; // stored under its name from before the Alto rename, so it stays

const DARK = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function kept(): { theme: Theme; background: Background; motion: boolean } {
  let theme: Theme = "system";
  let background: Background = DEFAULT_BACKGROUND;
  let motion = true;
  try {
    motion = localStorage.getItem(MOTION_KEY) !== "off";
    const value = localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark") theme = value;
    const picked = localStorage.getItem(BACKGROUND_KEY);
    background = BACKGROUNDS.find((b) => b.value === picked)?.value ?? background;
  } catch {
    // Storage blocked: System, and the default background, moving.
  }
  return { theme, background, motion };
}

let current = typeof document === "undefined" ? { theme: "system" as Theme, background: DEFAULT_BACKGROUND, motion: true } : kept();

export function theme(): Theme {
  return current.theme;
}

export function background(): Background {
  return current.background;
}

/** Whether Home's background moves. */
export function backgroundMotion(): boolean {
  return current.motion;
}

/** The scheme the shell shows now: the choice, or on System the system's. */
export function shellScheme(): ColorScheme {
  if (current.theme !== "system") return current.theme;
  return typeof matchMedia === "function" && matchMedia(DARK).matches ? "dark" : "light";
}

function apply() {
  const scheme = shellScheme();
  document.documentElement.dataset.theme = scheme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = scheme === "dark" ? "#0a0a0a" : "#ffffff";
  for (const listener of listeners) listener();
}

/** Keeps a choice under `key`, or drops the key for the default. */
function keep(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not kept, but still shown for this page.
  }
}

/**
 * Shows a change of look: the page fades from the one to the other (styles.css ::view-transition), where the browser
 * can and motion isn't reduced; else at once. The fade starts once the page has drawn the change.
 */
function shift(change: () => void): void {
  if (typeof document.startViewTransition !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  document.startViewTransition(async () => {
    change();
    await new Promise((drawn) => setTimeout(drawn));
  });
}

export function setTheme(next: Theme): void {
  keep(THEME_KEY, next === "system" ? null : next);
  shift(() => {
    current = { ...current, theme: next };
    apply();
  });
}

/** The other of light and dark from what shows. Back on what the system has, it is System again, and follows it. */
export function toggleTheme(): void {
  const next = shellScheme() === "dark" ? "light" : "dark";
  const system = typeof matchMedia === "function" && matchMedia(DARK).matches ? "dark" : "light";
  setTheme(next === system ? "system" : next);
}

export function setBackground(next: Background): void {
  keep(BACKGROUND_KEY, next === DEFAULT_BACKGROUND ? null : next);
  shift(() => {
    current = { ...current, background: next };
    apply();
  });
}

export function setBackgroundMotion(next: boolean): void {
  keep(MOTION_KEY, next ? null : "off");
  current = { ...current, motion: next };
  apply();
}

/** Calls `listener` whenever a choice or the shown scheme may have changed. Returns a stop function. */
export function onThemeChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof document !== "undefined") {
  apply();
  if (typeof matchMedia === "function") matchMedia(DARK).addEventListener("change", () => current.theme === "system" && apply());
  addEventListener("storage", (e: StorageEvent) => {
    if (e.key !== THEME_KEY && e.key !== BACKGROUND_KEY && e.key !== MOTION_KEY && e.key !== null) return;
    current = kept();
    apply();
  });
}
