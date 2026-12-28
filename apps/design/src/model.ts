import { z } from "zod";

const key = z.string().regex(/^[a-zA-Z0-9_-][\w.-]{0,79}$/).refine((s) => !(s in Object.prototype));
const kinds = ["board", "box", "text", "button", "input", "image", "calendar", "date", "popover", "instance"] as const;
export type Kind = typeof kinds[number];
const dimensions = z.number().int().min(64).max(4096);
const coord = z.number().int().min(-1_000_000).max(1_000_000);
const position = z.strictObject({ x: coord, y: coord, width: dimensions, height: dimensions });
const styleNames = new Set(("display flex flexDirection flexWrap flexGrow flexShrink flexBasis alignSelf alignItems alignContent justifyContent gap rowGap columnGap padding paddingTop paddingRight paddingBottom paddingLeft margin marginTop marginBottom marginLeft marginRight width height minWidth minHeight maxWidth maxHeight background backgroundColor color borderRadius border borderWidth borderStyle borderColor opacity boxShadow fontSize fontFamily fontWeight fontStyle textAlign textTransform textDecoration lineHeight letterSpacing whiteSpace objectFit aspectRatio overflow").split(" "));
const cssFunctions = new Set([
  "calc", "min", "max", "clamp", "fit-content",
  "rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "light-dark",
  "linear-gradient", "radial-gradient", "conic-gradient", "repeating-linear-gradient", "repeating-radial-gradient", "repeating-conic-gradient",
]);
const css = z.union([
  z.number().min(-10000).max(10000),
  z.string().min(1).max(200).regex(/^[\w #$%.,()+/'"-]+$/)
    .refine((s) => !/\d{6}|\d[eE][+-]?\d/.test(s.replace(/#[a-f0-9]{3,8}/gi, "")))
    .refine((s) => [...s.matchAll(/([\w-]+)\s*\(/g)].every(([, name]) => cssFunctions.has(name!.toLowerCase())), "Use colors, gradients or sizing functions."),
]);
const styleKey = z.string().refine((k) => styleNames.has(k));
const style = z.record(styleKey, css);
const picture = z.string().max(400000).regex(/^data:image\/(png|jpeg|webp|gif);base64,[\w+/]+=*$/);
const fields = z.strictObject({
  name: z.string().trim().min(1).max(100),
  text: z.string().max(16000),
  src: picture.optional(),
  frame: position.optional(),
  component: z.boolean().optional(),
  source: key.optional(),
  bind: key.optional(),
  to: key.optional(),
  input: z.enum(["text", "email", "password"]).optional(),
});
const base = fields.extend({ id: key, kind: z.enum(kinds), style });
export type Layer = z.infer<typeof base> & { children: Layer[] };
export type Frame = z.infer<typeof position>;
export type Style = Layer["style"];
export const container = (n: Layer) => n.kind === "board" || n.kind === "box";
const layer = (depth: number): z.ZodType<Layer> => base.extend({
  children: depth === 0 ? z.array(z.never()).max(0) : z.array(layer(depth - 1)).max(1000),
});
const node = layer(20);
const values = z.record(key, z.string().max(16000));
const design = z.strictObject({
  boards: z.array(node).max(100),
  tokens: z.record(key, css),
  data: values,
});
export type Design = z.infer<typeof design>;
export const blank = (): Design => ({ boards: [], tokens: {}, data: {} });
export const uid = () => crypto.randomUUID();
export const layers = (nodes: Layer[]): Layer[] => nodes.flatMap((n) => [n, ...layers(n.children)]);
export function locate(doc: Design, id: string) {
  const board = doc.boards.find((n) => n.id === id || layers(n.children).some((c) => c.id === id));
  if (!board) throw new Error("Layer not found. Read the design again.");
  const parent = layers([board]).find((n) => n.children.some((child) => child.id === id));
  const siblings = parent?.children ?? doc.boards;
  const index = siblings.findIndex((n) => n.id === id);
  return { board, parent, siblings, index, node: siblings[index]! };
}

export function make(kind: Kind, name: string, props: Partial<Layer> = {}): Layer {
  return { id: uid(), kind, name, text: "", style: {}, children: [], ...props };
}

export function artboard(doc: Design, name: string, width = 390, height = 844, children: Layer[] = []) {
  return make("board", name, {
    frame: { x: right(doc), y: 0, width, height },
    style: { display: "flex", flexDirection: "column", gap: 16, padding: 24, background: "#ffffff", color: "#191922" },
    children,
  });
}

const right = (doc: Design) => Math.max(0, ...doc.boards.map(({ frame: f }) => f!.x + f!.width + 80));
export function duplicate(doc: Design, id: string) {
  const { node, parent, index } = locate(doc, id);
  const copy: Layer = JSON.parse(JSON.stringify(node));
  const children = layers([copy]);
  const ids = new Map(children.map((n) => [n.id, uid()]));
  for (const n of children) {
    n.id = ids.get(n.id)!;
    if (n.source) n.source = ids.get(n.source) ?? n.source;
    if (n.to) n.to = ids.get(n.to) ?? n.to;
  }
  copy.name = copy.name.slice(0, 95) + " copy";
  if (copy.frame) copy.frame.x = right(doc);
  return { type: "insert" as const, parent: parent?.id ?? null, index: parent ? index + 1 : doc.boards.length, node: copy };
}

const place = { parent: key.nullable(), index: z.number().int().min(0).max(1000).optional() };
const op = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("insert"), ...place, node }),
  z.strictObject({ type: z.literal("move"), id: key, ...place }),
  z.strictObject({ type: z.literal("remove"), id: key }),
  z.strictObject({ type: z.literal("style"), id: key, style: z.record(styleKey, css.nullable()) }),
  z.strictObject({ type: z.literal("set"), id: key, fields: fields.partial().extend({ bind: key.nullish(), to: key.nullish() }) }),
  z.strictObject({ type: z.literal("token"), key, value: css.nullable() }),
  z.strictObject({ type: z.literal("data"), values }),
]);
export type Op = z.infer<typeof op>;
const batch = z.array(op).min(1).max(200);
const maxBytes = 750_000;

function checkSize(value: unknown) {
  if (new TextEncoder().encode(JSON.stringify(value)).length > maxBytes) throw new Error("The design or change exceeds 750 KB. Use smaller images or fewer layers.");
}

export function readDesign(input: unknown): Design {
  checkSize(input);
  const doc = design.parse(input);
  const list = layers(doc.boards);
  if (list.length > 1000) throw new Error("A design holds up to 1,000 layers.");
  const byId = new Map(list.map((n) => [n.id, n]));
  if (byId.size !== list.length) throw new Error("Every layer needs a unique ID.");
  let rendered = 0;
  let characters = 2_000_000;
  function visit(n: Layer, depth: number) {
    if (depth > 20) throw new Error("Too many nested layers or circular instances.");
    if (n.kind !== "instance" && ++rendered > 2500) throw new Error("A design can display up to 2,500 layers including component contents.");
    characters -= (n.src?.length ?? 0) + (n.bind ? doc.data[n.bind]?.length ?? 0 : n.text.length);
    if (characters < 0) throw new Error("Too much repeated content. Use fewer instances or smaller images.");
    if ((depth === 0) !== (n.kind === "board") || (n.kind === "board") !== !!n.frame) throw new Error("Only artboards go on the canvas.");
    if (!container(n) && n.children.length) throw new Error("Add children to an artboard or container.");
    if (container(n) && (n.text || n.bind)) throw new Error("Add a text layer inside this container.");
    if (n.input && n.kind !== "input") throw new Error("An input type belongs on an input layer.");
    if ((n.kind === "image") !== !!n.src) throw new Error("Choose a PNG, WebP, GIF or JPEG for the image.");
    if (n.to && (n.kind !== "button" || byId.get(n.to)?.kind !== "board")) throw new Error("Choose an existing artboard for the button.");
    if (n.bind && !Object.hasOwn(doc.data, n.bind)) throw new Error("This data field is in use or missing.");
    if (n.component && (n.kind === "board" || n.kind === "instance")) throw new Error("Choose a layer as the component.");
    if ((n.kind === "instance") !== !!n.source) throw new Error("Only instances have a component source.");
    for (const v of Object.values(n.style)) {
      if (typeof v === "string" && v.startsWith("$") && !Object.hasOwn(doc.tokens, v.slice(1))) throw new Error("This design token is in use or missing.");
    }
    if (n.source) {
      const source = byId.get(n.source);
      if (!source?.component) throw new Error("This component is missing or still in use.");
      visit(source, depth + 1);
    }
    for (const child of n.children) visit(child, depth + 1);
  }
  for (const board of doc.boards) visit(board, 0);
  return doc;
}

export function apply(doc: Design, changes: Op[]): Design {
  checkSize(changes);
  const next: Design = JSON.parse(JSON.stringify(doc));
  for (const change of batch.parse(changes)) {
    if (change.type === "data") next.data = change.values;
    else if (change.type === "token") {
      if (change.value === null) delete next.tokens[change.key];
      else next.tokens[change.key] = change.value;
    } else if (change.type === "insert" || change.type === "move") {
      const from = change.type === "move" ? locate(next, change.id) : null;
      const n = change.type === "insert" ? change.node : from!.node;
      if (from) from.siblings.splice(from.index, 1);
      const dest = change.parent === null ? next.boards : locate(next, change.parent).node.children;
      dest.splice(change.index ?? dest.length, 0, n);
    } else {
      const { node, siblings, index } = locate(next, change.id);
      if (change.type === "remove") siblings.splice(index, 1);
      else if (change.type === "set") {
        const { bind, to, ...rest } = change.fields;
        Object.assign(node, rest);
        if (bind === null) delete node.bind;
        else if (bind) node.bind = bind;
        if (to === null) delete node.to;
        else if (to) node.to = to;
      } else for (const [k, v] of Object.entries(change.style)) {
        if (v === null) delete node.style[k];
        else node.style[k] = v;
      }
    }
  }
  return readDesign(next);
}
