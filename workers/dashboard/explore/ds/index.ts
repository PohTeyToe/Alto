// The Alto design system, as its export gives it: tokens.css, bundle.css, bundle.js and types.d.ts (index.d.ts there).
// Changes to bundle.js: its global is window.Alto (the export names it window.appOS), `inert` is a boolean, as React 19 reads it (the original passes "" for true), and the
// icon set gains sun-03 and moon-02 for the theme button, and the SearchDialog has a search glyph before its field and, given `preview`, a second side that shows
// the active item (CommandPalette's `icon` and `preview`; bundle.css .hs-palette-split). Its dark colours are the page's own (../dark.css).
import "./react-global";
import "./bundle.js";
import "./tokens.css";
import "./bundle.css";

type DS = typeof import("./types");
const ds = (window as unknown as { Alto: DS }).Alto;
export const { NavBar, Footer, Button, Icon, IconSwap, IconButton, Tabs, CodeBlock, AppExample, SegmentedControl, Message } = ds;
