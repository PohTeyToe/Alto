import {
  Bot,
  Boxes,
  Cloud,
  Cpu,
  Database,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  Layers,
  Lock,
  Monitor,
  Network,
  Pin,
  Route,
  Server,
  Shield,
  Smartphone,
  Timer,
  User,
  Webhook,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useId } from "react";
import type { Diagram, DiagramEdge, DiagramGroup, DiagramIcon, DiagramLegendItem, DiagramNode, DiagramPoint, DiagramSide } from "../../../src/review-blocks";
import { cn } from "../lib/utils";

import "./diagram.css";

/*
 * Network and architecture diagrams, drawn as one inline SVG: the harness-sdk docs' <Diagram>
 * (harness-sdk apps/docs/src/components/diagrams/diagram.tsx), ported with its data shape kept, so a diagram
 * written for the docs draws here as JSON (```nomos-diagram, packages/shared/review-blocks.ts) and back.
 *
 * Coordinates are SVG units on a 10-unit grid; the drawing scales to the
 * column down to MIN_SCALE, then scrolls sideways so text stays readable.
 * Colors come from nomOS's tokens plus one accent, nomOS's violet.
 */

const ICONS = {
  bot: Bot,
  boxes: Boxes,
  browser: Globe,
  client: Laptop,
  cloud: Cloud,
  cpu: Cpu,
  database: Database,
  disk: HardDrive,
  globe: Globe,
  key: KeyRound,
  layers: Layers,
  lock: Lock,
  monitor: Monitor,
  network: Network,
  phone: Smartphone,
  pin: Pin,
  route: Route,
  server: Server,
  shield: Shield,
  timer: Timer,
  user: User,
  webhook: Webhook,
  zap: Zap,
} satisfies Record<DiagramIcon, LucideIcon>;

type Side = DiagramSide;
type Pt = DiagramPoint;

type Box = { x: number; y: number; w: number; h: number };

const NODE_W = 180;
const PAD = 32;
const RADIUS = 8;
const BEND = 8;

const nodeBox = (n: DiagramNode): Box => ({
  x: n.x,
  y: n.y,
  w: n.w ?? NODE_W,
  h: n.h ?? (n.subtitle ? 56 : 44),
});

const stackLayers = (n: DiagramNode) =>
  n.stack === true ? 3 : typeof n.stack === "number" ? n.stack : 1;

const STACK_STEP = 4;
/** Never shrink below this; narrower columns scroll sideways instead. */
const MIN_SCALE = 0.8;

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

const isH = (s: Side) => s === "left" || s === "right";

/** Point on `side`, pulled toward `toward` along that side when given. */
const anchor = (b: Box, side: Side, toward?: Pt, offset = 0): Pt => {
  const m = RADIUS + 4;
  if (isH(side)) {
    const y = toward
      ? clamp(toward[1], b.y + m, b.y + b.h - m)
      : b.y + b.h / 2 + offset;
    return [side === "left" ? b.x : b.x + b.w, y];
  }
  const x = toward
    ? clamp(toward[0], b.x + m, b.x + b.w - m)
    : b.x + b.w / 2 + offset;
  return [x, side === "top" ? b.y : b.y + b.h];
};

/** Which side of `b` faces point `p`. */
const sideToward = (b: Box, p: Pt): Side => {
  const [px, py] = p;
  if (px >= b.x && px <= b.x + b.w) return py < b.y ? "top" : "bottom";
  if (py >= b.y && py <= b.y + b.h) return px < b.x ? "left" : "right";
  const dx = (px - (b.x + b.w / 2)) / b.w;
  const dy = (py - (b.y + b.h / 2)) / b.h;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "top" : "bottom";
};

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  [Math.max(a0, b0), Math.min(a1, b1)] as const;

/** Orthogonal elbow between two anchors leaving/entering on known sides. */
const elbow = (p0: Pt, s0: Side, p1: Pt, s1: Side): Pt[] => {
  if (p0[0] === p1[0] || p0[1] === p1[1]) return [p0, p1];
  if (isH(s0) && isH(s1)) {
    const mx = Math.round((p0[0] + p1[0]) / 2);
    return [p0, [mx, p0[1]], [mx, p1[1]], p1];
  }
  if (!isH(s0) && !isH(s1)) {
    const my = Math.round((p0[1] + p1[1]) / 2);
    return [p0, [p0[0], my], [p1[0], my], p1];
  }
  return isH(s0) ? [p0, [p1[0], p0[1]], p1] : [p0, [p0[0], p1[1]], p1];
};

/** Insert corners so consecutive points are axis-aligned. */
const orthogonalize = (pts: Pt[]): Pt[] => {
  const out: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1]!;
    const b = pts[i]!;
    if (a[0] !== b[0] && a[1] !== b[1]) out.push([b[0], a[1]]);
    out.push(b);
  }
  return out;
};

const route = (a: Box, b: Box, e: DiagramEdge): Pt[] => {
  const off = e.offset ?? 0;
  if (e.via?.length) {
    const first = e.via[0]!;
    const last = e.via[e.via.length - 1]!;
    const s0 = e.fromSide ?? sideToward(a, first);
    const s1 = e.toSide ?? sideToward(b, last);
    const p0 = anchor(a, s0, first);
    const p1 = anchor(b, s1, last);
    return orthogonalize([p0, ...e.via, p1]);
  }
  if (!e.fromSide && !e.toSide) {
    const [y0, y1] = overlap(a.y, a.y + a.h, b.y, b.y + b.h);
    const [x0, x1] = overlap(a.x, a.x + a.w, b.x, b.x + b.w);
    const right = b.x >= a.x + a.w;
    const left = b.x + b.w <= a.x;
    const below = b.y >= a.y + a.h;
    const above = b.y + b.h <= a.y;
    if (y1 - y0 >= 16 && (right || left)) {
      const y = Math.round((y0 + y1) / 2) + off;
      return [
        [right ? a.x + a.w : a.x, y],
        [right ? b.x : b.x + b.w, y],
      ];
    }
    if (x1 - x0 >= 16 && (below || above)) {
      const x = Math.round((x0 + x1) / 2) + off;
      return [
        [x, below ? a.y + a.h : a.y],
        [x, below ? b.y : b.y + b.h],
      ];
    }
    const s0: Side = right ? "right" : left ? "left" : below ? "bottom" : "top";
    const s1: Side = right ? "left" : left ? "right" : below ? "top" : "bottom";
    return elbow(
      anchor(a, s0, undefined, off),
      s0,
      anchor(b, s1, undefined, off),
      s1,
    );
  }
  const s0 = e.fromSide ?? sideToward(a, [b.x + b.w / 2, b.y + b.h / 2]);
  const s1 = e.toSide ?? sideToward(b, [a.x + a.w / 2, a.y + a.h / 2]);
  return elbow(
    anchor(a, s0, undefined, off),
    s0,
    anchor(b, s1, undefined, off),
    s1,
  );
};

/** Pull an endpoint back along its segment so the arrow tip clears the box. */
const trim = (pts: Pt[], atStart: boolean, by: number): Pt[] => {
  const out = pts.map((p) => [...p] as Pt);
  const i = atStart ? 0 : out.length - 1;
  const j = atStart ? 1 : out.length - 2;
  const p = out[i]!;
  const q = out[j]!;
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  p[0] += ((q[0] - p[0]) / len) * by;
  p[1] += ((q[1] - p[1]) / len) * by;
  return out;
};

/** Polyline with rounded bends. */
const pathD = (pts: Pt[]) => {
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]!;
    const [cx, cy] = pts[i]!;
    const [nx, ny] = pts[i + 1]!;
    const l0 = Math.hypot(cx - px, cy - py);
    const l1 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(BEND, l0 / 2, l1 / 2);
    const ax = cx - ((cx - px) / (l0 || 1)) * r;
    const ay = cy - ((cy - py) / (l0 || 1)) * r;
    const bx = cx + ((nx - cx) / (l1 || 1)) * r;
    const by = cy + ((ny - cy) / (l1 || 1)) * r;
    d += ` L${ax},${ay} Q${cx},${cy} ${bx},${by}`;
  }
  const last = pts[pts.length - 1]!;
  return `${d} L${last[0]},${last[1]}`;
};

/** Midpoint of the longest segment, and whether that segment is horizontal. */
const labelSpot = (pts: Pt[]) => {
  let best = 0;
  let len = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(
      pts[i + 1]![0] - pts[i]![0],
      pts[i + 1]![1] - pts[i]![1],
    );
    if (l > len + 0.5) {
      len = l;
      best = i;
    }
  }
  const a = pts[best]!;
  const b = pts[best + 1]!;
  return {
    x: (a[0] + b[0]) / 2,
    y: (a[1] + b[1]) / 2,
    horizontal: a[1] === b[1],
  };
};

/** Text with `inline code` spans set in mono. */
const Rich = ({ text }: { text: string }) => (
  <>
    {text.split(/(`[^`]+`)/).map((part, i) =>
      part.startsWith("`") && part.endsWith("`") && part.length > 1 ? (
        <tspan key={i} className="dg-mono">
          {part.slice(1, -1)}
        </tspan>
      ) : (
        <tspan key={i}>{part}</tspan>
      ),
    )}
  </>
);

const BoxShape = ({
  b,
  product,
  faded,
}: {
  b: Box;
  product?: boolean;
  faded?: boolean;
}) => (
  <rect
    x={b.x + 0.5}
    y={b.y + 0.5}
    width={b.w - 1}
    height={b.h - 1}
    rx={RADIUS}
    className={product ? "dg-box dg-box-product" : "dg-box"}
    strokeDasharray={faded ? "4 3" : undefined}
  />
);

/** Rough advance width of edge-label text (10px medium caps, mono code). */
const labelWidth = (text: string) =>
  text
    .split(/(`[^`]+`)/)
    .reduce(
      (w, part) =>
        part.startsWith("`") && part.length > 1
          ? w + (part.length - 2) * 6.1
          : w + part.length * 7.1,
      0,
    );

const BADGE_H = 16;
const badgeWidth = (text: string) => Math.round(text.length * 6.1 + 14);

const NodeView = ({ n }: { n: DiagramNode }) => {
  const b = nodeBox(n);
  const layers = stackLayers(n);
  const Icon = n.icon ? ICONS[n.icon] : undefined;
  const ix = b.x + 14;
  const tx = Icon ? ix + 24 : ix;
  const cy = b.y + b.h / 2;
  const titleY = n.subtitle ? cy - 3 : cy + 4.5;
  const bw = n.badge ? badgeWidth(n.badge) : 0;
  return (
    <g opacity={n.faded ? 0.5 : undefined}>
      {Array.from({ length: layers - 1 }, (_, i) => {
        const k = layers - 1 - i;
        return (
          <BoxShape
            key={k}
            b={{ ...b, x: b.x + k * STACK_STEP, y: b.y + k * STACK_STEP }}
            product={n.product}
            faded={n.faded}
          />
        );
      })}
      <BoxShape b={b} product={n.product} faded={n.faded} />
      {Icon && (
        <Icon
          x={ix}
          y={titleY - 13}
          width={16}
          height={16}
          strokeWidth={1.75}
          className={n.product ? "dg-icon dg-icon-product" : "dg-icon"}
          aria-hidden
        />
      )}
      <text x={tx} y={titleY} className="dg-title">
        <Rich text={n.title} />
      </text>
      {n.subtitle && (
        <text x={tx} y={cy + 14} className="dg-sub">
          <Rich text={n.subtitle} />
        </text>
      )}
      {n.badge && (
        <g>
          <rect
            x={b.x + b.w - 14 - bw + 0.5}
            y={b.y - BADGE_H / 2 + 0.5}
            width={bw - 1}
            height={BADGE_H - 1}
            rx={(BADGE_H - 1) / 2}
            className={n.product ? "dg-box dg-box-product" : "dg-box"}
            strokeDasharray={n.faded ? "4 3" : undefined}
          />
          <text
            x={b.x + b.w - 14 - bw / 2}
            y={b.y + 3.5}
            textAnchor="middle"
            className={
              n.product
                ? "dg-badge-text dg-badge-text-product"
                : "dg-badge-text"
            }
          >
            {n.badge}
          </text>
        </g>
      )}
    </g>
  );
};

const GroupView = ({ g }: { g: DiagramGroup }) => (
  <g>
    <rect
      x={g.x + 0.5}
      y={g.y + 0.5}
      width={g.w - 1}
      height={g.h - 1}
      rx={14}
      className={g.product ? "dg-group dg-group-product" : "dg-group"}
      strokeDasharray="4 4"
    />
    <text
      x={g.x + 16}
      y={g.y + 24}
      className={g.product ? "dg-caption dg-caption-product" : "dg-caption"}
    >
      {g.title}
    </text>
  </g>
);

const EdgeLine = ({
  e,
  pts,
  markers,
}: {
  e: DiagramEdge;
  pts: Pt[];
  markers: { base: string; highlight: string };
}) => {
  const marker = `url(#${e.highlight ? markers.highlight : markers.base})`;
  let line = trim(pts, false, 2);
  if (e.both) line = trim(line, true, 2);
  return (
    <path
      d={pathD(line)}
      className={e.highlight ? "dg-edge dg-edge-hl" : "dg-edge"}
      strokeDasharray={e.dashed ? "4 4" : undefined}
      markerEnd={marker}
      markerStart={e.both ? marker : undefined}
      opacity={e.faded ? 0.45 : undefined}
    />
  );
};

/*
 * Label and step badge as one unit, beside the stroke and never on it:
 * above horizontal runs, right of vertical ones. An edge moved with `offset`
 * keeps its label on the outer side (below, or left).
 */
const labelGeom = (e: DiagramEdge, pts: Pt[]) => {
  if (!e.label && e.step === undefined) return null;
  const spot = labelSpot(pts);
  const off = e.offset ?? 0;
  const flip = spot.horizontal ? off > 0 : off < 0;
  const badge = e.step !== undefined ? 2 * STEP_R + (e.label ? 6 : 0) : 0;
  const unit = badge + (e.label ? labelWidth(e.label) : 0);
  // `x0` is the unit's left edge, `cy` its vertical center.
  if (e.labelAt)
    return { x0: e.labelAt[0] - unit / 2, cy: e.labelAt[1], unit, badge };
  if (spot.horizontal)
    return {
      x0: spot.x - unit / 2,
      cy: flip ? spot.y + 14 : spot.y - 14,
      unit,
      badge,
    };
  return {
    x0: flip ? spot.x - 10 - unit : spot.x + 10,
    cy: spot.y,
    unit,
    badge,
  };
};

const STEP_R = 8;

const EdgeLabel = ({ e, pts }: { e: DiagramEdge; pts: Pt[] }) => {
  const geom = labelGeom(e, pts);
  if (!geom) return null;
  const { x0, cy, badge } = geom;
  const r = STEP_R;
  return (
    <g opacity={e.faded ? 0.5 : undefined}>
      {e.step !== undefined && (
        <g>
          <circle
            cx={x0 + r}
            cy={cy}
            r={r}
            className={e.highlight ? "dg-step dg-step-hl" : "dg-step"}
          />
          <text
            x={x0 + r}
            y={cy + 3.4}
            textAnchor="middle"
            className={
              e.highlight ? "dg-step-text dg-step-text-hl" : "dg-step-text"
            }
          >
            {e.step}
          </text>
        </g>
      )}
      {e.label && (
        <text
          x={x0 + badge}
          y={cy + 3.5}
          className={e.highlight ? "dg-label dg-label-hl" : "dg-label"}
        >
          <Rich text={e.label} />
        </text>
      )}
    </g>
  );
};

const Arrowhead = ({ id, className }: { id: string; className: string }) => (
  <marker
    id={id}
    viewBox="0 0 10 10"
    refX={9}
    refY={5}
    markerWidth={9}
    markerHeight={9}
    markerUnits="userSpaceOnUse"
    orient="auto-start-reverse"
  >
    <path d="M2 1.75 L9 5 L2 8.25" className={className} />
  </marker>
);

const LegendSwatch = ({ kind }: { kind: DiagramLegendItem["kind"] }) => (
  <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden>
    {kind === "product" || kind === "node" ? (
      <rect
        x="1.5"
        y="1.5"
        width="19"
        height="11"
        rx="3"
        className={kind === "product" ? "dg-box dg-box-product" : "dg-box"}
      />
    ) : kind === "boundary" ? (
      <rect
        x="1.5"
        y="1.5"
        width="19"
        height="11"
        rx="4"
        className="dg-group"
        strokeDasharray="3 2"
      />
    ) : (
      <path
        d="M1 7 H21"
        className={kind === "highlight" ? "dg-edge dg-edge-hl" : "dg-edge"}
        strokeDasharray={kind === "dashed" ? "3 3" : undefined}
      />
    )}
  </svg>
);

/**
 * Architecture diagram from nodes, boundary groups and edges, in a frame like the API diff's: its title (when it has
 * one) on top, the drawing, then the legend and caption.
 *
 * `label` is required: one or more full sentences that say what the picture
 * shows. It is the accessible name and what agents, screen readers and plain
 * clients (Slack, notifications) get.
 */
/** Marks a scroller that's at its right end (or doesn't scroll), so phones drop the fade that says there's more. */
const atEnd = (el: HTMLDivElement) => el.toggleAttribute("data-scrolled-end", el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);

/** Keeps the mark right as the frame resizes (it can be laid out at no width first). */
const watchEnd = (el: HTMLDivElement | null) => {
  if (!el) return;
  atEnd(el);
  const ro = new ResizeObserver(() => atEnd(el));
  ro.observe(el);
  return () => ro.disconnect();
};

export const DiagramBlock = ({ diagram, className }: { diagram: Diagram; className?: string }) => {
  const { label, title, nodes, edges = [], groups = [], legend, caption } = diagram;
  const id = useId().replace(/[^\w-]/g, "");
  const boxes = new Map<string, Box>();
  for (const g of groups) boxes.set(g.id, g);
  for (const n of nodes) {
    // Route to the full stack so arrows clear the back layers.
    const b = nodeBox(n);
    const s = (stackLayers(n) - 1) * STACK_STEP;
    boxes.set(n.id, { ...b, w: b.w + s, h: b.h + s });
  }
  // packages/shared/review-blocks.ts checked every edge's ends.
  const get = (id: string) => boxes.get(id)!;
  const routes = edges.map((e) => route(get(e.from), get(e.to), e));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x1);
    maxY = Math.max(maxY, y1);
  };
  for (const g of groups) grow(g.x, g.y, g.x + g.w, g.y + g.h);
  for (const n of nodes) {
    const b = nodeBox(n);
    const s = (stackLayers(n) - 1) * STACK_STEP;
    grow(b.x, b.y - (n.badge ? BADGE_H / 2 : 0), b.x + b.w + s, b.y + b.h + s);
  }
  routes.forEach((pts, i) => {
    for (const [x, y] of pts) grow(x, y, x, y);
    const l = labelGeom(edges[i]!, pts);
    if (l) grow(l.x0, l.cy - 8, l.x0 + l.unit, l.cy + 8);
  });
  // Even margins on every side, so the drawing sits centered in its frame.
  const vx = minX - PAD;
  const vy = minY - PAD;
  const vw = maxX - minX + 2 * PAD;
  const vh = maxY - minY + 2 * PAD;

  const markers = { base: `dg-a-${id}`, highlight: `dg-h-${id}` };
  const order = edges
    .map((_, i) => i)
    .sort(
      (a, b) => Number(!!edges[a]!.highlight) - Number(!!edges[b]!.highlight),
    );

  return (
    <figure data-review-block="diagram" className={cn("dg overflow-hidden rounded-xl border border-foreground/[0.08]", className)}>
      {title && (
        <header className="dg-head-bar flex min-w-0 items-center gap-2 border-b border-foreground/[0.07] px-3.5 py-2 text-[13px]/5">
          <Workflow className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 truncate font-medium">{title}</span>
        </header>
      )}
      <div className="dg-scroll overflow-x-auto overscroll-x-contain" ref={watchEnd} onScroll={(e) => atEnd(e.currentTarget)}>
        <svg
          role="img"
          aria-label={label}
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          width="100%"
          className="mx-auto block"
          style={{ maxWidth: vw, minWidth: Math.round(vw * MIN_SCALE) }}
        >
          <title>{label}</title>
          <defs>
            <Arrowhead id={markers.base} className="dg-head" />
            <Arrowhead id={markers.highlight} className="dg-head dg-head-hl" />
          </defs>
          {groups.map((g) => (
            <GroupView key={g.id} g={g} />
          ))}
          {order.map((i) => (
            <EdgeLine
              key={i}
              e={edges[i]!}
              pts={routes[i]!}
              markers={markers}
            />
          ))}
          {nodes.map((n) => (
            <NodeView key={n.id} n={n} />
          ))}
          {order.map((i) => (
            <EdgeLabel key={i} e={edges[i]!} pts={routes[i]!} />
          ))}
        </svg>
      </div>
      {(legend?.length || caption) && (
        <figcaption className="dg-foot flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-foreground/[0.07] px-3.5 py-2 text-xs">
          {legend?.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-2">
              <LegendSwatch kind={l.kind} />
              {l.label}
            </span>
          ))}
          {caption && <span className="ml-auto">{caption}</span>}
        </figcaption>
      )}
    </figure>
  );
};
