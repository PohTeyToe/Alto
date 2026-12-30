import type { AppFile } from "@alto-os/sdk";
import type { About } from "../backend/src/host";
import type { Edit } from "../shared/doc";

/**
 * One of the person's pages, as their list shows it: its file, and what the page says of itself (its name while it can't be asked).
 * `said`: what an edit it took says of one that is still by its name. The rest of that row is a guess.
 */
export type Listed = About & { file: AppFile; byName?: "waiting" | "unavailable"; said?: Pick<Edit, "parent" | "pinned"> };

/**
 * The pages as a tree, in the order a list shows them: each page's subpages under it, a step in for each level. A page
 * whose parent isn't among them (deleted, or someone else's) stands on its own.
 */
function tree(pages: Listed[]): (Listed & { depth: number })[] {
  const ids = new Set(pages.map((p) => p.file.actor));
  const children = new Map<string, Listed[]>();
  for (const p of pages) {
    const parent = p.parent && p.parent !== p.file.actor && ids.has(p.parent) ? p.parent : "";
    const group = children.get(parent);
    if (group) group.push(p);
    else children.set(parent, [p]);
  }
  const out: (Listed & { depth: number })[] = [];
  const seen = new Set<Listed>();
  const stack: { page: Listed; depth: number }[] = [];
  const add = (parent: string, depth: number) => {
    const group = children.get(parent);
    if (!group) return;
    children.delete(parent);
    for (let i = group.length - 1; i >= 0; i--) stack.push({ page: group[i]!, depth });
  };
  add("", 0);
  while (stack.length) {
    const { page, depth } = stack.pop()!;
    if (seen.has(page)) continue;
    seen.add(page);
    out.push({ ...page, depth });
    if (page.file.actor) add(page.file.actor, depth + 1);
  }
  // Pages that are each other's parents are under nothing that was reached: they are listed all the same.
  for (const p of pages) if (!seen.has(p)) out.push({ ...p, depth: 0 });
  return out;
}

/**
 * The rows every list of pages draws: the tree, held as it is until the last page has answered, with what each page says by
 * now. So no row moves under a press. `top`: it is held among the pinned. `without`: a page to leave out.
 */
export function laid({ pages, order }: { pages?: Listed[]; order?: Listed[] }, without?: string) {
  const current = new Map(pages?.map((p) => [p.file.address, p]));
  return tree((order ?? pages ?? []).filter((p) => !without || p.file.actor !== without)).map((p) => ({ ...(current.get(p.file.address) ?? p), depth: p.depth, top: p.pinned }));
}
export type Row = ReturnType<typeof laid>[number];

/** The pages this one is inside, outermost first. */
export function ancestors(pages: Listed[] | undefined, parent: string, file: string): Listed[] {
  const trail: Listed[] = [];
  while (trail.length < 6) {
    const at = pages?.find((p) => p.file.actor === parent);
    if (!at || at.file.actor === file || trail.includes(at)) break;
    trail.unshift(at);
    parent = at.parent;
  }
  return trail;
}

/** Whether it is known what a page is under: it said so, or took an edit that did. */
const placed = (p: Listed) => !p.byName || p.said?.parent !== undefined;
/**
 * Whether `page` can go under `to` for sure: `to` and every page that one is inside are placed, up to a page of its own, and
 * none of them is `page`. One that isn't placed may be inside `page`. Pages elsewhere don't matter.
 */
function canHold(pages: Map<string | undefined, Listed>, to: Listed, page: Listed, moving?: ReadonlySet<string>): boolean {
  const seen = new Set<Listed>();
  for (let at: Listed | undefined = to; at; at = at.parent && at.parent !== at.file.actor ? pages.get(at.parent) : undefined) {
    if (at.file.actor === page.file.actor || !placed(at) || seen.has(at) || moving?.has(at.file.actor!)) return false;
    seen.add(at);
  }
  return true;
}

export function canMove(list: Listed[] | undefined, page: Listed, parent: string, moving: ReadonlySet<string>): boolean {
  if (moving.has(page.file.actor!)) return false;
  if (!parent) return true;
  const pages = new Map(list?.map((p) => [p.file.actor, p]));
  const to = pages.get(parent);
  return !!to && canHold(pages, to, page, moving);
}

export function moveParents(rows: Row[], page: Listed) {
  const from = rows.findIndex((p) => p.file.address === page.file.address);
  let to = from + 1;
  while (to < rows.length && rows[to]!.depth > rows[from]!.depth) to++;
  const family = new Set(rows.slice(from, to).map((p) => p.file.actor));
  const pages = new Map(rows.map((p) => [p.file.actor, p]));
  const choices = rows.filter((p) => p.file.actor && !family.has(p.file.actor)).map((row) => ({ row, disabled: !canHold(pages, row, page) }));
  return { none: placed(page) && !pages.has(page.parent), choices };
}
