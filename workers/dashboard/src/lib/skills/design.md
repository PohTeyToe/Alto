# Design

How a dev app looks. Build every app with the Base design system below, unless the person asks for another look.

## When the person asks for another style

Their word wins. If they name a style (playful, brutalist, retro, glass, a brand's colours, "like a terminal"), design for that instead: change the tokens first (colours, font, radius), then whatever else the style needs. Keep what is not about style: the spacing scale, the states every control has, the layout rules and both themes. If they only ask for one change ("make it green", "square corners"), change that token and leave the rest as Base.

## Tokens

Start style.css with these, and take every colour, radius and duration from them. Each colour is a light and a dark value, so the app follows the person's theme with no other code.

```css
:root {
  color-scheme: light dark;
  --ground: light-dark(#fcfcfc, #0a0a0a);
  --surface: light-dark(#ffffff, #171717);
  --fill: light-dark(#f3f3f3, #1f1f1f);
  --hover: light-dark(#0000000d, #ffffff14);
  --line: light-dark(#eeeeee, #262626);
  --line-strong: light-dark(#e6e6e6, #333333);
  --line-focus: light-dark(#c7c7c7, #5c5c5c);
  --ink: light-dark(#171717, #ededed);
  --ink-secondary: light-dark(#444444, #cccccc);
  --ink-muted: light-dark(#686868, #a3a3a3);
  --ink-subtle: light-dark(#8f8f8f, #737373);
  --solid: light-dark(#303030, #ededed);
  --on-solid: light-dark(#ffffff, #0a0a0a);
  --accent: light-dark(#1f8ae6, #3b8eff);
  --success-ink: light-dark(#047857, #34d399);
  --danger-ink: light-dark(#701315, #ff6369);
  --danger-soft: light-dark(#fdeded, #ff63691a);
  --radius-sm: 7px;
  --radius-md: 10px;
  --radius-lg: 16px;
  --radius-xl: 20px;
  --radius-full: 9999px;
  --shadow-card: 0 1px 2px #00000008, 0 4px 12px #00000008, 0 16px 56px #0000000a;
  --shadow-menu: 0 0 0 1px #00000008, 0 2px 4px #00000008, 0 8px 24px #00000014;
  --quick: 150ms;
  --fast: 250ms;
  --ease-out: cubic-bezier(0.215, 0.61, 0.355, 1);
  --ease-smooth: cubic-bezier(0.22, 1, 0.36, 1);
  font: 400 14px/20px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
}
```

## Type

- The system font, as above. Code is ui-monospace at 12px/18px.
- Sizes: 12/16 fine print, 13/18 controls and labels, 14/20 body, 16/22 small title, 18/24 title, 24/32 the page's heading.
- Two weights: 400 for text, 500 for titles, labels and buttons. Never above 500.
- Headings from 18px up take letter-spacing -0.01em.
- Quiet text is --ink-muted; hints and placeholders are --ink-subtle.

## Space and shape

- Spacing comes from 2, 4, 6, 8, 10, 12, 16, 24, 32, 48.
- Every one-line control is 32px tall (28px where space is tight) and a full pill.
- Cards and panels are --radius-lg, small tiles --radius-md, a composer or a dialog --radius-xl.
- Lines are 1px of --line; a control's edge is --line-strong, drawn as an inset box-shadow.
- A page's content sits in one column, at most 640px wide, centred, with 16px at its sides on a phone and 24px or more above it. It has to work at 375px wide.
- Flat by default: a shadow only on what floats (a menu, a dialog, the main card of a page).

## Controls

```css
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--radius-full);
  background: var(--fill);
  color: var(--ink);
  font: inherit;
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color var(--quick) var(--ease-out), scale var(--quick) var(--ease-out);
}
button:hover { box-shadow: inset 0 0 0 100vmax var(--hover); }
button:active { scale: 0.98; }
button:disabled { opacity: 0.5; cursor: default; }
button.primary { background: var(--solid); color: var(--on-solid); }
button.ghost { background: transparent; }
button.danger { background: var(--danger-soft); color: var(--danger-ink); }

input, select, textarea {
  height: 32px;
  padding: 0 12px;
  border: 0;
  outline: 0;
  border-radius: var(--radius-full);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-strong);
  color: var(--ink);
  font: inherit;
  transition: box-shadow var(--quick) ease-in-out;
}
textarea { height: auto; padding: 8px 12px; border-radius: var(--radius-lg); }
:is(input, select, textarea):focus { box-shadow: inset 0 0 0 1px var(--line-focus); }
::placeholder { color: var(--ink-subtle); opacity: 1; }

.card {
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
}
```

- One primary button on a screen: the ink pill. Everything else is the grey pill or a ghost.
- A focused field shows a slightly darker border and nothing more. No blue focus rings; a button focused from the keyboard takes a 2px outline of --ink.
- A list is rows of at least 40px with 1px of --line between them, or bare rows that fill with --hover under the pointer. The selected row is --fill.
- A checkbox, a switch and a slider take accent-color: var(--solid).
- An error is --danger-ink text on --danger-soft. A stop or delete button is the danger button.
- An icon is a 16px stroked SVG in currentColor, 1.5 wide, round caps and joins. An icon-only button is a 28px circle with a title.
- Anything that can be pressed has cursor: pointer, a hover state and a disabled state.
- An empty state is one quiet line of --ink-muted, centred, saying what goes there.

## Motion

- A change of state eases over 150ms. Something that opens (a menu, a panel, a new row) takes 250ms on --ease-smooth, growing from where it was opened, and leaves quicker than it came.
- A press is a small give (scale 0.98) and nothing more: nothing bounces.
- Under prefers-reduced-motion: reduce, turn transitions and animations off.

## Not this

- No gradients, glows or coloured backgrounds on the page; no emoji as icons; no drop shadows on flat things.
- No colour that is not a token. The accent blue is for a link, a selection or one small mark, never a button's fill.
- No fonts, styles or scripts loaded from another site.
