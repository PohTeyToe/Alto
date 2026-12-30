// The kit in an app that has no build step: the two files every app made in Alto starts with. /kit.css is the kit's own
// CSS (packages/ui/src/kit), as far as the design guide the assistant reads uses it (skills/design.md): the classes in its
// examples, no others. /icons.svg is the Hugeicons it names. So a change to the kit is in the next app made, and a guide
// that names a class or an icon that isn't there fails the build. Geist is not in them: Alto serves its files on every
// app's origin (packages/ui/vite.js).
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { stylesheet } from "./kit-css.ts";

const GUIDE = resolve(import.meta.dirname, "../../workers/dashboard/src/lib/skills/design.md");

type Shape = [tag: string, attributes: Record<string, string | number>];

/** Attributes as SVG has them; a hundredth of a pixel is as fine as a path needs. */
const said = (attributes: [string, string | number][]) =>
  attributes.map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${k === "d" ? String(v).replace(/\d+\.\d{3,}/g, (n) => String(+(+n).toFixed(2))) : v}"`).join(" ");

async function sprite(guide: string): Promise<string> {
  const names = /```icons\n([\s\S]*?)```/.exec(guide)![1]!.trim().split(/\s+/);
  const unknown = [...guide.matchAll(/icons\.svg#([\w-]+)/g)].map((m) => m[1]!).filter((n) => n !== "name" && !names.includes(n));
  if (unknown.length) throw new Error(`skills/design.md uses icons it doesn't list: ${unknown.join(", ")}`);
  const folder = dirname(fileURLToPath(import.meta.resolve("@hugeicons/core-free-icons")));
  const symbols = await Promise.all(
    names.map(async (name) => {
      const file = `${name.replace(/(^|-)(\w)/g, (_, _dash, c: string) => c.toUpperCase())}Icon.js`;
      const { default: shapes } = (await import(join(folder, file))) as { default: Shape[] };
      // What all its shapes share, their line, is said once.
      const shared = Object.entries(shapes[0]![1]).filter(([k, v]) => k !== "d" && k !== "key" && shapes.every(([, a]) => a[k] === v));
      const drawn = shapes.map(([tag, a]) => `<${tag} ${said(Object.entries(a).filter(([k]) => k !== "key" && !shared.some(([s]) => s === k)))}/>`);
      return `<symbol id="${name}" viewBox="0 0 24 24" ${said([...(shared.some(([k]) => k === "fill") ? [] : [["fill", "none"] as [string, string]]), ...shared])}>${drawn.join("")}</symbol>`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`;
}

/** The kit's files by path, and the ones they were made from. */
export async function makeAppKit(): Promise<{ kit: Record<string, string>; from: string[] }> {
  const from = [GUIDE];
  const guide = readFileSync(GUIDE, "utf8");
  return { kit: { "/kit.css": stylesheet(guide, from), "/icons.svg": await sprite(guide) }, from };
}

/** `virtual:app-kit`: the kit's files by path. */
export function appKit(): Plugin {
  const id = "virtual:app-kit";
  return {
    name: "alto-app-kit",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    async load(source) {
      if (source !== `\0${id}`) return;
      const { kit, from } = await makeAppKit();
      for (const file of from) this.addWatchFile(file);
      return `export default ${JSON.stringify(kit)};`;
    },
  };
}
