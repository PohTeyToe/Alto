import { layers, type Design, type Layer, type Style } from "./model";
import { shapeJsx } from "./vector";
import { references, tags } from "./jsx";

export function editable(n: Layer, assets: Design["assets"] = {}, doc?: Design): string {
  const refs = new Set<string>();
  for (const layer of layers([n])) {
    if (layer.src) refs.add(layer.src);
    if (layer.fill) refs.add(layer.fill);
  }
  const fonts: Style = {};
  if (doc) for (const [family, weights] of Object.entries(doc.fonts)) {
    for (const [weight, ref] of Object.entries(weights)) {
      refs.add(ref);
      fonts[family + " " + weight] = ref;
    }
  }
  const data = Object.fromEntries([...refs].map((ref) => [ref, assets[ref]]));
  const tokens = doc ? Object.fromEntries(references([n]).map((key) => [key, doc.tokens[key]])) : {};
  return markup(n, { assets: data, tokens, fonts });
}

function markup(n: Layer, resources?: Record<string, Style>): string {
  const attrs = {
    id: n.id, name: n.name, ...n.frame && Object.fromEntries(Object.entries(n.frame).map(([k, v]) => [k, String(v)])),
    autoHeight: n.autoHeight ? "true" : undefined,
    hidden: n.hidden ? "true" : undefined, locked: n.locked ? "true" : undefined,
    src: n.src, [n.vector ? "imageFill" : "fill"]: n.fill,
    ...Object.fromEntries(Object.entries(resources ?? {}).filter(([, value]) => Object.keys(value).length)),
    alt: n.kind === "image" ? n.text : undefined, placeholder: n.kind === "input" ? n.text : undefined,
    type: n.input, to: n.to, source: n.source, component: n.component ? "true" : undefined, bind: n.bind,
  };
  const start = "<" + tags[n.kind] + Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => " " + k + "={" + JSON.stringify(v) + "}").join("") + " style={" + JSON.stringify(n.style) + "}";
  if (n.vector) return shapeJsx(n.vector, start.slice(4));
  const content = n.children.map((child) => markup(child)).join("") || (n.text && !["input", "image"].includes(n.kind) ? "{" + JSON.stringify(n.text) + "}" : "");
  return start + (content ? ">" + content + "</" + tags[n.kind] + ">" : " />");
}
