/**
 * Review blocks: an API-signature diff and an architecture diagram that nom writes as data in a message, and nomOS
 * draws natively (apps/web/src/components/review-blocks/). Authored as a fenced code block whose language says which,
 * with JSON inside:
 *
 *   ```nomos-api-diff            ```nomos-diagram
 *   { "title": …, "packages": … } { "label": …, "nodes": …, "edges": … }
 *   ```                          ```
 *
 * The same JSON is a review item's `api-diff` or `diagram` file (`nomos review attach --api-diff diff.json`), and the
 * CLI writes the fence for `nomos reply … --api-diff diff.json --diagram flow.json`. Where nothing draws it (Slack,
 * push notifications, previews, the desktop app's notifications), `plainReviewBlocks` swaps each block for text.
 * The diagram's data is the harness-sdk docs' <Diagram> (apps/docs/src/components/diagrams/diagram.tsx), as JSON.
 * Pure and relative-import only, so the server, the CLI and the web app share it.
 */

export const API_DIFF_LANG = "nomos-api-diff";
export const DIAGRAM_LANG = "nomos-diagram";
export const REVIEW_BLOCK_LANGS = [API_DIFF_LANG, DIAGRAM_LANG] as const;
export type ReviewBlockLang = (typeof REVIEW_BLOCK_LANGS)[number];
export const isReviewBlockLang = (lang: string): lang is ReviewBlockLang => (REVIEW_BLOCK_LANGS as readonly string[]).includes(lang);

// ── API diff ──────────────────────────────────────────────────────────────────────────────

export const API_CHANGE_STATUSES = ["added", "removed", "changed"] as const;
export type ApiChangeStatus = (typeof API_CHANGE_STATUSES)[number];
export const API_LANGUAGES = ["ts", "py"] as const;
export type ApiLanguage = (typeof API_LANGUAGES)[number];

export type ApiChange = {
  status: ApiChangeStatus;
  /** What changed: `DurableAGUI`, `DurableAGUI.routes`, `POST /agent`, `[postgres]`. */
  symbol: string;
  /** function, class, method, type, interface, const, route, extra, module, … (free text, short). */
  kind?: string;
  /** The signature before (removed, changed). */
  before?: string;
  /** The signature after (added, changed). */
  after?: string;
  /** A sub-heading inside its package ("Routes", "Thread stores"); changes with the same group sit together. */
  group?: string;
  note?: string;
};

export type ApiPackage = {
  /** `@assistant-ui/react-ag-ui`, `assistant-stream`. */
  name: string;
  language?: ApiLanguage;
  /** Where it's published; defaults from the language (npm, PyPI). */
  registry?: string;
  visibility?: "public" | "internal";
  /** A line about the package as a whole ("No export changes; behavior only: …"). */
  note?: string;
  changes: ApiChange[];
};

export type ApiDiff = {
  kind?: "api-diff";
  title?: string;
  /** What it compares: `assistant-ui/assistant-ui#10422`, `v0.11..v0.12`. */
  source?: string;
  note?: string;
  packages: ApiPackage[];
};

// ── Diagram ───────────────────────────────────────────────────────────────────────────────

export const DIAGRAM_ICONS = [
  "bot",
  "boxes",
  "browser",
  "client",
  "cloud",
  "cpu",
  "database",
  "disk",
  "globe",
  "key",
  "layers",
  "lock",
  "monitor",
  "network",
  "phone",
  "pin",
  "route",
  "server",
  "shield",
  "timer",
  "user",
  "webhook",
  "zap",
] as const;
export type DiagramIcon = (typeof DIAGRAM_ICONS)[number];
export type DiagramSide = "top" | "right" | "bottom" | "left";
export type DiagramPoint = [number, number];

export type DiagramNode = {
  id: string;
  x: number;
  y: number;
  /** Default 180. */
  w?: number;
  /** Default 56 with a subtitle, 44 without. */
  h?: number;
  title: string;
  subtitle?: string;
  icon?: DiagramIcon;
  /** Ours (what the change ships): an accent-tinted box. */
  product?: boolean;
  /** A stack of identical boxes ("N workers"); true is 3 layers. */
  stack?: boolean | number;
  /** A small pill on the top edge: "owner", "× N". */
  badge?: string;
  /** Gone or idle: dashed and dimmed. */
  faded?: boolean;
};

export type DiagramGroup = { id: string; x: number; y: number; w: number; h: number; title: string; product?: boolean };

export type DiagramEdge = {
  from: string;
  to: string;
  label?: string;
  via?: DiagramPoint[];
  fromSide?: DiagramSide;
  toSide?: DiagramSide;
  step?: number;
  offset?: number;
  both?: boolean;
  dashed?: boolean;
  highlight?: boolean;
  faded?: boolean;
  labelAt?: DiagramPoint;
};

export type DiagramLegendItem = { label: string; kind: "product" | "node" | "edge" | "highlight" | "dashed" | "boundary" };

export type Diagram = {
  kind?: "diagram";
  /** Required: full sentences saying what the picture shows (its alt text, and the text where it can't be drawn). */
  label: string;
  title?: string;
  nodes: DiagramNode[];
  edges?: DiagramEdge[];
  groups?: DiagramGroup[];
  legend?: DiagramLegendItem[];
  caption?: string;
};

// ── Checking ──────────────────────────────────────────────────────────────────────────────

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** JSON text (or a value) as an API diff, checked; the error says what's wrong and where. */
export function checkApiDiff(input: unknown): Checked<ApiDiff> {
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch (e) {
      return fail(`Not JSON: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!isObj(raw)) return fail("An API diff is a JSON object with packages.");
  if (raw.kind !== undefined && raw.kind !== "api-diff") return fail(`kind is "api-diff", not ${JSON.stringify(raw.kind)}.`);
  if (!Array.isArray(raw.packages) || !raw.packages.length) return fail("packages: a list of packages, at least one.");
  const packages: ApiPackage[] = [];
  for (const [i, p] of raw.packages.entries()) {
    const at = `packages[${i}]`;
    if (!isObj(p)) return fail(`${at} is an object.`);
    const name = str(p.name);
    if (!name) return fail(`${at}.name is required.`);
    if (p.language !== undefined && !API_LANGUAGES.includes(p.language as ApiLanguage)) return fail(`${at}.language is ${API_LANGUAGES.join(" or ")}.`);
    if (p.visibility !== undefined && p.visibility !== "public" && p.visibility !== "internal") return fail(`${at}.visibility is public or internal.`);
    const changesIn = p.changes ?? [];
    if (!Array.isArray(changesIn)) return fail(`${at}.changes is a list.`);
    const changes: ApiChange[] = [];
    for (const [j, c] of changesIn.entries()) {
      const cat = `${at}.changes[${j}]`;
      if (!isObj(c)) return fail(`${cat} is an object.`);
      if (!API_CHANGE_STATUSES.includes(c.status as ApiChangeStatus)) return fail(`${cat}.status is ${API_CHANGE_STATUSES.join(", ")}.`);
      const symbol = str(c.symbol);
      if (!symbol) return fail(`${cat}.symbol is required.`);
      for (const k of ["kind", "before", "after", "group", "note"] as const) if (c[k] !== undefined && typeof c[k] !== "string") return fail(`${cat}.${k} is text.`);
      const status = c.status as ApiChangeStatus;
      if (status === "changed" && (!str(c.before) || !str(c.after))) return fail(`${cat}: a changed symbol has both before and after.`);
      changes.push({
        status,
        symbol,
        ...(str(c.kind) && { kind: str(c.kind) }),
        ...(str(c.before) && status !== "added" && { before: c.before as string }),
        ...(str(c.after) && status !== "removed" && { after: c.after as string }),
        ...(str(c.group) && { group: str(c.group) }),
        ...(str(c.note) && { note: str(c.note) }),
      });
    }
    if (!changes.length && !str(p.note)) return fail(`${at} has no changes: give a note saying so ("No export changes").`);
    packages.push({
      name,
      ...(p.language !== undefined && { language: p.language as ApiLanguage }),
      ...(str(p.registry) && { registry: str(p.registry) }),
      ...(p.visibility !== undefined && { visibility: p.visibility as "public" | "internal" }),
      ...(str(p.note) && { note: str(p.note) }),
      changes,
    });
  }
  return {
    ok: true,
    value: {
      kind: "api-diff",
      ...(str(raw.title) && { title: str(raw.title) }),
      ...(str(raw.source) && { source: str(raw.source) }),
      ...(str(raw.note) && { note: str(raw.note) }),
      packages,
    },
  };
}

const SIDES = ["top", "right", "bottom", "left"];
const LEGEND_KINDS = ["product", "node", "edge", "highlight", "dashed", "boundary"];
const point = (v: unknown): v is DiagramPoint => Array.isArray(v) && v.length === 2 && num(v[0]) !== undefined && num(v[1]) !== undefined;

/** JSON text (or a value) as a diagram, checked: ids unique, every edge's ends known. */
export function checkDiagram(input: unknown): Checked<Diagram> {
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch (e) {
      return fail(`Not JSON: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!isObj(raw)) return fail("A diagram is a JSON object with label, nodes and edges.");
  if (raw.kind !== undefined && raw.kind !== "diagram") return fail(`kind is "diagram", not ${JSON.stringify(raw.kind)}.`);
  const label = str(raw.label);
  if (!label) return fail("label is required: full sentences saying what the diagram shows.");
  if (!Array.isArray(raw.nodes) || !raw.nodes.length) return fail("nodes: a list of boxes, at least one.");
  const ids = new Set<string>();
  const groups: DiagramGroup[] = [];
  for (const [i, g] of (Array.isArray(raw.groups) ? raw.groups : []).entries()) {
    const at = `groups[${i}]`;
    if (!isObj(g)) return fail(`${at} is an object.`);
    const id = str(g.id);
    const title = str(g.title);
    if (!id || !title) return fail(`${at} needs id and title.`);
    const [x, y, w, h] = [num(g.x), num(g.y), num(g.w), num(g.h)];
    if (x === undefined || y === undefined || w === undefined || h === undefined || w <= 0 || h <= 0) return fail(`${at} needs x, y, w and h (numbers, w and h above 0).`);
    if (ids.has(id)) return fail(`Two boxes are called "${id}".`);
    ids.add(id);
    groups.push({ id, x, y, w, h, title, ...(g.product === true && { product: true }) });
  }
  const nodes: DiagramNode[] = [];
  for (const [i, n] of raw.nodes.entries()) {
    const at = `nodes[${i}]`;
    if (!isObj(n)) return fail(`${at} is an object.`);
    const id = str(n.id);
    const title = str(n.title);
    if (!id || !title) return fail(`${at} needs id and title.`);
    const [x, y] = [num(n.x), num(n.y)];
    if (x === undefined || y === undefined) return fail(`${at} (${id}) needs x and y.`);
    if (ids.has(id)) return fail(`Two boxes are called "${id}".`);
    ids.add(id);
    if (n.icon !== undefined && !DIAGRAM_ICONS.includes(n.icon as DiagramIcon)) return fail(`${at}.icon is one of ${DIAGRAM_ICONS.join(", ")}.`);
    const w = num(n.w);
    const h = num(n.h);
    nodes.push({
      id,
      x,
      y,
      title,
      ...(w !== undefined && w > 0 && { w }),
      ...(h !== undefined && h > 0 && { h }),
      ...(str(n.subtitle) && { subtitle: str(n.subtitle) }),
      ...(n.icon !== undefined && { icon: n.icon as DiagramIcon }),
      ...(n.product === true && { product: true }),
      ...((n.stack === true || (num(n.stack) ?? 0) > 1) && { stack: n.stack === true ? true : Math.min(6, Math.round(n.stack as number)) }),
      ...(str(n.badge) && { badge: str(n.badge) }),
      ...(n.faded === true && { faded: true }),
    });
  }
  const edges: DiagramEdge[] = [];
  for (const [i, e] of (Array.isArray(raw.edges) ? raw.edges : []).entries()) {
    const at = `edges[${i}]`;
    if (!isObj(e)) return fail(`${at} is an object.`);
    const from = str(e.from);
    const to = str(e.to);
    if (!from || !to) return fail(`${at} needs from and to.`);
    for (const end of [from, to]) if (!ids.has(end)) return fail(`${at} goes to "${end}", which isn't a node or group.`);
    if (e.via !== undefined && (!Array.isArray(e.via) || !e.via.every(point))) return fail(`${at}.via is a list of [x, y] points.`);
    for (const k of ["fromSide", "toSide"] as const) if (e[k] !== undefined && !SIDES.includes(e[k] as string)) return fail(`${at}.${k} is top, right, bottom or left.`);
    if (e.labelAt !== undefined && !point(e.labelAt)) return fail(`${at}.labelAt is an [x, y] point.`);
    edges.push({
      from,
      to,
      ...(str(e.label) && { label: str(e.label) }),
      ...(Array.isArray(e.via) && e.via.length && { via: e.via as DiagramPoint[] }),
      ...(e.fromSide !== undefined && { fromSide: e.fromSide as DiagramSide }),
      ...(e.toSide !== undefined && { toSide: e.toSide as DiagramSide }),
      ...(num(e.step) !== undefined && { step: num(e.step) }),
      ...(num(e.offset) !== undefined && { offset: num(e.offset) }),
      ...(e.both === true && { both: true }),
      ...(e.dashed === true && { dashed: true }),
      ...(e.highlight === true && { highlight: true }),
      ...(e.faded === true && { faded: true }),
      ...(e.labelAt !== undefined && { labelAt: e.labelAt as DiagramPoint }),
    });
  }
  const legend: DiagramLegendItem[] = [];
  for (const l of Array.isArray(raw.legend) ? raw.legend : []) {
    if (!isObj(l) || !str(l.label) || !LEGEND_KINDS.includes(l.kind as string)) return fail(`legend items are { label, kind: ${LEGEND_KINDS.join("|")} }.`);
    legend.push({ label: str(l.label)!, kind: l.kind as DiagramLegendItem["kind"] });
  }
  return {
    ok: true,
    value: {
      kind: "diagram",
      label,
      ...(str(raw.title) && { title: str(raw.title) }),
      nodes,
      ...(edges.length && { edges }),
      ...(groups.length && { groups }),
      ...(legend.length && { legend }),
      ...(str(raw.caption) && { caption: str(raw.caption) }),
    },
  };
}

export type ReviewBlock = { lang: typeof API_DIFF_LANG; value: ApiDiff } | { lang: typeof DIAGRAM_LANG; value: Diagram };

/** A fenced block's language and body as a review block; an error when it's one but doesn't check out. */
export function checkReviewBlock(lang: ReviewBlockLang, body: string): Checked<ReviewBlock> {
  if (lang === API_DIFF_LANG) {
    const r = checkApiDiff(body);
    return r.ok ? { ok: true, value: { lang, value: r.value } } : r;
  }
  const r = checkDiagram(body);
  return r.ok ? { ok: true, value: { lang, value: r.value } } : r;
}

/** Which block a JSON payload is, from its `kind` or its shape (packages: an API diff; nodes: a diagram). */
export function payloadLang(value: unknown): ReviewBlockLang | undefined {
  if (!isObj(value)) return undefined;
  if (value.kind === "api-diff" || (value.kind === undefined && Array.isArray(value.packages))) return API_DIFF_LANG;
  if (value.kind === "diagram" || (value.kind === undefined && Array.isArray(value.nodes))) return DIAGRAM_LANG;
  return undefined;
}

/** A checked block as the fence nom writes in a message (the JSON pretty, so it reads in a plain client too). */
export function reviewBlockFence(block: ReviewBlock): string {
  return `\`\`\`${block.lang}\n${JSON.stringify(block.value, null, 2)}\n\`\`\``;
}

// ── Text where nothing draws them ─────────────────────────────────────────────────────────

const STATUS_MARK: Record<ApiChangeStatus, string> = { added: "+", removed: "-", changed: "~" };
export const registryOf = (p: Pick<ApiPackage, "registry" | "language">) => p.registry ?? (p.language === "py" ? "PyPI" : p.language === "ts" ? "npm" : undefined);

/** Counts of a diff's changes by status. */
export function apiDiffCounts(d: ApiDiff | ApiPackage[]): Record<ApiChangeStatus, number> {
  const out = { added: 0, removed: 0, changed: 0 };
  for (const p of Array.isArray(d) ? d : d.packages) for (const c of p.changes) out[c.status]++;
  return out;
}

const countsText = (c: Record<ApiChangeStatus, number>) =>
  (API_CHANGE_STATUSES.filter((s) => c[s]).map((s) => `${c[s]} ${s}`).join(", ") || "no changes");

/** One line: "API diff: <title> (14 added, 1 changed)". */
export function apiDiffSummary(d: ApiDiff): string {
  return `API diff${d.title ? `: ${d.title}` : ""} (${countsText(apiDiffCounts(d))})`;
}

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ").replace(/\(\s+/g, "(").replace(/,?\s+\)/g, ")").replace(/\s+/g, " ").trim();

/** The diff as markdown text: a heading line, then per package a line and a diff-style code block. */
export function apiDiffText(d: ApiDiff): string {
  const parts = [`**${apiDiffSummary(d)}**${d.source ? ` · ${d.source}` : ""}`];
  if (d.note) parts.push(d.note);
  for (const p of d.packages) {
    const meta = [registryOf(p), p.visibility].filter(Boolean).join(", ");
    parts.push(`${p.name}${meta ? ` (${meta})` : ""}${p.changes.length ? `: ${countsText(apiDiffCounts([p]))}` : ""}${p.note ? `. ${p.note}` : ""}`);
    if (!p.changes.length) continue;
    const lines: string[] = [];
    for (const c of p.changes) {
      const sig = (s?: string) => oneLine(s ?? c.symbol);
      if (c.status === "changed") lines.push(`- ${sig(c.before)}`, `+ ${sig(c.after)}`);
      else lines.push(`${STATUS_MARK[c.status]} ${sig(c.status === "removed" ? c.before : c.after)}`);
    }
    // A plain fence: Slack shows a language tag as text.
    parts.push(`\`\`\`\n${lines.join("\n")}\n\`\`\``);
  }
  return parts.join("\n\n");
}

/** The diagram as text: its label, then each edge as "A → B: label". */
export function diagramText(d: Diagram): string {
  const name = new Map<string, string>([...(d.groups ?? []).map((g) => [g.id, g.title] as const), ...d.nodes.map((n) => [n.id, n.title] as const)]);
  const edges = [...(d.edges ?? [])].sort((a, b) => (a.step ?? Infinity) - (b.step ?? Infinity));
  const lines = edges.map((e) => `- ${e.step !== undefined ? `${e.step}. ` : ""}${name.get(e.from)} ${e.both ? "↔" : "→"} ${name.get(e.to)}${e.label ? `: ${e.label}` : ""}`);
  return [`**Diagram${d.title ? `: ${d.title}` : ""}.** ${d.label}`, ...(lines.length ? [lines.join("\n")] : [])].join("\n\n");
}

/** One line for a block: what a preview or a push says instead of it. */
export function reviewBlockLine(block: ReviewBlock): string {
  return block.lang === API_DIFF_LANG ? apiDiffSummary(block.value) : `Diagram: ${block.value.title ?? block.value.label}`;
}

const FENCE_RE = /^[ \t]{0,3}(```|~~~)[ \t]*(nomos-api-diff|nomos-diagram)[ \t]*\n([\s\S]*?)\n[ \t]{0,3}\1[ \t]*$/gm;

/**
 * Markdown with each review block swapped for text: `"text"` (markdown: Slack, a plain client) or `"line"` (one short
 * line: previews, pushes). A block that doesn't check out stays as it was written.
 */
export function plainReviewBlocks(markdown: string, mode: "text" | "line" = "text"): string {
  if (!markdown.includes("nomos-")) return markdown;
  return markdown.replace(FENCE_RE, (whole, _fence: string, lang: ReviewBlockLang, body: string) => {
    const r = checkReviewBlock(lang, body);
    if (!r.ok) return whole;
    if (mode === "line") return reviewBlockLine(r.value);
    return r.value.lang === API_DIFF_LANG ? apiDiffText(r.value.value) : diagramText(r.value.value);
  });
}
