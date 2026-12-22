// Generates a structured whiteboard layout with Alto's AI (alto.LanguageModel, on the person's own subscription and
// token budget). The model returns JSON matching Canvas's real item types (shape, note, text, line), which is checked
// through board.ts's itemOf() and placed cleanly around the requested center point.
import { alto } from "@alto-os/sdk";
import { COLORS, FILLS, ROUTES, SHAPES, itemOf, type Item, type LineItem } from "../backend/src/board";
import { boundsOf, union, type Pt } from "./geometry";
import { newId } from "./ops";

const SYSTEM = `You design clear, well-spaced diagrams and whiteboards for Canvas.
Return JSON with an "items" array of 4 to 18 items using these kinds:
- "text": title or section heading. Fields: id, kind, x, y, w, h, text, size (20-32), bold (true/false), align ("left"|"center"), color ("ink").
- "shape": diagram node or box. Fields: id, kind, shape ("round"|"rect"|"diamond"|"ellipse"|"hexagon"), x, y, w (160-240), h (68-110), text, size (14-16), bold (true/false), align ("center"), fill ("blue-soft"|"teal-soft"|"purple-soft"|"green-soft"|"yellow-soft"|"orange-soft"|"pink-soft"|"paper"), stroke ("blue"|"teal"|"purple"|"green"|"yellow"|"orange"|"pink"|"gray"|"none"), sw (1.5).
- "note": sticky note for ideas/callouts. Fields: id, kind, x, y, w (180-220), h (130-170), text, size (14-16), fill ("yellow-soft"|"green-soft"|"blue-soft"|"pink-soft"|"orange-soft"|"purple-soft").
- "line": arrow connecting two items. Fields: id, kind, from (source item id), to (target item id), x, y, w, h, route ("elbow"|"straight"|"curve"), end ("arrow"), color ("ink"|"gray"|"blue"), sw (2).

Layout rules:
- Use short local ids like "t1", "n1", "n2", "l1".
- Never overlap shapes, notes, or titles. Leave at least 50px gap horizontally and 48px vertically between boxes.
- Keep text concise (1 to 6 words per box; 1 to 3 short lines per sticky note) so it fits cleanly inside w and h.
- Put a clear bold title ("text") above the diagram.
- Use soft harmonious fills (e.g. blue-soft, teal-soft, purple-soft, yellow-soft) rather than loud saturated fills.
- Connect related shapes with "line" items using "from" and "to" referencing their ids.`;

const SCHEMA = {
  type: "object",
  required: ["items"],
  additionalProperties: false,
  properties: {
    items: {
      type: "array",
      minItems: 1,
      maxItems: 28,
      items: {
        type: "object",
        required: ["id", "kind", "x", "y", "w", "h"],
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["text", "shape", "note", "line"] },
          x: { type: "number" },
          y: { type: "number" },
          w: { type: "number" },
          h: { type: "number" },
          text: { type: "string" },
          size: { type: "number" },
          bold: { type: "boolean" },
          italic: { type: "boolean" },
          align: { type: "string", enum: ["left", "center", "right"] },
          color: { type: "string", enum: ["auto", ...COLORS] },
          shape: { type: "string", enum: [...SHAPES] },
          fill: { type: "string", enum: [...FILLS] },
          stroke: { type: "string", enum: ["none", ...COLORS] },
          sw: { type: "number" },
          from: { type: "string" },
          to: { type: "string" },
          route: { type: "string", enum: [...ROUTES] },
          end: { type: "string", enum: ["none", "arrow", "dot"] },
        },
      },
    },
  },
};

type RawItem = Record<string, unknown>;

/** Turns raw model output into checked Canvas items with fresh unique ids, centered around `center` above `baseZ`. */
function materialize(raw: RawItem[], center: Pt, baseZ: number): Item[] {
  const idMap = new Map<string, string>();
  const nonLines: RawItem[] = [];
  const lines: RawItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const oldId = typeof r.id === "string" && r.id.trim() ? r.id.trim() : newId();
    const fresh = newId();
    idMap.set(oldId, fresh);
    if (r.kind === "line") lines.push({ ...r, id: fresh });
    else nonLines.push({ ...r, id: fresh });
  }

  const out: Item[] = [];
  let z = baseZ + 1;
  // Place lines under shapes/notes? Keep lines after or before; Canvas renders in z order, arrows look crisp on top.
  for (const r of nonLines) {
    const checked = itemOf({ ...r, z: z++ });
    if (typeof checked !== "string") out.push(checked);
  }
  const byId = new Map(out.map((i) => [i.id, i]));
  for (const r of lines) {
    const from = typeof r.from === "string" ? idMap.get(r.from.trim()) : undefined;
    const to = typeof r.to === "string" ? idMap.get(r.to.trim()) : undefined;
    const a = from ? byId.get(from) : undefined;
    const b = to ? byId.get(to) : undefined;
    const ax = a ? a.x + a.w / 2 : typeof r.x === "number" ? r.x : 0;
    const ay = a ? a.y + a.h / 2 : typeof r.y === "number" ? r.y : 0;
    const bx = b ? b.x + b.w / 2 : ax + (typeof r.w === "number" ? r.w : 120);
    const by = b ? b.y + b.h / 2 : ay + (typeof r.h === "number" ? r.h : 0);
    const checked = itemOf({
      ...r,
      x: ax,
      y: ay,
      w: bx - ax,
      h: by - ay,
      ...(a ? { from: a.id } : { from: undefined }),
      ...(b ? { to: b.id } : { to: undefined }),
      z: z++,
    });
    if (typeof checked !== "string") out.push(checked as LineItem);
  }

  if (!out.length) return [];
  const box = union(out.map((i) => boundsOf(i, new Map(out.map((x) => [x.id, x])))));
  const dx = Math.round(center.x - (box.x + box.w / 2));
  const dy = Math.round(center.y - (box.y + box.h / 2));
  return out.map((i) => ({ ...i, x: Math.round(i.x + dx), y: Math.round(i.y + dy) }));
}

function parseResponse(text: string): RawItem[] {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const body = fenced ? fenced[1]! : trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  const parsed = JSON.parse(start >= 0 && end > start ? body.slice(start, end + 1) : body) as { items?: unknown };
  if (!Array.isArray(parsed?.items)) throw new Error("The assistant didn't return a board layout. Try rephrasing.");
  return parsed.items as RawItem[];
}

/** Local dev stand-in when running outside Alto (pnpm app:stub canvas). */
function devFallback(prompt: string): RawItem[] {
  const title = prompt.trim().slice(0, 48) || "Board overview";
  return [
    { id: "t1", kind: "text", x: 0, y: 0, w: 460, h: 36, text: title, size: 28, bold: true, align: "center", color: "ink" },
    { id: "n1", kind: "shape", shape: "round", x: 0, y: 76, w: 180, h: 84, text: "Input", size: 16, bold: true, align: "center", fill: "blue-soft", stroke: "blue", sw: 1.5 },
    { id: "n2", kind: "shape", shape: "round", x: 240, y: 76, w: 180, h: 84, text: "Process", size: 16, bold: true, align: "center", fill: "teal-soft", stroke: "teal", sw: 1.5 },
    { id: "n3", kind: "shape", shape: "round", x: 480, y: 76, w: 180, h: 84, text: "Output", size: 16, bold: true, align: "center", fill: "purple-soft", stroke: "purple", sw: 1.5 },
    { id: "l1", kind: "line", from: "n1", to: "n2", x: 180, y: 118, w: 60, h: 0, route: "straight", end: "arrow", color: "ink", sw: 2 },
    { id: "l2", kind: "line", from: "n2", to: "n3", x: 420, y: 118, w: 60, h: 0, route: "straight", end: "arrow", color: "ink", sw: 2 },
    { id: "s1", kind: "note", x: 240, y: 210, w: 200, h: 140, text: "Generated locally outside Alto.\nRun in Alto to use your AI budget.", size: 14, fill: "yellow-soft" },
  ];
}

/** Generates board items for `prompt`, using Alto's OS AI (which prompts for a token budget on first use). */
export async function generateBoard(prompt: string, { center, baseZ, signal }: { center: Pt; baseZ: number; signal?: AbortSignal }): Promise<Item[]> {
  const asked = prompt.trim();
  if (!asked) throw new Error("Describe what you want on the board.");
  let available = false;
  try {
    available = (await alto.LanguageModel.availability()) !== "unavailable";
  } catch {
    // Outside Alto.
  }
  if (!available) {
    if (import.meta.env.DEV) return materialize(devFallback(asked), center, baseZ);
    throw new Error("AI isn't available. Turn it on for Canvas in Alto Settings.");
  }
  const session = await alto.LanguageModel.create({
    initialPrompts: [{ role: "system", content: SYSTEM }],
    model: "claude-sonnet-5-5",
    signal,
  });
  try {
    const answer = await session.prompt(`Create a clean whiteboard for:\n\n${asked}`, {
      responseConstraint: SCHEMA,
      signal,
    });
    const items = materialize(parseResponse(answer), center, baseZ);
    if (!items.length) throw new Error("Nothing usable came back from the assistant. Try a more specific prompt.");
    return items;
  } finally {
    session.destroy();
  }
}
