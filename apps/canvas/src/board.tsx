// The board: a ground without edges that pans and zooms, the items on it, and everything a person does to them. What
// is drawn is the board's state with this person's gesture in hand laid over it (a drag, a stroke half drawn); a
// gesture becomes commands only when it is let go, as one step of undo. The bar, the tools, what is over the
// selection and the settings are their own files, and get what they need from here.
import { carriedOut, errorText } from "alto-ui/error-text";
import { composing } from "alto-ui/keys";
import { Confirm, Toasts, useNarrow, type Connection, type Toast } from "alto-ui/kit";
import { useTemplateAsked } from "alto-ui/templates";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MAX_ITEMS, MAX_PRESENT, type Item, type Kind, type LiveBox, type Patch, type Presence, type Settings, type Shape, type State } from "../shared/board";
import type { Commands } from "../backend/src/host";
import { R, align, boundsOf, clamp, distribute, union, type Box, type ById, type Edge, type Pt } from "../shared/geometry";
import { GenerateDialog, useAiBoard } from "./ai-board";
import { drawn, Drawer, NOTHING, still, type Drawing } from "./draw";
import { useBoardGestures, type Gesture } from "./gestures";
import { sendEvery } from "./glide";
import type { Pictures } from "./items";
import { batches, copies, inverse, newId, removals, restack, sawIn, settle, type Op } from "./ops";
import type { Other } from "./overlay";
import { pictureOf } from "./pictures";
import { SettingsPanel } from "./settings";
import { held, Stage } from "./stage";
import { StyleBar } from "./style-bar";
import { templateItems } from "./templates";
import { Toolbar } from "./tools";
import { TopBar } from "./top-bar";
import { useEvent } from "./use-event";
import { hasWords, useBoardWords } from "./words";

/** The board's commands, as the page sends them: the file's, or this browser's own. */
export type Send = { [K in keyof Commands]: (...args: Parameters<Commands[K]>) => Promise<unknown> };
export type Tool = "select" | "hand" | "pen" | "marker" | "eraser" | "shape" | "line" | "arrow" | "text" | "note";
/** Where the board is in the window: a board point p is on screen at p * k + (x, y). */
export type View = { x: number; y: number; k: number };

/** A board in this browser has no connection to lose. */
export const HERE: Connection = { reconnect: () => {}, degraded: false };

/** What the selection's controls do, each one step of undo. */
export type Actions = {
  /** Sets fields on the picked items of `kinds` (all of them with none). */
  set(fields: Record<string, unknown>, kinds?: Kind[]): void;
  order(to: "front" | "forward" | "backward" | "back"): void;
  align(edge: Edge): void;
  distribute(way: "across" | "down"): void;
  group(on: boolean): void;
  lock(on: boolean): void;
  duplicate(): void;
  remove(): void;
};

/** One step of undo: what was done, and what takes it back. */
export type Step = { undo: Op; redo: Op };

/** What the file says of a change: the items it changed, and those where somebody else's words stand above the first ones from here. */
export type Changed = (ids: string[] | undefined, below: string[] | undefined) => void;

const K_MIN = 0.05;
const K_MAX = 8;
/** Whether the keyboard is somewhere of its own: a field, words being written, a menu, a panel. */
const elsewhere = (target: EventTarget | null) => target instanceof Element && !!target.closest("input, textarea, [contenteditable], [role='menu'], [role='dialog'], [popover], .panel");
/** Whether a mouse's wheel zooms, on this device: a view setting, so this browser's storage is enough for it. */
const WHEEL = "canvas:wheel-zooms";

const NOBODY: readonly Other[] = [];

export function Board({ state, send, canEdit, connection, pictures, keepPicture, pictureMax, begun, movingOut, here, peers = NOBODY, onPresence, onShare, note, onCloseNote }: {
  state: State;
  send: Send;
  canEdit: boolean;
  connection: Connection;
  pictures: Pictures;
  /** Keeps a picture's data on the board, under a new name; `pictures` answers it from then on. */
  keepPicture: (id: string, data: string) => Promise<unknown>;
  /** The most characters a picture's data may be, where the board takes less than a file's does. */
  pictureMax?: number;
  /** Whether anybody changed the board yet, for one that isn't made before that (alto-ui/begun): drawing it is no change. */
  begun?: () => boolean;
  /** Whether the board is on its way out of this browser (alto-ui/move-in): words still being typed then wait until they are done. */
  movingOut?: () => boolean;
  /** How many have the board open by its link, this page among them: said in the bar once there are others. */
  here?: number;
  /** The others on the board now, the agents at work on it among them. */
  peers?: readonly Other[];
  /** Tells them where this page's cursor is, what is picked and what is in hand, whole each time. */
  onPresence?: (now: Omit<Presence, "tab">) => void;
  /** Opens Alto's Share sheet for the board. */
  onShare: () => Promise<unknown>;
  /** What the page itself has to say, with the board's own messages, and what closing one does (its id). */
  note?: Toast;
  onCloseNote?: (id: number) => void;
}) {
  const { items, settings } = state;
  const narrow = useNarrow();
  const people = peers.filter((p) => !p.agent);
  const root = useRef<HTMLDivElement>(null);
  const [view, setViewNow] = useState<View>({ x: 0, y: 0, k: 1 });
  /** How many times the person moved the view: one that moves by itself (glide) stops for them. */
  const moves = useRef(0);
  const setView = useCallback((next: View | ((v: View) => View)) => {
    moves.current++;
    setViewNow(next);
  }, []);
  const [tool, setTool] = useState<Tool>("select");
  const [shape, setShape] = useState<Shape>("round");
  /** What this person's tools draw with, where it isn't the board's own (its settings). */
  const [own, setOwn] = useState<Partial<Settings>>({});
  const look = useMemo(() => ({ ...settings, ...own }), [settings, own]);
  const [sel, setSel] = useState<string[]>([]);
  /** The gesture in hand, over the board's state: changes to items, an item being drawn, strokes under the eraser. */
  const [preview, setPreview] = useState<ReadonlyMap<string, Patch>>();
  const [draft, setDraft] = useState<Item>();
  const [faint, setFaint] = useState<ReadonlySet<string>>();
  const [space, setSpace] = useState(false);
  const [panel, setPanel] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [wheelZooms, setWheelZooms] = useState(() => localStorage.getItem(WHEEL) === "1");
  /** Whether the page's fonts are here: words are measured only then (onFit). */
  const [fonts, setFonts] = useState(document.fonts.status === "loaded");
  useEffect(() => void document.fonts.ready.then(() => setFonts(true)), []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const flash = (text: string) => setToasts([{ id: Date.now(), text, problem: true }]);

  /** What the AI's agent is drawing, over the board's state. */
  const [drawer] = useState(() => new Drawer(items));
  const [drawing, setDrawing] = useState<Drawing>(NOTHING);

  // Other connected tabs/people: their live drags merge underneath our own local gesture preview so everything moves
  // smoothly in real time (and connected arrows follow live too).
  const shown = useMemo(() => {
    let remoteLive: Map<string, LiveBox> | undefined;
    for (const p of peers) {
      if (!p.live) continue;
      remoteLive ??= new Map();
      for (const [id, box] of Object.entries(p.live)) remoteLive.set(id, box);
    }
    const all =
      preview || remoteLive
        ? items.map((item) => {
            const mine = preview?.get(item.id);
            if (mine) return { ...item, ...mine } as Item;
            const theirs = remoteLive?.get(item.id);
            if (theirs) return held(item, theirs);
            return item;
          })
        : items;
    const seen = all.some((item) => drawing.parts.has(item.id) || drawer.unseen(item.id))
      ? all.flatMap((item) => {
          const part = drawing.parts.get(item.id);
          return part ? (drawn(item, part) ?? []) : drawer.unseen(item.id) ? [] : [item];
        })
      : all;
    // What is being drawn by hand, here and by the others, until the board has it.
    const begun = [draft, ...peers.map((p) => p.drawing)].filter((d) => d !== undefined && !items.some((i) => i.id === d.id)) as Item[];
    return begun.length ? [...seen, ...begun] : seen;
  }, [items, preview, peers, draft, drawing, drawer]);
  const byId = useMemo(() => new Map(shown.map((item) => [item.id, item])), [shown]);
  const real = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const picked = useMemo(() => sel.flatMap((id) => byId.get(id) ?? []), [sel, byId]);

  // What the others see of this page: a new selection goes at once, the cursor and what is in hand about 30 times a
  // second, and less often the more people hear it or the more items move.
  const presence = useRef<Omit<Presence, "tab">>({ selection: [] });
  type Said = { cursor?: Pt; selection?: string[]; live?: Record<string, LiveBox>; drawing?: Item };
  const presenceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const presenceLast = useRef(0);
  const flushPresence = useEvent(() => {
    clearTimeout(presenceTimer.current);
    presenceTimer.current = undefined;
    presenceLast.current = performance.now();
    onPresence?.(presence.current);
  });
  const pushPresence = useEvent((patch: Said, immediate = false) => {
    if (!onPresence) return;
    const { cursor, selection, live, drawing } = { ...presence.current, ...patch };
    presence.current = { selection: selection!, ...(cursor && { cursor }), ...(live && { live }), ...(drawing && { drawing }) };
    const every = sendEvery(peers.length, Object.keys(live ?? {}).length);
    const wait = presenceLast.current + every - performance.now();
    if (immediate || wait <= 0) flushPresence();
    else presenceTimer.current ??= setTimeout(flushPresence, wait);
  });
  useEffect(() => () => clearTimeout(presenceTimer.current), []);
  useEffect(() => pushPresence({ selection: sel.slice(0, MAX_PRESENT) }, true), [sel, !onPresence, pushPresence]);
  useEffect(() => {
    if (!preview?.size) {
      if (presence.current.live) pushPresence({ live: undefined }, true);
      return;
    }
    const live: Record<string, LiveBox> = {};
    for (const [id, patch] of [...preview].slice(0, MAX_PRESENT)) {
      const { x, y, w, h, rot, size, from, to } = { ...real.get(id), ...patch } as Partial<LiveBox>;
      if (x === undefined || y === undefined) continue;
      live[id] = { x, y, ...(patch.w !== undefined && { w }), ...(patch.h !== undefined && { h }), ...(patch.rot !== undefined && { rot }), ...(patch.size !== undefined && { size }), ...(patch.from !== undefined && { from }), ...(patch.to !== undefined && { to }) };
    }
    pushPresence({ live });
  }, [preview, real, pushPresence]);
  // What is being drawn, the pen's strokes aside: those come once they are done.
  useEffect(() => {
    if (draft ? draft.kind !== "pen" : presence.current.drawing) pushPresence({ drawing: draft }, !draft);
  }, [draft, pushPresence]);
  // Once the board has what a gesture made, the gesture's own copy goes: until then it stays, so nothing jumps back.
  const gesture = useRef<Gesture>(undefined);
  useEffect(() => {
    if (gesture.current) return;
    setPreview(undefined);
    setDraft(undefined);
    setFaint(undefined);
  }, [items]);

  // Undo and redo: each step is what was done and what takes it back, as commands.
  const steps = useRef<Step[]>([]);
  const undone = useRef<Step[]>([]);
  const [, setTick] = useState(0);
  /** The items this page changed last: their words are fitted here (fit). */
  const touched = useRef(new Set<string>());
  /** When this page last changed each item itself: what it changed is there at once, where another's change glides. */
  const moved = useRef(new Map<string, number>());
  const mine = useEvent((id: string) => {
    // An item the agent draws has its size from the drawing in every frame.
    if (drawing.parts.has(id)) moved.current.set(id, performance.now());
    return !!preview?.has(id) || draft?.id === id || performance.now() - (moved.current.get(id) ?? -Infinity) < 1000;
  });
  const sendOp = async (op: Op, onChanged?: Changed) => {
    for (const batch of batches(op.add ?? [])) await send.add(batch);
    if (op.change?.length) {
      const made = (await send.change(op.change, op.was)) as { ids?: string[]; below?: string[] } | undefined;
      onChanged?.(made?.ids, made?.below);
    }
    if (op.remove?.length) {
      const kept: string[] = [];
      for (const ids of removals(op.remove, op.saw)) {
        const saw = op.saw && Object.fromEntries(ids.flatMap((id) => (op.saw![id] === undefined ? [] : [[id, op.saw![id]!]])));
        kept.push(...((((await send.remove(ids, saw)) ?? {}) as { kept?: string[] }).kept ?? []));
      }
      if (kept.length) flash(kept.length > 1 ? "Someone has written in some of those since, so they stay." : "Someone has written in that since, so it stays.");
    }
  };
  /** Does `op`, as one step of undo unless `record` is off, back to the items as they are in `before`. `onChanged`: the items the file says it changed. Answers whether the board took it. */
  async function run(op: Op, record = true, before: ById = real, onChanged?: Changed): Promise<boolean> {
    if (!op.add?.length && !op.change?.length && !op.remove?.length) return true;
    // What a remove takes away is what its person sees now.
    if (op.remove?.length && !op.saw) op = { ...op, saw: sawIn(op.remove.flatMap((id) => real.get(id) ?? [])) };
    if (record) {
      // Done again it takes away what its undo brought back: the items as they were in `before`.
      const again = op.remove?.length ? { ...op, saw: sawIn(op.remove.flatMap((id) => before.get(id) ?? [])) } : op;
      steps.current.push({ undo: inverse(op, before), redo: again });
      if (steps.current.length > 200) steps.current.shift();
      undone.current = [];
      setTick((n) => n + 1);
    }
    for (const { id } of [...(op.add ?? []), ...(op.change ?? [])]) {
      touched.current.add(id);
      moved.current.set(id, performance.now());
    }
    try {
      await sendOp(op, onChanged);
      return true;
    } catch (e) {
      // Refused: what the gesture left over the board goes, so nothing that isn't on it stays drawn.
      setDraft(undefined);
      setPreview(undefined);
      flash(errorText(e));
      // One still on its way as the connection ended is sent once it is back: it isn't given again.
      return carriedOut(e) === "no";
    }
  }
  const top = () => items.at(-1)?.z ?? 0;
  const full = (adding = 1) => {
    if (items.length + adding <= MAX_ITEMS) return false;
    flash(`A board keeps at most ${MAX_ITEMS} items. Remove some first.`);
    return true;
  };

  // The view

  const rect = () => root.current!.getBoundingClientRect();
  const toBoard = (clientX: number, clientY: number, v = view): Pt => {
    const r = rect();
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  };
  /** Zooms to `k`, the board point under `at` (in the window, from the board's corner) staying under it. */
  const zoomAt = (k: number, at?: Pt) =>
    setView((v) => {
      const r = rect();
      const p = at ?? { x: r.width / 2, y: r.height / 2 };
      const next = clamp(k, K_MIN, K_MAX);
      return { k: next, x: p.x - ((p.x - v.x) / v.k) * next, y: p.y - ((p.y - v.y) / v.k) * next };
    });
  /** The view that shows all of `boxes`, clear of the bars (`room`: the pixels left free across, over and under them), no closer than `closest`; with none, the board's middle. */
  function viewOf(boxes: Box[], closest: number, room = { x: 64, top: 76, bottom: 76 }): View {
    const r = rect();
    if (!boxes.length) return { x: r.width / 2, y: r.height / 2, k: 1 };
    const box = union(boxes);
    const k = clamp(Math.min((r.width - room.x) / Math.max(box.w, 1), (r.height - room.top - room.bottom) / Math.max(box.h, 1)), K_MIN, closest);
    return { k, x: r.width / 2 - (box.x + box.w / 2) * k, y: (r.height + room.top - room.bottom) / 2 - (box.y + box.h / 2) * k };
  }
  const fit = (boxes: Box[], closest = 2) => setView(viewOf(boxes, closest));
  /** Goes to `to` in one move, unless the person moves the view meanwhile. */
  function glide(to: View) {
    if (still()) return setViewNow(to);
    const from = view;
    const mine = moves.current;
    const start = performance.now();
    const r = rect();
    const mid = (v: View) => ({ x: (r.width / 2 - v.x) / v.k, y: (r.height / 2 - v.y) / v.k });
    const a = mid(from);
    const b = mid(to);
    const step = (now: number) => {
      if (moves.current !== mine) return;
      const t = clamp((now - start) / 500, 0, 1);
      const e = 1 - (1 - t) ** 3;
      const k = from.k * (to.k / from.k) ** e;
      setViewNow({ k, x: r.width / 2 - (a.x + (b.x - a.x) * e) * k, y: r.height / 2 - (a.y + (b.y - a.y) * e) * k });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const boxes = (of: readonly Item[]) => of.map((item) => boundsOf(item, byId));
  // A board opens on what is on it.
  useLayoutEffect(() => fit(boxes(items), 1), []);
  // A template goes on a board with nothing on it, as one step of undo.
  useTemplateAsked(canEdit, (name) => {
    const made = items.length ? undefined : templateItems(name);
    if (!made) return;
    void run({ add: made });
    const all: ById = new Map(made.map((item) => [item.id, item]));
    fit(made.map((item) => boundsOf(item, all)), 1);
  });

  const onWheel = useEvent((e: WheelEvent) => {
    e.preventDefault();
    const r = rect();
    // A pinch on a trackpad comes as a wheel with Ctrl held.
    if (e.ctrlKey || e.metaKey || (wheelZooms && !e.shiftKey && Math.abs(e.deltaY) >= 4 && !e.deltaX)) zoomAt(view.k * Math.exp(-clamp(e.deltaY, -30, 30) * (e.ctrlKey ? 0.012 : 0.006)), { x: e.clientX - r.left, y: e.clientY - r.top });
    else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
  });
  // Safari's pinch on a trackpad is a gesture of its own.
  const pinchFrom = useRef(1);
  const onGesture = useEvent((e: Event) => {
    e.preventDefault();
    const g = e as Event & { scale: number; clientX: number; clientY: number };
    if (e.type === "gesturestart") return void (pinchFrom.current = view.k);
    const r = rect();
    zoomAt(pinchFrom.current * g.scale, { x: g.clientX - r.left, y: g.clientY - r.top });
  });
  useEffect(() => {
    const el = root.current!;
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGesture);
    el.addEventListener("gesturechange", onGesture);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGesture);
      el.removeEventListener("gesturechange", onGesture);
    };
  }, []);

  // Words and gestures

  const { editing, setEditing, addWords, onText, onFit } = useBoardWords({ real, canEdit, send, look, root, steps, touched, gesture, preview, drawingParts: drawing.parts, run, top, full, setDraft, setSel, setToasts, movingOut, begun });
  const { band, guides, joining, busy, drop, onPointerDown, onPointerMove, onPointerUp } = useBoardGestures({ items, byId, real, picked, sel, setSel, settings, look, tool, setTool, shape, canEdit, space, view, setView, minZoom: K_MIN, maxZoom: K_MAX, root, gesture, preview, setPreview, draft, setDraft, setFaint, editing, setEditing, addWords, rect, toBoard, boxes, pushPresence, run, top, full });

  // What is done to the selection

  const loose = picked.filter((i) => !i.lock);
  const actions: Actions = {
    set(fields, kinds) {
      run(settle({ change: loose.filter((i) => !kinds || kinds.includes(i.kind)).map((i) => ({ id: i.id, ...fields })) }, items, real));
    },
    order: (to) => run({ change: restack(picked, items, to) }),
    align: (edge) => run(settle({ change: align(loose, byId, edge) }, items, real)),
    distribute: (way) => run(settle({ change: distribute(loose, byId, way) }, items, real)),
    group(on) {
      const group = on ? newId() : null;
      run({ change: picked.map((i) => ({ id: i.id, group })) });
    },
    lock: (on) => run({ change: picked.map((i) => ({ id: i.id, lock: on ? true : null })) }),
    duplicate: () => paste(picked, 24),
    remove() {
      run(settle({ remove: loose.map((i) => i.id) }, items, real));
      setSel(picked.filter((i) => i.lock).map((i) => i.id));
    },
  };

  /** Puts copies of `of` on the board, `by` down and right of where they were, and picks them. */
  function paste(of: readonly Item[], by: number) {
    if (!of.length || full(of.length)) return;
    const made = copies(of, byId, by, by, top());
    run({ add: made });
    setSel(made.map((i) => i.id));
  }
  /** What was copied, and how many times it was pasted since: each lands a step further. */
  const clip = useRef<{ items: Item[]; times: number }>(undefined);
  const onCopy = useEvent((e: ClipboardEvent) => {
    if (elsewhere(e.target) || !picked.length) return;
    e.preventDefault();
    // Lines joined to what isn't copied let go; the copy's ids are its own, so pasting twice makes two sets.
    clip.current = { items: copies(picked, byId, 0, 0, 0), times: 0 };
    e.clipboardData?.setData("text/plain", picked.flatMap((i) => (hasWords(i) ? [(i as { text: string }).text] : [])).join("\n"));
    if (e.type === "cut" && canEdit) actions.remove();
  });
  const onPaste = useEvent((e: ClipboardEvent) => {
    if (elsewhere(e.target) || !canEdit) return;
    e.preventDefault();
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    const r = rect();
    const at = toBoard(r.left + r.width / 2, r.top + r.height / 2);
    if (files.length) return void addPictures(files, at);
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const mine = clip.current;
    if (mine && (!text || text === mine.items.flatMap((i) => (hasWords(i) ? [(i as { text: string }).text] : [])).join("\n"))) return paste(mine.items, 24 * ++mine.times);
    if (!text.trim() || full()) return;
    const item: Item = { id: newId(), kind: "text", x: R(at.x - 120), y: R(at.y), w: 240, h: 28, rot: 0, z: top() + 1, text: text.slice(0, 4000), size: look.textSize, font: look.font, bold: false, italic: false, align: "left", color: "auto" };
    run({ add: [item] });
    setSel([item.id]);
  });

  /** Puts pictures on the board around `at`, each shown no wider than 480. */
  async function addPictures(files: Blob[], at: Pt) {
    if (full(files.length)) return;
    let n = 0;
    for (const file of files) {
      try {
        const picture = await pictureOf(file, pictureMax);
        const id = newId();
        await keepPicture(id, picture.data);
        const k = Math.min(1, 480 / picture.w, 480 / picture.h);
        const w = Math.max(8, R(picture.w * k));
        const h = Math.max(8, R(picture.h * k));
        const item: Item = { id: newId(), kind: "image", image: id, x: R(at.x - w / 2 + n * 24), y: R(at.y - h / 2 + n * 24), w, h, rot: 0, z: top() + 1 + n };
        n++;
        run({ add: [item] });
        setSel([item.id]);
      } catch (e) {
        flash(errorText(e));
      }
    }
    setTool("select");
  }
  const chooser = useRef<HTMLInputElement>(null);

  const ai = useAiBoard({ items, real, drawer, setDrawing, canEdit, send, steps, undone, touched, moves, setTick, setSel, setToasts, flash, top, full, rect, toBoard, viewOf, glide });
  function undo(back: boolean) {
    const step = (back ? steps : undone).current.pop();
    if (!step) return;
    ai.stopIfMaking(step);
    (back ? undone : steps).current.push(step);
    setTick((n) => n + 1);
    const op = back ? step.undo : step.redo;
    run(op, false);
    // What it brought back or changed is picked, each once: a line that moved with what it is joined to is in the step twice.
    setSel([...new Set([...(op.add ?? []), ...(op.change ?? [])].map((i) => i.id))]);
  }

  // While it goes on a toast says so, with Stop, and no other message takes its place. Undoing the board stops it too (undo).
  const shownToasts = useMemo<Toast[]>(
    () => [...(ai.isMaking ? [{ id: 0, text: "Drawing your board…", busy: true, action: { label: "Stop", run: () => ai.stopMaking() } }] : []), ...(note ? [note] : []), ...toasts],
    [ai.isMaking, ai.stopMaking, note, toasts],
  );

  // The keyboard

  const onKeyDown = useEvent((e: KeyboardEvent) => {
    if (e.key === " " && !elsewhere(e.target)) {
      e.preventDefault();
      return setSpace(true);
    }
    if (elsewhere(e.target) || composing(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const done = () => e.preventDefault();
    if (e.shiftKey && !mod && e.code === "Digit1") return done(), fit(boxes(items));
    if (e.shiftKey && !mod && e.code === "Digit2") return done(), picked.length && fit(boxes(picked));
    if (e.shiftKey && !mod && e.code === "Digit0") return done(), zoomAt(1);
    if (!mod && (key === "=" || key === "+")) return done(), zoomAt(view.k * 1.25);
    if (!mod && key === "-") return done(), zoomAt(view.k / 1.25);
    if (mod && key === "a") return done(), setSel(items.filter((i) => !i.lock).map((i) => i.id));
    if (key === "Escape") return gesture.current ? drop() : sel.length ? setSel([]) : setTool("select");
    if (!canEdit) return;
    if (mod && key === "z") return done(), undo(!e.shiftKey);
    if (mod && key === "y") return done(), undo(false);
    if (mod && key === "d") return done(), actions.duplicate();
    if (mod && key === "g") return done(), picked.length > 1 || e.shiftKey ? actions.group(!e.shiftKey) : undefined;
    if (mod) return;
    const tools: Record<string, Tool> = { v: "select", h: "hand", p: "pen", m: "marker", e: "eraser", l: "line", a: "arrow", t: "text", n: "note" };
    if (tools[key]) return setTool(tools[key]);
    if (key === "r" || key === "o") return setShape(key === "r" ? "rect" : "ellipse"), setTool("shape");
    if (!picked.length) return;
    if (key === "Backspace" || key === "Delete") return done(), actions.remove();
    if (key === "Enter" && picked.length === 1 && hasWords(picked[0]!) && !picked[0]!.lock) return done(), setEditing(picked[0]!.id);
    if (key === "]") return actions.order(e.shiftKey ? "front" : "forward");
    if (key === "[") return actions.order(e.shiftKey ? "back" : "backward");
    if (key === "}") return actions.order("front");
    if (key === "{") return actions.order("back");
    const step = e.shiftKey ? (settings.snap ? settings.grid : 10) : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
    if (by) return done(), run(settle({ change: loose.map((i) => ({ id: i.id, x: R(i.x + by[0]!), y: R(i.y + by[1]!) })) }, items, real));
  });
  useEffect(() => {
    const up = (e: KeyboardEvent) => e.key === " " && setSpace(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", up);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", up);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  // The ground's pattern keeps to the board: its step doubles while it would be too fine to see.
  let step = settings.grid * view.k;
  while (step < 14) step *= 2;
  const pointer = space || tool === "hand" || !canEdit ? "hand" : tool === "select" ? "select" : tool === "eraser" ? "eraser" : "cross";

  return (
    <>
      <div
        ref={root}
        className="cv"
        data-refocus
        data-bg={settings.bg}
        data-pointer={pointer}
        data-held={gesture.current?.kind === "pan" || undefined}
        tabIndex={-1}
        style={{ backgroundSize: `${step}px ${step}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => pushPresence({ cursor: undefined }, true)}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => canEdit && e.preventDefault()}
        onDrop={(e) => {
          if (!canEdit) return;
          e.preventDefault();
          void addPictures([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")), toBoard(e.clientX, e.clientY));
        }}
      >
        <Stage items={shown} parts={drawing.parts} peers={peers} agent={drawing.cursor} mine={mine} view={view} picked={sel} editing={editing} faint={faint} ready={fonts} pictures={pictures} onText={onText} onFit={onFit} canEdit={canEdit && tool === "select"} band={band} guides={guides} joining={joining} quiet={busy} />
      </div>
      {!items.length && !draft && !ai.isMaking && <p className="alone cv-blank">{canEdit ? "Pick a tool below and draw, or drop a picture in." : "Nothing on this board yet."}</p>}

      <TopBar
        narrow={narrow}
        canEdit={canEdit}
        canUndo={steps.current.length > 0}
        canRedo={undone.current.length > 0}
        onUndo={() => undo(true)}
        onRedo={() => undo(false)}
        people={people}
        here={here}
        zoom={view.k}
        minZoom={K_MIN}
        maxZoom={K_MAX}
        hasItems={items.length > 0}
        hasPicked={picked.length > 0}
        onSelectAll={() => setSel(items.filter((i) => !i.lock).map((i) => i.id))}
        onFitAll={() => fit(boxes(items))}
        onFitPicked={() => fit(boxes(picked))}
        onZoom={(k) => zoomAt(k)}
        genOpen={ai.genOpen}
        isMaking={ai.isMaking}
        onOpenGenerate={ai.openGenerate}
        panel={panel}
        onTogglePanel={() => setPanel(!panel)}
        onOpenSettings={() => setPanel(true)}
        onShare={() => void onShare().catch((e: unknown) => flash(errorText(e)))}
      />

      {canEdit && !busy && !!picked.length && tool === "select" && <StyleBar picked={picked} box={union(boxes(picked))} view={view} narrow={narrow} actions={actions} onEdit={picked.length === 1 && hasWords(picked[0]!) && !picked[0]!.lock && !editing ? () => setEditing(picked[0]!.id) : undefined} />}
      {canEdit && <Toolbar tool={tool} shape={shape} look={look} narrow={narrow} onTool={setTool} onShape={(s) => (setShape(s), setTool("shape"))} onLook={(fields) => setOwn((o) => ({ ...o, ...fields }))} onPicture={() => chooser.current?.click()} />}
      {canEdit && (
        <input
          ref={chooser}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const r = rect();
            void addPictures([...(e.target.files ?? [])], toBoard(r.left + r.width / 2, r.top + r.height / 2));
            e.target.value = "";
          }}
        />
      )}
      {panel && (
        <SettingsPanel
          settings={settings}
          canEdit={canEdit}
          wheelZooms={wheelZooms}
          onWheelZooms={(on) => {
            setWheelZooms(on);
            localStorage.setItem(WHEEL, on ? "1" : "0");
          }}
          onSet={(fields) => {
            // What this person's tools had of their own gives way to what the board is now told.
            setOwn((o) => Object.fromEntries(Object.entries(o).filter(([key]) => !(key in fields))));
            send.settings(fields).catch((e: unknown) => flash(errorText(e)));
          }}
          count={items.length}
          onClear={() => setClearing(true)}
          onClose={() => setPanel(false)}
        />
      )}
      <GenerateDialog open={ai.genOpen} onOpenChange={ai.setGenOpen} prompt={ai.genPrompt} onPromptChange={ai.setPrompt} error={ai.genError} onGenerate={() => void ai.runGenerate()} />
      <Confirm
        open={clearing}
        onOpenChange={setClearing}
        title="Clear the board?"
        action="Clear"
        onAction={() => {
          run({ remove: items.map((i) => i.id) });
          setSel([]);
        }}
      >
        Everything on it goes, for everyone on the board. Undo brings it back while this page stays open.
      </Confirm>
      <Toasts connection={connection} canEdit={canEdit} toasts={shownToasts} onClose={(id) => (onCloseNote?.(id), setToasts((all) => all.filter((t) => t.id !== id)))} />
    </>
  );
}
