import type { IconSvgElement } from "@hugeicons/react";

/**
 * A Hugeicons icon filled, not outlined, as the marks of files and apps are: its `soft` parts light and under the rest, its
 * `full` ones solid, each by its place in it. The others stay lines on them. `light` is how a soft part gets light.
 */
export function filled(icon: IconSvgElement, { soft = [], full = [] }: { soft?: number[]; full?: number[] }, light: Record<string, string> = { opacity: "0.4" }): IconSvgElement {
  const parts = icon.map(([tag, drawn], i) => [tag, soft.includes(i) ? { ...drawn, fill: "currentColor", ...light } : full.includes(i) ? { ...drawn, fill: "currentColor" } : drawn] as const);
  return [...soft.map((i) => parts[i]!), ...parts.filter((_, i) => !soft.includes(i))] as unknown as IconSvgElement;
}
