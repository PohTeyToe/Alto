// The theme: light or dark as Alto is at the start; with `window.autoDetectColorScheme` the
// workbench follows the page's prefers-color-scheme itself as it changes.
import type { OptionModule } from "../options";
import { scheme } from "../scheme";

type ThemeOptions = { initialColorTheme: { themeType: "light" | "dark" } };

export default ((): ThemeOptions => ({ initialColorTheme: { themeType: scheme() } })) satisfies OptionModule;
