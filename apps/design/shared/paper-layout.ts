import { artboard, layers, maxDimension, roundedWidth, type Design, type Layer } from "./model";

const px = (value: unknown) => typeof value === "string" && /^\d+(\.\d+)?px$/.test(value) ? parseFloat(value) : 0;

function alignText(row: Layer, children: Layer[]) {
  const style = row.style;
  if (style.display !== "flex" || String(style.flexDirection).startsWith("column")) return;
  if (style.flexWrap === "wrap") {
    for (const child of children) {
      const item = child.style;
      if (item.flexDirection === "column" && child.children.some((c) => px(c.style.width))) continue;
      // Paper fits whole pixel advances. Fractional flex bases can pull another word onto the line.
      if (!item.width && !item.minWidth && !item.flex && !item.flexBasis && !item.flexGrow && !item.margin && !item.marginInline && !item.marginRight) {
        item.width = roundedWidth;
      }
    }
  }
  if (style.alignItems !== "baseline" || style.height || children.length < 2) return;
  const first = children[0]!.style;
  if (!px(first.lineHeight) || !children.every(({ kind, style: s }) => kind === "text" && s.fontFamily === first.fontFamily &&
    s.lineHeight === first.lineHeight && px(s.fontSize) && s.flexShrink === 0 && !s.height && !s.margin && !s.marginBlock && !s.marginBottom)) return;
  // In single-line Paper labels a two-pixel type step adds half a pixel to the baseline box.
  const sizes = children.map((c) => px(c.style.fontSize));
  if (Math.max(...sizes) - Math.min(...sizes) === 2) {
    style.height = px(first.lineHeight) + 0.5 + "px";
  }
}

function adaptLayout(root: Layer) {
  for (const n of layers([root])) {
    const s = n.style;
    if (s.boxSizing === "border-box") delete s.boxSizing;
    if (s.overflowWrap === "anywhere") delete s.overflowWrap;
    const w = px(s.width), h = px(s.height);
    if (n.fill && !n.children.length && w && h && s.position !== "absolute") {
      s.aspectRatio = w + " / " + h;
      s.alignSelf ??= "flex-start";
      delete s.height;
    }
    const flow = n.children.filter((c) => c.style.position !== "absolute");
    alignText(n, flow);
    if (w && !flow.length && n.children.length > 1) {
      const percent = (x: number) => Number((x * 100 / w).toFixed(4)) + "%";
      const labels = n.children.filter((c) => c.style.left === "0px" && !c.style.width);
      for (const child of n.children) {
        const item = child.style;
        const left = px(item.left), width = px(item.width);
        const beside = labels.find((c) => left && c.style.top === item.top);
        if (left) item.left = percent(left);
        if (width > 2) item.width = percent(width);
        if (beside && width > 2) {
          const text = layers([beside]).find((c) => c.text);
          const room = Math.min(left, Math.ceil((text?.text.length ?? 0) * px(text?.style.fontSize) * 0.7));
          if (room) {
            item.left = "max(" + room + "px, " + percent(left) + ")";
            item.width = "calc(" + percent(left + width) + " - " + item.left + ")";
          }
        }
      }
    }
    if (s.display !== "flex" || s.flexDirection === "column" || s.flexWrap) continue;
    if (w && px(s.paddingLeft) && flow.every((c) => px(c.style.width))) {
      const content = flow.reduce((total, c) => total + px(c.style.width), 0) + (flow.length - 1) * px(s.gap);
      s.paddingLeft = "clamp(0px, 100% - " + Math.min(content, w - px(s.paddingLeft)) + "px, " + s.paddingLeft + ")";
    }
    if (flow.length < 2) continue;
    if (s.justifyContent === "space-between" && w && flow.every((c) => c.style.display === "flex")) {
      s.flexWrap = "wrap";
      for (const item of flow) item.style.flexShrink ??= 0;
    }
    if (!h && flow.every((c) => c.style.flexDirection === "column" && c.children.some((v) => px(v.style.width)))) {
      s.flexWrap = "wrap";
      for (const item of flow) item.style.width ??= Math.max(...item.children.map((v) => px(v.style.width))) + "px";
    }
    if (!h && flow.some((c) => c.children.some((v) => v.style.whiteSpace === "pre" && px(v.style.width)))) {
      s.flexWrap = "wrap";
      const flexible = flow.filter((c) => !c.style.width && c.style.flexShrink !== 0);
      const gap = s.columnGap ?? s.gap;
      if (!w || flexible.length !== 1 || gap && !px(gap) || Object.keys(s).some((key) => /^(padding|border)/.test(key))) continue;
      const note = flexible[0]!;
      if (note.style.flex || flow.some((c) => c !== note && !px(c.style.width) || Object.keys(c.style).some((key) => key.startsWith("margin")))) continue;
      const room = w - flow.reduce((total, c) => total + px(c.style.width), 0) - (flow.length - 1) * px(gap);
      if (room > 0 && note.children.some((c) => px(c.style.width) > room)) note.style.flexBasis ??= room + "px";
    }
  }
}

export function fullPage(nodes: Layer[]) {
  const root = nodes[0];
  return nodes.length === 1 && root?.kind === "box" && root.style.fontSynthesis === "none" && root.style.overflow === "clip";
}

export function importedBoard(doc: Design, nodes: Layer[], name?: string, width?: number, height?: number) {
  const root = nodes[0];
  if (nodes.length === 1 && root?.frame) return { ...root, name: name || root.name, frame: { ...root.frame, x: artboard(doc, root.name).frame!.x } };
  const fixed = (v: unknown) => typeof v === "string" && /^\d+(?:\.\d+)?px$/.test(v) ? Math.min(maxDimension, Math.ceil(parseFloat(v))) : 0;
  const w = fixed(root?.style.width) || fixed(root?.children[0]?.style.width);
  const h = fixed(root?.style.height);
  if (root && fullPage(nodes)) {
    adaptLayout(root);
    const board = artboard(doc, name || root.name, width ?? (w || 390), height ?? (h || 64));
    const style = { ...root.style };
    delete style.width;
    delete style.height;
    return { ...root, kind: "board" as const, name: board.name, frame: board.frame, style, ...!height && !h && { autoHeight: true } };
  }
  if (!name && w >= 64) {
    const board = artboard(doc, root!.name, Math.min(maxDimension, w + 32), h >= 64 ? Math.min(maxDimension, h + 32) : 844, nodes);
    board.style.padding = 16;
    if (!h) board.autoHeight = true;
    return board;
  }
  return artboard(doc, name ?? "Artboard", width, height, nodes);
}
