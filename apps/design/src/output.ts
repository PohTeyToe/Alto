import { layers, type Design, type Layer, type Style } from "./model";

export type View = { instance?: boolean; id: string; kind: Layer["kind"]; style: Style; text: string; src?: string; input?: string; to?: string; children: View[] };

export function resolve(doc: Design, root: Layer): View {
  const all = new Map(layers(doc.boards).map((node) => [node.id, node]));
  function visit(layer: Layer): View {
    const n = layer.source ? all.get(layer.source)! : layer;
    const style: Style = { boxSizing: "border-box", minWidth: 0, overflowWrap: "anywhere" };
    if (n.frame) Object.assign(style, { fontFamily: "system-ui, sans-serif", fontSize: 16, lineHeight: 1.4 });
    if (n.kind === "text") Object.assign(style, { whiteSpace: "pre-wrap" });
    if (n.kind === "image") Object.assign(style, { maxWidth: "100%", objectFit: "cover" });
    if (n.kind === "button" || n.kind === "input") Object.assign(style, { font: "inherit", border: "none" });
    for (const [k, v] of Object.entries({ ...n.style, ...layer.style })) style[k] = typeof v === "string" && v.startsWith("$") ? doc.tokens[v.slice(1)]! : v;
    const binding = layer.bind ?? n.bind;
    const text = binding ? doc.data[binding]! : layer.text || n.text;
    return { instance: !!layer.source, id: layer.id, kind: n.kind, style, text, src: n.src, input: n.input, to: n.to, children: n.children.map(visit) };
  }
  return visit(root);
}

const literal = (value: unknown) => "{" + JSON.stringify(value) + "}";
export function exportJsx(doc: Design, root: Layer, bundled = false) {
  const pages = new Map([[root.id, 0]]);
  const imports = new Set<string>();
  const screens: string[] = [];
  let date = false;
  function element(v: View, depth: number): string {
    const pad = "  ".repeat(depth);
    const defaults = v.kind === "board" ? { minHeight: "100dvh", width: "100%", colorScheme: "light" }
      : v.kind === "button" && !bundled ? { padding: "0 14px", borderRadius: 999, height: 32, background: "#191922", color: "#ffffff", cursor: "pointer" }
      : {};
    const style = ' style=' + literal({ ...defaults, ...v.style });
    const text = literal(v.text);
    const children = v.children.map((c) => element(c, depth + 1));
    switch (v.kind) {
      case "board":
      case "box":
        return pad + "<div" + style + ">" + (children.length ? "\n" + children.join("\n") + "\n" + pad : "") + "</div>";
      case "image":
        return pad + "<img" + style + " src=" + literal(v.src) + " alt=" + text + " />";
      case "input":
        return pad + "<input" + style + ' autoComplete="off" type=' + literal(v.input || "text") + " aria-label=" + text + " placeholder=" + text + " />";
      case "button":
        if (v.to && !pages.has(v.to)) pages.set(v.to, pages.size);
        return pad + '<button type="button"' + (bundled ? ' className="solid-btn"' : "") + style + (v.to ? " onClick={() => go(" + pages.get(v.to) + ")}" : "") + ">" + text + "</button>";
      case "popover":
        imports.add("Pop");
        return pad + '<div' + style + '><Pop label=' + text + ' trigger={<button type="button" className="outline-btn">' + text + '</button>}><p>' + text + "</p></Pop></div>";
      case "date":
      case "calendar": {
        date = true;
        const name = v.kind === "date" ? "DatePicker" : "Calendar";
        imports.add(name);
        return pad + "<div" + style + "><Day Picker={" + name + "} label=" + text + " /></div>";
      }
      default: return pad + "<span" + style + ">" + text + "</span>";
    }
  }
  for (const [id] of pages) {
    const page = id === root.id ? root : doc.boards.find((b) => b.id === id)!;
    screens.push(element(resolve(doc, page), 2));
  }
  const kit = [...imports];
  const kitNames = kit.length ? ", " + kit.join(", ") : "";
  return [
    bundled ? 'import { React, createRoot' + kitNames + ' } from "./kit.js";' : 'import React from "react";',
    !bundled && kit.length ? 'import { ' + kit.join(", ") + ' } from "alto-ui/kit";' : "",
    !bundled && kit.length ? 'import "alto-ui/kit.css";' : "",
    date ? '\nfunction Day({ Picker, label }) {\n  const [day, change] = React.useState(null);\n  return <Picker label={label} value={day} onChange={change} />;\n}' : "",
    "\nexport default function App() {",
    pages.size > 1 || screens.some((s) => s.includes("onClick=")) ? "  const [page, go] = React.useState(0);" : "",
    ...screens.map((screen, i) => "  " + (i < screens.length - 1 ? "if (page === " + i + ") " : "") + "return (\n" + screen + "\n  );"),
    "}",
    bundled ? '\ncreateRoot(document.getElementById("root")).render(<App />);' : "",
  ].filter(Boolean).join("\n");
}
