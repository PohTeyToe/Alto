// The shell's look: its theme, Light, Dark, or System (the default), and Home's background, both kept per browser and
// picked in Settings' Appearance. startup.ts applies the kept choices before the first paint as
// <html data-theme="light|dark" data-background="…">, which styles.css keys its dark set and Home's wallpaper on; this
// keeps them current when a choice changes (here or in another tab) and, on System, when the system's does. The
// shell's frames follow the theme (sandbox.ts). Shell only: importing it sets the page's theme, so nothing appos-host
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

/** Home's backgrounds: washes of colour, each drawn by styles.css under its value. The first is the default. */
export const BACKGROUNDS = [
  { value: "dawn", label: "Dawn" },
  { value: "sky", label: "Sky" },
  { value: "meadow", label: "Meadow" },
  { value: "dusk", label: "Dusk" },
  { value: "none", label: "None" },
] as const;

export type Background = (typeof BACKGROUNDS)[number]["value"];

const DARK = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function kept(): { theme: Theme; background: Background } {
  let theme: Theme = "system";
  let background: Background = BACKGROUNDS[0].value;
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark") theme = value;
    const picked = localStorage.getItem(BACKGROUND_KEY);
    background = BACKGROUNDS.find((b) => b.value === picked)?.value ?? background;
  } catch {
    // Storage blocked: System, and the first background.
  }
  return { theme, background };
}

let current = typeof document === "undefined" ? { theme: "system" as Theme, background: BACKGROUNDS[0].value as Background } : kept();

export function theme(): Theme {
  return current.theme;
}

export function background(): Background {
  return current.background;
}

/** The scheme the shell shows now: the choice, or on System the system's. */
export function shellScheme(): ColorScheme {
  if (current.theme !== "system") return current.theme;
  return typeof matchMedia === "function" && matchMedia(DARK).matches ? "dark" : "light";
}

function apply() {
  const scheme = shellScheme();
  document.documentElement.dataset.theme = scheme;
  document.documentElement.dataset.background = current.background;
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

export function setTheme(next: Theme): void {
  keep(THEME_KEY, next === "system" ? null : next);
  current = { ...current, theme: next };
  apply();
}

export function setBackground(next: Background): void {
  keep(BACKGROUND_KEY, next === BACKGROUNDS[0].value ? null : next);
  current = { ...current, background: next };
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
    if (e.key !== THEME_KEY && e.key !== BACKGROUND_KEY && e.key !== null) return;
    current = kept();
    apply();
  });
}
