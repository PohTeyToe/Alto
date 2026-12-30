// A Markdown heading's id as GitHub gives it, so a contents list written for GitHub works:
// "Q & A" is q--a, "Node.js" nodejs, "🚀 Launch" -launch.
import { characterEntities } from "character-entities";
import { fromTable } from "alto-ui/from-table";

const slug = (text: string) =>
  text
    .replace(/<[^<>]+>/g, "")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]*));/gi, (as, dec?: string, hex?: string, name?: string) => {
      if (name) return fromTable(characterEntities, name) ?? as;
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code > 0x10ffff ? "" : String.fromCodePoint(code);
    })
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]+/gu, "")
    .replace(/\s/g, "-") || "section";

/** Gives each heading in a document its unique GitHub id: "Plan", "Plan 1", "Plan" are plan, plan-1, plan-2. */
export function headingIds(): (text: string) => string {
  const used = new Set<string>();
  const ids = new Map<string, number>();
  return (text) => {
    const base = slug(text);
    let id = base;
    for (let n = ids.get(base) ?? 1; used.has(id); n++) {
      id = `${base}-${n}`;
      ids.set(base, n + 1);
    }
    used.add(id);
    return id;
  };
}
