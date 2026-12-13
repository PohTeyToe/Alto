// A copy of assistant-ui/tracehub tracehub/src/web/render.ts at 730b10940fcf429da6a6eca06c324b1a1a9d24f2: change it there, then pnpm tracehub:sync.
import type { ReactNode } from "react";
import { escapeHtml } from "./html.js";

const FRAGMENT = Symbol.for("react.fragment");
const VOID = new Set(["meta", "link", "br", "img", "hr", "input"]);
const NAMES: Record<string, string> = {
  className: "class",
  htmlFor: "for",
  charSet: "charset",
  dateTime: "datetime",
  httpEquiv: "http-equiv",
};

interface Element {
  type: unknown;
  props: Record<string, unknown> & { children?: ReactNode };
}

const isElement = (node: unknown): node is Element =>
  typeof node === "object" &&
  node !== null &&
  "type" in node &&
  "props" in node;

function attributes(props: Element["props"]): string {
  let out = "";
  for (const [name, value] of Object.entries(props)) {
    if (
      name === "children" ||
      name === "dangerouslySetInnerHTML" ||
      name === "key"
    )
      continue;
    if (value === false || value === null || value === undefined) continue;
    const attr = NAMES[name] ?? name.toLowerCase();
    out +=
      value === true ? ` ${attr}` : ` ${attr}="${escapeHtml(String(value))}"`;
  }
  return out;
}

export function renderHtml(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (typeof node === "string") return escapeHtml(node);
  if (typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) return node.map(renderHtml).join("");
  if (!isElement(node)) throw new Error("cannot render this node as HTML");
  const { type, props } = node;
  if (type === FRAGMENT) return renderHtml(props.children);
  if (typeof type === "function")
    return renderHtml((type as (p: unknown) => ReactNode)(props));
  if (typeof type !== "string")
    throw new Error("cannot render this element as HTML");
  const open = `<${type}${attributes(props)}>`;
  if (VOID.has(type)) return open;
  const inner = props.dangerouslySetInnerHTML as { __html: string } | undefined;
  return `${open}${inner ? inner.__html : renderHtml(props.children)}</${type}>`;
}
