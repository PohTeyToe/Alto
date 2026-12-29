// One of Home's backgrounds (src/lib/theme.ts), to pick: its colours, still, in the theme's look, over its name. A radio,
// so in a group the arrow keys move the choice, and it shows at once. A new tab's page has them in the panel that
// changes it (shell/tabs/NewTabPane.tsx).
import { useSyncExternalStore } from "react";
import { bgColors, bgGradient } from "alto-ui/kit/bg-colors";
import { background, onThemeChanged, setBackground, shellScheme, type BACKGROUNDS } from "../../lib/theme";

/** `group`: the name its radios share, one to a group. A thin ring is around the picked one, and a fainter one around the one under the pointer. */
export function BackgroundChoice({ choice, group }: { choice: (typeof BACKGROUNDS)[number]; group: string }) {
  const picked = useSyncExternalStore(onThemeChanged, background) === choice.value;
  const dark = useSyncExternalStore(onThemeChanged, shellScheme) === "dark";
  return (
    <label className="group relative grid gap-1.5 text-muted-foreground text-ui leading-ui text-center cursor-pointer has-checked:text-ink">
      <input type="radio" className="absolute opacity-0 pointer-events-none" name={group} checked={picked} onChange={() => setBackground(choice.value)} />
      <span
        className="bg-background aspect-[16/10] rounded-md [--edge:var(--border)] [box-shadow:0_0_0_1px_var(--edge)] [transition:box-shadow_80ms_ease-out] group-[:is(:hover,:has(:focus-visible))]:[--edge:color-mix(in_srgb,var(--kit-ink-3)_60%,transparent)] group-has-checked:[--edge:var(--kit-ink-3)]!"
        style={choice.value === "none" ? undefined : { background: bgGradient(bgColors(choice.value, dark)) }}
      />
      {choice.label}
    </label>
  );
}
