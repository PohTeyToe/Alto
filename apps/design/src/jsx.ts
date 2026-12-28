import { checkSize, layers, make, picture, uid, type Design, type Kind, type Layer, type Op, type Style } from "./model";

const tags: Record<Kind, string> = {
  box: "div", text: "span", board: "Artboard", button: "button", input: "input", image: "img",
  calendar: "Calendar", date: "DatePicker", popover: "Popover", instance: "Instance",
};
export const syntax = 'Paste expanded Paper JSX with layer-name and inline styles. Send Paper variables as tokens. Use div, span, button, input, img (inline PNG, JPEG, GIF or WebP), Calendar, DatePicker, Popover and Instance. Attributes are quoted strings: id, name, src, alt, placeholder, type, to (target artboard ID), bind (data key), source (component ID), component="true". Use style={{display: "flex", gap: 12, color: "$accent"}} with literal strings or numbers. No scripts, spreads, event handlers or arbitrary expressions.';

export function editable(n: Layer, assets: Design["assets"] = {}): string {
  const attrs = {
    id: n.id, name: n.name, ...n.frame && Object.fromEntries(Object.entries(n.frame).map(([k, v]) => [k, String(v)])),
    hidden: n.hidden ? "true" : undefined, locked: n.locked ? "true" : undefined,
    src: n.src && (assets[n.src] ?? n.src), fill: n.fill && (assets[n.fill] ?? n.fill),
    alt: n.kind === "image" ? n.text : undefined, placeholder: n.kind === "input" ? n.text : undefined,
    type: n.input, to: n.to, source: n.source, component: n.component ? "true" : undefined, bind: n.bind,
  };
  const start = "<" + tags[n.kind] + Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => " " + k + "={" + JSON.stringify(v) + "}").join("") + " style={" + JSON.stringify(n.style) + "}";
  const content = n.children.map((child) => editable(child, assets)).join("") || (n.text && !["input", "image"].includes(n.kind) ? "{" + JSON.stringify(n.text) + "}" : "");
  return start + (content ? ">" + content + "</" + tags[n.kind] + ">" : " />");
}

export function parseJsx(input: string): Layer[] {
  if (typeof input !== "string" || input.length > 650000) throw new Error("Send up to 650,000 characters of JSX.");
  let at = 0;
  let count = 0;
  function fail(): never {
    throw new Error("Unsupported JSX at character " + (at + 1) + ". " + syntax);
  }
  function match(pattern: RegExp) {
    pattern.lastIndex = at;
    const m = pattern.exec(input);
    if (!m) return "";
    at = pattern.lastIndex;
    return m[0];
  }
  const space = () => match(/\s+/y);
  const expect = (s: string) => {
    space();
    if (!input.startsWith(s, at)) fail();
    at += s.length;
  };
  function quoted(): string {
    space();
    const s = match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/y);
    if (!s) fail();
    const body = s.slice(1, -1).replace(/\\.|"/g, (part) => part === "\\'" ? "'" : part === '"' ? '\\"' : part);
    return JSON.parse('"' + body + '"');
  }
  function styles(): Style {
    expect("{");
    const entries: [string, string | number][] = [];
    space();
    while (input[at] !== "}") {
      const k = match(/[a-zA-Z]\w*/y) || quoted();
      expect(":");
      space();
      const num = match(/-?(?:\d+\.?\d*|\.\d+)/y);
      entries.push([k, num ? Number(num) : quoted()]);
      space();
      if (!match(/,/y)) break;
      space();
    }
    expect("}");
    return Object.fromEntries(entries);
  }
  function read(depth: number): Layer {
    if (++count > 1000 || depth > 20) fail();
    expect("<");
    const tag = match(/[a-zA-Z]+/y);
    let kind = (Object.keys(tags) as Kind[]).find((k) => tags[k] === tag);
    if (!kind) fail();
    const attrs: Record<string, string> = {};
    let style: Style = {};
    space();
    while (!input.startsWith("/>", at) && input[at] !== ">") {
      const attr = match(/[a-zA-Z-]+/y);
      if (!/^(name|layer-name|locked|hidden|style|id|src|fill|alt|placeholder|type|to|bind|source|component|x|y|width|height)$/.test(attr)) fail();
      expect("=");
      space();
      const brace = match(/\{/y);
      if (attr === "style" && brace) style = styles();
      else if (attr === "style") fail();
      else attrs[attr] = quoted();
      if (brace) expect("}");
      space();
    }
    let text = attrs.placeholder ?? attrs.alt ?? "";
    const children: Layer[] = [];
    if (!match(/\/>/y)) {
      expect(">");
      while (!input.startsWith("</", at)) {
        if (match(/<br\s*\/>/y)) text += "\n";
        else if (input[at] === "<") children.push(read(depth + 1));
        else if (match(/\{/y)) {
          text += quoted();
          expect("}");
        } else {
          const chunk = match(/[^<{}]+/y);
          if (!chunk) fail();
          if (chunk.trim()) text += chunk.trim().replace(/&(lt|gt|amp|quot|apos|nbsp);/g, (_, code: string) =>
            ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: "\u00a0" })[code]!);
        }
      }
      expect("</" + tag + ">");
    }
    if (kind === "box" && text && !children.length) {
      kind = "text";
      style.display ??= "block";
    }
    if (kind === "box" || kind === "board") {
      if (children.length && text) fail();
      if (text) children.push(make("text", "Text", { text }));
      text = "";
    }
    if (kind === "input" && attrs.type && !["text","email","password"].includes(attrs.type)) fail();
    let fill = attrs.fill;
    if (style.backgroundImage !== undefined) {
      const url = /^url\(\s*(["']?)([^'")\s]+)\1\s*\)$/.exec(String(style.backgroundImage));
      if (url) {
        fill = url[2];
        delete style.backgroundImage;
      }
    }
    for (const [key, v] of Object.entries(style)) {
      if (typeof v !== "string") continue;
      const token = /^var\(\s*--([\w.-]+)\s*\)$/.exec(v);
      if (token) style[key] = "$" + token[1];
      if (/^(?:flexShrink|flexGrow|fontWeight|opacity|zIndex)$/.test(key) && /^-?\d+(?:\.\d+)?$/.test(v)) style[key] = Number(v);
    }
    const name = attrs.name?.trim() || attrs["layer-name"]?.trim() || text.trim().slice(0, 60) || tag;
    return make(kind, name.slice(0, 100), {
      ...attrs.id && { id: attrs.id }, children, text, style,
      ...fill && { fill }, ...attrs.hidden === "true" && { hidden: true }, ...attrs.locked === "true" && { locked: true },
      ...attrs.src && { src: attrs.src }, ...attrs.source && { source: attrs.source },
      ...attrs.to && { to: attrs.to }, ...attrs.bind && { bind: attrs.bind },
      ...attrs.type && { input: attrs.type as Layer["input"] }, ...attrs.component === "true" && { component: true },
      ...kind === "board" && { frame: { x: Number(attrs.x), y: Number(attrs.y), width: Number(attrs.width), height: Number(attrs.height) } },
    });
  }
  const result: Layer[] = [];
  space();
  while (at < input.length) {
    result.push(read(0));
    space();
  }
  if (!result.length) fail();
  return result;
}

export const paperImage = (url: string) => /^https:\/\/app\.paper\.design\/file-assets\/[\w-]{1,80}\/[\w-]{1,100}\.(?:jpe?g|png|webp|gif)$/i.test(url);

export function references(nodes: Layer[]) {
  const keys = new Set<string>();
  for (const n of layers(nodes)) for (const value of Object.values(n.style)) {
    if (typeof value === "string" && value.startsWith("$")) keys.add(value.slice(1));
  }
  return [...keys];
}

export async function prepare(doc: Design, nodes: Layer[], values: Style, fetchImage: (url: string, id: string) => Promise<string>, paste = false) {
  const ops: Op[] = [];
  for (const key of references(nodes)) {
    if (Object.hasOwn(doc.tokens, key)) continue;
    const value = values[key] ?? values["--" + key];
    if (value === undefined || value === "") throw new Error("Supply a value for the Paper token --" + key + ".");
    ops.push({ type: "token", key, value });
  }
  const known = new Map(Object.entries(doc.assets).map(([key, value]) => [value, key]));
  const urls = new Map<string, string>();
  const occupied = new Set(layers(doc.boards).map((n) => n.id));
  const ids = new Map<string, string>();
  const list = layers(nodes);
  let next = 1;
  for (const n of list) {
    if (ids.has(n.id)) throw new Error("Two imported layers share an ID.");
    const id = (paste && occupied.has(n.id)) || n.id.includes("@") ? uid() : n.id;
    ids.set(n.id, id);
    for (const key of ["src", "fill"] as const) {
      const raw = n[key];
      if (!raw || raw.startsWith("asset-")) continue;
      let data = raw;
      if (!raw.startsWith("data:image/")) {
        if (!paperImage(raw)) throw new Error("Use a Paper file asset or an inline PNG, JPEG, GIF or WebP.");
        if (!urls.has(raw)) {
          if (urls.size >= 12) throw new Error("Import up to 12 different Paper images at a time.");
          urls.set(raw, await fetchImage(raw, n.id));
        }
        data = urls.get(raw)!;
      }
      let ref = known.get(data);
      if (!ref) {
        if (!picture.safeParse(data).success) throw new Error("Use an inline PNG, JPEG, GIF or WebP up to 400 KB.");
        while (doc.assets["asset-" + next]) next++;
        ref = "asset-" + next++;
        ops.push({ type: "asset", ref, data });
        known.set(data, ref);
      }
      n[key] = ref;
    }
  }
  for (const n of list) {
    n.id = ids.get(n.id)!;
    if (n.source) n.source = ids.get(n.source) ?? n.source;
    if (n.to) n.to = ids.get(n.to) ?? n.to;
  }
  checkSize([ops, nodes]);
  return ops;
}
