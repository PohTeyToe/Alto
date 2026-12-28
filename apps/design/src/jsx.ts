import { make, type Kind, type Layer, type Style } from "./model";

const tags: Record<Kind, string> = {
  box: "div", text: "span", board: "Artboard", button: "button", input: "input", image: "img",
  calendar: "Calendar", date: "DatePicker", popover: "Popover", instance: "Instance",
};
export const syntax = 'Use div, span, button, input, img (inline PNG, JPEG, GIF or WebP), Calendar, DatePicker, Popover and Instance. Attributes are quoted strings: id, name, src, alt, placeholder, type, to (target artboard ID), bind (data key), source (component ID), component="true". Use style={{display: "flex", gap: 12, color: "$accent"}} with literal strings or numbers. No scripts, spreads, event handlers or arbitrary expressions.';

export function editable(n: Layer): string {
  const attrs = {
    id: n.id, name: n.name, ...n.frame && Object.fromEntries(Object.entries(n.frame).map(([k, v]) => [k, String(v)])),
    src: n.src, alt: n.kind === "image" ? n.text : undefined, placeholder: n.kind === "input" ? n.text : undefined,
    type: n.input, to: n.to, source: n.source, component: n.component ? "true" : undefined, bind: n.bind,
  };
  const start = "<" + tags[n.kind] + Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => " " + k + "={" + JSON.stringify(v) + "}").join("") + " style={" + JSON.stringify(n.style) + "}";
  const content = n.children.map(editable).join("") || (n.text && !["input", "image"].includes(n.kind) ? "{" + JSON.stringify(n.text) + "}" : "");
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
    return JSON.parse(s[0] === '"' ? s : '"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"');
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
    const kind = (Object.keys(tags) as Kind[]).find((k) => tags[k] === tag);
    if (!kind) fail();
    const attrs: Record<string, string> = {};
    let style: Style = {};
    space();
    while (!input.startsWith("/>", at) && input[at] !== ">") {
      const attr = match(/[a-zA-Z]+/y);
      if (!/^(name|style|id|src|alt|placeholder|type|to|bind|source|component|x|y|width|height)$/.test(attr)) fail();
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
        if (input[at] === "<") children.push(read(depth + 1));
        else if (match(/\{/y)) {
          text += quoted();
          expect("}");
        } else {
          const chunk = match(/[^<{}]+/y);
          if (!chunk) fail();
          if (chunk.trim()) text += chunk.trim();
        }
      }
      expect("</" + tag + ">");
    }
    if (kind === "box" || kind === "board") {
      if (children.length && text) fail();
      if (text) children.push(make("text", "Text", { text }));
      text = "";
    }
    if (kind === "input" && attrs.type && !["text","email","password"].includes(attrs.type)) fail();
    return make(kind, attrs.name ?? tag, {
      ...attrs.id && { id: attrs.id }, children, text, style,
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
