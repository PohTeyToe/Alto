# The shell's design

The Alto shell (this dashboard) is drawn in the Base design system: https://base-omega-six.vercel.app/. Base's rules are
written out in `src/lib/skills/design.md`, the same page Developer's assistant reads to style the apps it makes. This
page says how the shell applies them: which token holds which Base value, and where the shell keeps its own.

The feel: a white ground, black ink, pill controls, soft panel corners, almost no
shadow, nothing bold, and no colour but one blue accent and the red and green that mean something.

## Rules

Base's hard rules win over everything here.

1. No blue focus rings. A focused field shows a slightly darker border (`--focus-line`) and nothing more.
2. No font weight above 500. The shell's three weights are 400, 450 and 500 (`type.css`).
3. Every one-line control is a full pill, 32px tall, or 28px where space is tight.
4. Parts that do the same job look the same and take the same radius, from a radius token.
5. Depth comes from tone. Only what floats (a menu, a dialog, a popover) takes a shadow.
6. One primary button on a view: the ink pill. Everything else is quiet.
7. A popup menu holds its rows close: 4px of padding, and a row's corner is the panel's less that padding, so the two
   stay concentric.
8. An error is dark red text on a light red ground. A stop button is red.
9. Anything that can be pressed shows the pointer. Every icon button has a tooltip.
10. A change of state eases; a popup grows from its trigger and leaves quicker than it came; nothing bounces. Reduced
    motion turns it off.
11. Light and dark both work. The theme follows the system until the person picks one (`src/lib/theme.ts`).
12. Copy is sentence case, with no exclamation marks and no emoji. A button's label starts with a verb.
13. Icons are Hugeicons' free stroke set at 1.5, in `currentColor`, 16px in controls and rows (`components/Icon.tsx`).
14. A menu a right-click or a long press opens has a keyboard path too: the menu key or Shift+F10 where focus is.
15. Dialogs and sheets are native `<dialog>` elements (`components/Dialog.tsx`) with no role attribute: a selector for
    "inside a dialog" matches `dialog`, not `[role=dialog]`.
16. A control that would do nothing visible doesn't look like it works: one whose page isn't there yet shows
    `aria-disabled`, faint, and says "coming soon".

## Density

The shell is product UI, so it is Base's Alto layer throughout (the `--os-*` set): the system font, 13px controls and
labels, 14px body, 16px corners on panels. There is no setting to change it.

## Tokens

Every rule in `src/styles.css` takes its colour, corner and shadow from these, and its type from `src/type.css`. A value
written out in a rule is off the system.

| Shell token | Base's Alto token | Light | Dark |
|---|---|---|---|
| `--bg` | `--os-surface` | #ffffff | #0a0a0a |
| `--subtle` | `--os-surface-sunken` | #f7f7f7 | #111111 |
| `--popover` | `--os-surface` | #ffffff | #171717 |
| `--fg`, `--ink` | `--os-ink` | #171717 | #ededed |
| `--ink-secondary` | `--os-ink-secondary` | #444444 | #cccccc |
| `--muted` | `--os-ink-muted` | #686868 | #8f8f8f |
| `--placeholder` | `--os-ink-subtle` | #8f8f8f | #737373 |
| `--solid` | `--os-solid` | #303030 | #ededed |
| `--hover` | `--os-hover` | black at 5% | ink at 8% |
| `--selected` | `--os-fill` | #f3f3f3 | ink at 8% |
| `--border` | `--os-line-strong` | #e6e6e6 | #262626 |
| `--line` | `--os-line` | #eeeeee | #262626 |
| `--scrim` | `--scrim` | black at 50% | black at 50% |
| `--badge` | `--os-accent` | #1f8ae6 | #3b8eff |
| `--danger` on `--danger-soft` | `--os-danger-ink` on `--os-danger-soft` | #701315 | #ff6369 |
| `--success` | `--os-success-ink` | #047857 | #34d399 |

Corners: `--radius-xs` 5px, `--radius-sm` 7px, `--radius-md` 10px, `--radius-lg` 16px (every panel: a menu, a card, a
popover), `--radius-xl` 20px (a dialog, the composer), `--radius-full` for every control.

Shadow: only what floats. `--menu-shadow` and `--dialog-shadow` are a hairline ring under two soft layers, as the
Alto layer draws them.

Type: the system font. Sizes by name, in `type.css`: 12/16 caption, 13/18 ui, 14/20 body, 16/22 heading, 24 a page's
title.

## Tailwind

The shell is styled with Tailwind v4 utilities (`src/tailwind.css`, through `@tailwindcss/vite`): its theme and
utilities, each in its cascade layer, with no global preflight. Utilities are made for the classes in the shell's code
and in `@assistant-ui/trajectory`'s transcript (`@source`).

The theme is the shell's tokens. Colours by name: shadcn's for the ones it has (`foreground` is `--fg`,
`muted-foreground` `--muted`, `muted` `--fill`, `border`, `ring`, `popover`, `accent` `--fill-hover`, `destructive`
`--danger-solid`), the shell's own for the rest (`text-ink-subtle`, `bg-subtle`, `border-line`, `bg-hover`,
`bg-danger-soft`...), and the kit's shared ones as `kit-*`. Steps are 4px (`p-4` is 16px). Type by its names
(`text-ui leading-ui`, `text-caption`), weights `font-normal` (400), `font-book` (450) and `font-medium` (500),
corners `rounded-xs` to `rounded-xl` and `rounded-full`, shadows `shadow-menu` and `shadow-dialog`. `dark:` is
`data-theme="dark"`. Breakpoints are where the layouts change: `max-desk:` is a phone or a narrow window (760px and
under), `desk:` the rest; `max-xs:`, `max-sm:`, `max-md:`, `max-lg:` are 480, 520, 560 and 600px and under. A value a
token covers is written with its name, never a palette value or a number.

A look used in many places is a constant beside its component, not a class in a stylesheet: `ghostButton`
(Button.tsx), `dialogActions` (Dialog.tsx), Menu's rows. `src/styles.css` holds what isn't utilities yet; it is
unlayered, so where both style one thing, its rule wins.

## Where the shell keeps its own

- The dark values are the shell's: Base's Alto set has light values only.
- `--ink-subtle` (#737373, #a3a3a3 in the dark) is darker than Base's, so quiet labels keep 4.5:1 against the ground.
- A control focused from the keyboard takes a 2px outline in a tone of the ink (`--ring`). It is not blue, and a
  pointer never shows it; without it the keyboard has no place on the page.

## Before a change lands

- Nothing above weight 500; no value a token covers written out.
- Controls are pills at 32px or 28px; panels take `--radius-lg`.
- One primary button; no shadow on anything that does not float.
- Looked at in light and dark, at a phone's width and a desktop's.
- Every new icon button has a tooltip; errors are red on the red wash.
