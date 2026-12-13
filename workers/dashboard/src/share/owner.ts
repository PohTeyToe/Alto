import { useSyncExternalStore } from "react";
import { getCanvas, raiseWindow, setWindowRect } from "../canvas/store";
import { canvasViewport } from "../canvas/viewport";
import { addNote, checkpoint, getNotes, moveNote, newId, noteBounds, textNoteAt, updateNotes, type Note } from "../canvas/notes";
import { TITLE_H, withTitle, type Rect } from "../canvas/geometry";
import { getTabInfo, getTabs } from "../lib/tabs";
import { desktop } from "../terminal/bridge";
import { isBrowserId, isStoreId, isTerminalId } from "../lib/tab-ids";
import { terminalTexts } from "../terminal/TerminalPane";
import { imageDataUrl } from "../canvas/images";
import {
  KEY_PROTOCOL,
  SHARE_PROTOCOL,
  parseGuestOp,
  type Access,
  type GuestOp,
  type OwnerMessage,
  type Peer,
  type RoomMessage,
  type Scene,
  type SceneWindow,
  type Shot,
  type WindowKind,
} from "./protocol";

// The owner's side of shared frames: a frame (a rectangle note around
// windows) shared through the cloud's ShareRoom (workers/cloud/share.ts). This page
// publishes the frame's scene and window previews, shows guests' cursors,
// and applies guests' edits (write access only, checked by the room) inside
// the frame only. Shares are remembered in localStorage, by frame note id,
// and reconnect after a reload.

const KEY = "appos:shares";
const SHOT_MS = 2000;

interface SavedShare {
  id: string;
  key: string;
  access: Access;
}

/** "local": not shared, only simulated guests (demo mode). "replaced": another page shares it now (takeShareBack). */
type ShareStatus = "local" | "connecting" | "live" | "offline" | "replaced";

export interface ShareSession {
  frameId: string;
  id: string;
  key: string;
  access: Access;
  status: ShareStatus;
  peers: Peer[];
  /** Simulated guests (demo mode), local to this page. */
  ghosts: Peer[];
}

export interface Cursor {
  x: number;
  y: number;
  name: string;
  color: string;
  /** When it last clicked (a ripple). */
  clickAt?: number;
}

// --- Stores

let sessions: Record<string, ShareSession> = {};
let sheet: string | undefined;
const listeners = new Set<() => void>();
let snapshot = { sessions, sheet };
function emit() {
  snapshot = { sessions, sheet };
  for (const l of listeners) l();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useShares() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

const cursors = new Map<string, Cursor>();
const cursorListeners = new Set<() => void>();
let cursorVersion = 0;
function emitCursors() {
  cursorVersion++;
  for (const l of cursorListeners) l();
}
export function useCursors(): Map<string, Cursor> {
  useSyncExternalStore(
    (fn) => {
      cursorListeners.add(fn);
      return () => cursorListeners.delete(fn);
    },
    () => cursorVersion,
    () => cursorVersion,
  );
  return cursors;
}

function setCursor(key: string, c: { x: number | null; y: number | null; name?: string; color?: string }, click?: boolean) {
  if (c.x === null || c.y === null) {
    cursors.delete(key);
  } else {
    const prev = cursors.get(key);
    cursors.set(key, {
      name: c.name ?? prev?.name ?? "",
      color: c.color ?? prev?.color ?? "#888888",
      x: c.x,
      y: c.y,
      clickAt: click ? Date.now() : prev?.clickAt,
    });
  }
  emitCursors();
}

function patch(frameId: string, p: Partial<ShareSession>) {
  const s = sessions[frameId];
  if (!s) return;
  sessions = { ...sessions, [frameId]: { ...s, ...p } };
  emit();
}

export const openShareSheet = (frameId?: string) => {
  sheet = frameId;
  emit();
};

function loadSaved(): Record<string, SavedShare> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function save() {
  const out: Record<string, SavedShare> = {};
  for (const s of Object.values(sessions)) if (s.id) out[s.frameId] = { id: s.id, key: s.key, access: s.access };
  try {
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch {
    // Not remembered.
  }
}

// --- Hooks the canvas fills in

/** Set by the canvas: focus a window, and who's focused now. */
export const canvasHooks: { focus?: (id: string) => void; focused?: string } = {};

/** The signed-in owner's name, sent to every share's room when it opens and whenever it changes. */
let ownerName: string | undefined;
export function setOwnerName(name: string | undefined) {
  if (name === ownerName) return;
  ownerName = name;
  if (name) for (const frameId of live.keys()) sendTo(frameId, { t: "name", name });
}

// --- The frame and what's in it

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const inside = (f: Rect, p: { x: number; y: number }) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h;

export function frameOf(frameId: string): Extract<Note, { type: "rect" }> | undefined {
  const n = getNotes().notes.find((x) => x.id === frameId);
  return n?.type === "rect" ? n : undefined;
}

function boundsOf(n: Note): Rect | undefined {
  try {
    return noteBounds(n);
  } catch {
    return undefined;
  }
}

const kindOf = (id: string): WindowKind =>
  isTerminalId(id) ? "terminal" : isBrowserId(id) ? "browser" : isStoreId(id) ? "store" : "app";

/** The windows (app area) whose window, title bar included, is centred in the frame. */
function windowsIn(frame: Rect): SceneWindow[] {
  const { windows } = getCanvas();
  const open = new Set(getTabs());
  const out: SceneWindow[] = [];
  for (const [id, r] of Object.entries(windows)) {
    if (!open.has(id)) continue;
    if (!inside(frame, centre(withTitle(r)))) continue;
    const info = getTabInfo(id);
    out.push({
      id,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      order: r.order,
      name: info?.name ?? (kindOf(id) === "terminal" ? "Terminal" : kindOf(id) === "browser" ? "Browser" : "App"),
      // Only icons a guest's browser can load (not this page's blob: URLs).
      icon: info?.icon && !info.icon.startsWith("blob:") && info.icon.length < 100_000 ? info.icon : undefined,
      appKey: info?.appKey ?? id,
      kind: kindOf(id),
      focused: canvasHooks.focused === id,
    });
  }
  return out.sort((a, b) => a.order - b.order);
}

export function sceneOf(frameId: string): Scene | undefined {
  const frame = frameOf(frameId);
  if (!frame) return undefined;
  const { notes, background } = getNotes();
  return {
    frame: { id: frame.id, x: frame.x, y: frame.y, w: frame.w, h: frame.h },
    notes: notes.filter((n) => {
      if (n.id === frame.id) return true;
      const b = boundsOf(n);
      return !!b && inside(frame, centre(b));
    }),
    windows: windowsIn(frame),
    background,
  };
}

// --- Guests' edits (the room only forwards these with write access)

const lastMove = new Map<string, number>();

/** Applies a guest's edit, only to things inside the frame. Returns whether it did. */
export function applyOp(frameId: string, raw: GuestOp, from: string): boolean {
  const op = parseGuestOp(raw);
  const frame = frameOf(frameId);
  if (!op || !frame) return false;
  const clampIn = (c: { x: number; y: number }, dx: number, dy: number) => ({
    dx: Math.min(frame.x + frame.w, Math.max(frame.x, c.x + dx)) - c.x,
    dy: Math.min(frame.y + frame.h, Math.max(frame.y, c.y + dy)) - c.y,
  });
  switch (op.k) {
    case "note.add": {
      const b = boundsOf(op.note);
      if (!b || !inside(frame, centre(b))) return false;
      const taken = getNotes().notes.some((n) => n.id === op.note.id);
      addNote(taken ? { ...op.note, id: newId() } : op.note);
      return true;
    }
    case "note.move": {
      const n = getNotes().notes.find((x) => x.id === op.id);
      const b = n && boundsOf(n);
      if (!n || !b || n.id === frame.id || !inside(frame, centre(b))) return false;
      // One undo step per drag (moves from one guest less than a second apart).
      const k = `${from}:${n.id}`;
      if (Date.now() - (lastMove.get(k) ?? 0) > 1000) checkpoint();
      lastMove.set(k, Date.now());
      const { dx, dy } = clampIn(centre(b), op.dx, op.dy);
      updateNotes({ [n.id]: moveNote(n, dx, dy) });
      return true;
    }
    case "window.focus":
    case "window.move": {
      const w = windowsIn(frame).find((x) => x.id === op.id);
      if (!w) return false;
      if (op.k === "window.focus") {
        raiseWindow(w.id);
        canvasHooks.focus?.(w.id);
        return true;
      }
      const { dx, dy } = clampIn(centre(withTitle(w)), op.dx, op.dy);
      setWindowRect(w.id, { x: w.x + dx, y: w.y + dy, w: w.w, h: w.h });
      return true;
    }
  }
}

// --- Connections

interface Live {
  ws?: WebSocket;
  retry?: ReturnType<typeof setTimeout>;
  tries: number;
  lastScene?: string;
  shots: Map<string, string>;
  /** Image notes' pictures sent on this connection, by blob id. */
  images: Set<string>;
  shotTimer?: ReturnType<typeof setInterval>;
  closed: boolean;
}
const live = new Map<string, Live>();

function wsUrl(id: string) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/api/cloud/share/${id}/connect?role=owner`;
}

function sendTo(frameId: string, msg: OwnerMessage) {
  const ws = live.get(frameId)?.ws;
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

const hasGuests = (s: ShareSession) => s.peers.some((p) => p.role === "guest");

function connect(frameId: string) {
  const s = sessions[frameId];
  if (!s || !s.id || s.status === "local") return;
  let l = live.get(frameId);
  if (!l) {
    l = { tries: 0, shots: new Map(), images: new Set(), closed: false };
    live.set(frameId, l);
  }
  const L = l;
  const ws = new WebSocket(wsUrl(s.id), [SHARE_PROTOCOL, KEY_PROTOCOL + s.key]);
  L.ws = ws;
  ws.onopen = () => {
    L.tries = 0;
    patch(frameId, { status: "live" });
    if (ownerName) sendTo(frameId, { t: "name", name: ownerName });
    resend(frameId);
  };
  ws.onmessage = (e) => {
    let m: RoomMessage;
    try {
      m = JSON.parse(String(e.data));
    } catch {
      return;
    }
    onRoom(frameId, m);
  };
  ws.onclose = (e) => {
    if (L.ws !== ws) return;
    L.ws = undefined;
    for (const k of [...cursors.keys()]) if (k.startsWith(`${frameId}:`) && !k.includes(":ghost-")) cursors.delete(k);
    emitCursors();
    if (L.closed || e.code === 4000) {
      if (e.code === 4000) end(frameId);
      return;
    }
    // 4001: another page took over as owner. This one stops publishing and says so; the person can take it back.
    if (e.code === 4001) {
      patch(frameId, { status: "replaced", peers: [] });
      syncShotTimer(frameId);
      return;
    }
    patch(frameId, { status: "offline", peers: [] });
    // A refused socket (unknown share, not the owner) closes before opening.
    // Offline or not, it keeps trying at the 30 s cap: nothing else reconnects it.
    L.tries++;
    L.retry = setTimeout(() => connect(frameId), Math.min(30_000, 1000 * 2 ** Math.min(L.tries, 5)));
  };
}

function onRoom(frameId: string, m: RoomMessage) {
  switch (m.t) {
    case "welcome":
      patch(frameId, { peers: m.peers, access: m.access });
      return;
    case "peers": {
      patch(frameId, { peers: m.peers });
      const ids = new Set(m.peers.map((p) => `${frameId}:${p.id}`));
      for (const k of [...cursors.keys()]) if (k.startsWith(`${frameId}:`) && !k.includes(":ghost-") && !ids.has(k)) cursors.delete(k);
      emitCursors();
      syncShotTimer(frameId);
      return;
    }
    case "joined":
      resend(frameId);
      syncShotTimer(frameId);
      return;
    case "cursor":
      setCursor(`${frameId}:${m.from}`, { x: m.x, y: m.y, name: m.name, color: m.color }, m.click);
      return;
    case "op": {
      const peer = sessions[frameId]?.peers.find((p) => p.id === m.from);
      if (peer && m.op.k !== "note.move" && m.op.k !== "window.move") {
        const c = cursors.get(`${frameId}:${m.from}`);
        if (c) setCursor(`${frameId}:${m.from}`, { x: c.x, y: c.y }, true);
      }
      applyOp(frameId, m.op, m.from);
      return;
    }
    case "access":
      patch(frameId, { access: m.access });
      save();
      return;
    case "ended":
      end(frameId);
      return;
  }
}

/** Everything again, for someone who just joined (or after a reconnect). */
function resend(frameId: string) {
  const l = live.get(frameId);
  if (!l) return;
  l.lastScene = undefined;
  l.shots.clear();
  l.images.clear();
  publishScene(frameId);
  void takeShots(frameId);
}

/** Sends the frame's scene if it changed. The canvas calls this on every change. */
export function publishScene(frameId: string) {
  const l = live.get(frameId);
  const s = sessions[frameId];
  if (!l?.ws || !s) return;
  const scene = sceneOf(frameId);
  if (!scene) {
    // The frame was deleted: sharing it ends.
    void stopShare(frameId);
    return;
  }
  const raw = JSON.stringify(scene);
  if (raw === l.lastScene) return;
  l.lastScene = raw;
  sendTo(frameId, { t: "scene", scene });
  void sendImages(frameId, scene);
}

/** Image notes keep their bytes here (IndexedDB): guests get a downscaled copy, once. */
async function sendImages(frameId: string, scene: Scene) {
  const l = live.get(frameId);
  if (!l) return;
  for (const n of scene.notes) {
    if (n.type !== "image" || l.images.has(n.blob)) continue;
    l.images.add(n.blob);
    const src = await imageDataUrl(n.blob);
    if (src) sendTo(frameId, { t: "image", blob: n.blob, src });
    else l.images.delete(n.blob);
  }
}

export function publishAll() {
  for (const id of Object.keys(sessions)) publishScene(id);
}

function syncShotTimer(frameId: string) {
  const l = live.get(frameId);
  const s = sessions[frameId];
  if (!l) return;
  const want = !!s && s.status === "live" && hasGuests(s);
  if (want && !l.shotTimer) l.shotTimer = setInterval(() => void takeShots(frameId), SHOT_MS);
  if (!want && l.shotTimer) {
    clearInterval(l.shotTimer);
    l.shotTimer = undefined;
  }
}

/**
 * Where a window's app area is on screen, if a picture of the page there
 * shows just it: wholly in view, nothing above it (another window, a menu,
 * a sheet, the launcher), and big enough to read.
 */
function clearOnScreen(w: SceneWindow): DOMRect | undefined {
  if (document.hidden || document.querySelector("dialog[open], [role=menu], .canvas-launcher")) return undefined;
  const body = document.querySelector(`.canvas-window[data-window-id="${CSS.escape(w.id)}"] .canvas-window-body`);
  const view = canvasViewport()?.getBoundingClientRect();
  const r = body?.getBoundingClientRect();
  if (!r || !view || r.width < 120 || r.height < 80) return undefined;
  if (r.left < view.left || r.top < view.top || r.right > view.right || r.bottom > view.bottom) return undefined;
  const { windows } = getCanvas();
  const covered = Object.entries(windows).some(([id, o]) => {
    if (id === w.id || o.order <= w.order || !getTabs().includes(id)) return false;
    return o.x < w.x + w.w && w.x < o.x + o.w && o.y - TITLE_H < w.y + w.h && w.y < o.y + o.h;
  });
  return covered ? undefined : r;
}

/**
 * A window's preview: a Browser's page picture; for apps and terminals, a
 * picture of the page where the window is (appOS Desktop builds with
 * shell.capture, while it's clear on screen); else a terminal's text, or
 * none (the viewer shows the app's icon).
 */
async function shotOf(w: SceneWindow, prev: Shot | null): Promise<Shot | null> {
  const d = desktop();
  if (w.kind === "browser") {
    const src = await d?.browser.snapshot(w.id).catch(() => null);
    return src ? { kind: "image", src } : prev;
  }
  const r = d?.shell ? clearOnScreen(w) : undefined;
  if (r && d?.shell) {
    const src = await d.shell.capture({ x: r.left, y: r.top, width: r.width, height: r.height }).catch(() => null);
    if (src) return { kind: "image", src };
  }
  if (w.kind === "terminal") {
    const t = terminalTexts.get(w.id)?.();
    if (t) return { kind: "text", text: t.text, dark: t.dark };
  }
  // Off screen or covered now: keep the last picture.
  return prev;
}

async function takeShots(frameId: string) {
  const l = live.get(frameId);
  const scene = sceneOf(frameId);
  if (!l?.ws || !scene) return;
  for (const w of scene.windows) {
    const before = l.shots.get(w.id);
    const shot = await shotOf(w, before ? (JSON.parse(before) as Shot | null) : null);
    const raw = JSON.stringify(shot);
    if (l.shots.get(w.id) === raw) continue;
    l.shots.set(w.id, raw);
    sendTo(frameId, { t: "shot", id: w.id, shot });
  }
}

/** The owner's pointer, in world coordinates (null: off the canvas). */
let lastOwner = 0;
export function ownerCursor(p: { x: number; y: number } | null, click = false) {
  const now = Date.now();
  if (!click && p && now - lastOwner < 40) return;
  lastOwner = now;
  for (const [frameId, s] of Object.entries(sessions)) {
    if (s.status === "live" && hasGuests(s)) sendTo(frameId, { t: "cursor", x: p?.x ?? null, y: p?.y ?? null, ...(click ? { click } : {}) });
  }
}

// --- Owner actions

export function linkFor(s: Pick<ShareSession, "id" | "key">) {
  return `${location.origin}/share/${s.id}#k=${s.key}`;
}

/** Makes a share for a frame (signed in). */
export async function startShare(frameId: string, access: Access): Promise<void> {
  const res = await fetch("/api/cloud/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ access }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? "Sign in to share." : `Sharing failed (${res.status}).`);
  const { id, key } = (await res.json()) as { id: string; key: string };
  sessions = { ...sessions, [frameId]: { frameId, id, key, access, status: "connecting", peers: [], ghosts: sessions[frameId]?.ghosts ?? [] } };
  emit();
  save();
  connect(frameId);
}

/** Shares the frame from this page again after another page took it over (that one goes "replaced"). */
export function takeShareBack(frameId: string) {
  if (sessions[frameId]?.status !== "replaced") return;
  patch(frameId, { status: "connecting" });
  connect(frameId);
}

export function setAccess(frameId: string, access: Access) {
  patch(frameId, { access });
  save();
  sendTo(frameId, { t: "access", access });
}

export async function stopShare(frameId: string) {
  const s = sessions[frameId];
  if (!s) return;
  void fetch(`/api/cloud/share/${s.id}`, { method: "DELETE" }).catch(() => {});
  end(frameId);
}

function end(frameId: string) {
  const l = live.get(frameId);
  if (l) {
    l.closed = true;
    clearTimeout(l.retry);
    clearInterval(l.shotTimer);
    l.ws?.close();
    live.delete(frameId);
  }
  for (const g of sessions[frameId]?.ghosts ?? []) stopGhost(frameId, g.id);
  for (const k of [...cursors.keys()]) if (k.startsWith(`${frameId}:`)) cursors.delete(k);
  emitCursors();
  const { [frameId]: _gone, ...rest } = sessions;
  sessions = rest;
  if (sheet === frameId) sheet = undefined;
  emit();
  save();
}

let restored = false;
/** Reconnects the shares this browser made (once per page). */
export function restoreShares() {
  if (restored) return;
  restored = true;
  for (const [frameId, s] of Object.entries(loadSaved())) {
    if (!frameOf(frameId)) continue;
    sessions = { ...sessions, [frameId]: { frameId, id: s.id, key: s.key, access: s.access, status: "connecting", peers: [], ghosts: [] } };
    connect(frameId);
  }
  emit();
  save();
}

/** A frame's session, or a local one for demo mode when it isn't shared yet. */
function sessionFor(frameId: string): ShareSession {
  return (
    sessions[frameId] ?? {
      frameId,
      id: "",
      key: "",
      access: "write",
      status: "local",
      peers: [],
      ghosts: [],
    }
  );
}

// --- Demo mode: a simulated guest

const GHOSTS = [
  { name: "Alex", color: "#8e4ec6" },
  { name: "Sam", color: "#12a594" },
  { name: "Riley", color: "#f76b15" },
];
const ghostRuns = new Map<string, { stop: boolean }>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Starts a simulated guest in a frame: it joins, wanders, and clicks something. */
export function simulateGuest(frameId: string) {
  const frame = frameOf(frameId);
  if (!frame) return;
  const s = sessionFor(frameId);
  const used = new Set(s.ghosts.map((g) => g.name));
  const pick = GHOSTS.find((g) => !used.has(g.name)) ?? GHOSTS[0];
  const ghost: Peer = { id: `${pick.name.toLowerCase()}${s.ghosts.length || ""}`, ...pick, role: "guest", ghost: true };
  // Unshared frames get a local-only session so the ghost has somewhere to live.
  sessions = { ...sessions, [frameId]: { ...s, ghosts: [...s.ghosts, ghost] } };
  emit();
  const run = { stop: false };
  ghostRuns.set(`${frameId}:${ghost.id}`, run);
  void ghostScript(frameId, ghost, run);
}

export function stopGhost(frameId: string, ghostId: string) {
  const run = ghostRuns.get(`${frameId}:${ghostId}`);
  if (run) run.stop = true;
  ghostRuns.delete(`${frameId}:${ghostId}`);
  setCursor(`${frameId}:ghost-${ghostId}`, { x: null, y: null });
  sendTo(frameId, { t: "ghost-leave", id: ghostId });
  const s = sessions[frameId];
  if (!s) return;
  const ghosts = s.ghosts.filter((g) => g.id !== ghostId);
  if (s.status === "local" && !ghosts.length) {
    const { [frameId]: _gone, ...rest } = sessions;
    sessions = rest;
  } else sessions = { ...sessions, [frameId]: { ...s, ghosts } };
  emit();
}

/** Minimum-jerk easing: how hands move between two points. */
const ease = (t: number) => t * t * t * (10 - 15 * t + 6 * t * t);

async function ghostScript(frameId: string, ghost: Peer, run: { stop: boolean }) {
  const key = `${frameId}:ghost-${ghost.id}`;
  let pos = { x: 0, y: 0 };
  let lastSent = 0;
  const show = (p: { x: number; y: number }, click = false) => {
    pos = p;
    setCursor(key, { ...p, name: ghost.name, color: ghost.color }, click);
    const now = Date.now();
    if (click || now - lastSent > 45) {
      lastSent = now;
      sendTo(frameId, { t: "cursor", x: p.x, y: p.y, ...(click ? { click } : {}), ghost: { id: ghost.id, name: ghost.name, color: ghost.color } });
    }
  };
  /** A slightly curved, eased move, about as fast as a person's. */
  const moveTo = async (to: { x: number; y: number }) => {
    const from = pos;
    const z = getCanvas().camera.z || 1;
    const dist = Math.hypot(to.x - from.x, to.y - from.y) * z;
    const ms = Math.min(1500, Math.max(380, 260 + dist * 1.1));
    const bend = rand(-0.18, 0.18) * Math.hypot(to.x - from.x, to.y - from.y);
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const ctl = { x: (from.x + to.x) / 2 - ((to.y - from.y) / len) * bend, y: (from.y + to.y) / 2 + ((to.x - from.x) / len) * bend };
    const t0 = performance.now();
    for (;;) {
      if (run.stop) return;
      const t = Math.min(1, (performance.now() - t0) / ms);
      const e = ease(t);
      const a = (1 - e) * (1 - e);
      const b = 2 * (1 - e) * e;
      const c = e * e;
      show({ x: a * from.x + b * ctl.x + c * to.x, y: a * from.y + b * ctl.y + c * to.y });
      if (t >= 1) return;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
  };
  const frameNow = () => frameOf(frameId);
  const somewhere = (f: Rect, m = 0.15) => ({ x: f.x + f.w * rand(m, 1 - m), y: f.y + f.h * rand(m, 1 - m) });

  let f = frameNow();
  if (!f) return;
  // Comes in from outside the frame's lower left.
  show({ x: f.x - 40 / (getCanvas().camera.z || 1), y: f.y + f.h * rand(0.55, 0.85) });
  await sleep(500);
  await moveTo(somewhere(f, 0.2));
  await sleep(rand(350, 700));
  await moveTo(somewhere(f, 0.25));
  await sleep(rand(500, 900));
  if (run.stop || !(f = frameNow())) return;

  const access = sessions[frameId]?.access ?? "write";
  const target = windowsIn(f).filter((w) => !w.focused).sort(() => Math.random() - 0.5)[0];
  if (target && Math.random() < 0.6) {
    // A window's title bar: click it.
    const p = { x: target.x + target.w * rand(0.3, 0.6), y: target.y - TITLE_H / 2 };
    await moveTo(p);
    await sleep(rand(200, 380));
    if (run.stop) return;
    show(p, true);
    if (access === "write") applyOp(frameId, { k: "window.focus", id: target.id }, `ghost-${ghost.id}`);
  } else {
    // A free spot in the frame: say hi.
    const spot = freeSpot(f) ?? somewhere(f, 0.3);
    await moveTo(spot);
    await sleep(rand(250, 450));
    if (run.stop) return;
    show(spot, true);
    if (access === "write") {
      const z = getCanvas().camera.z || 1;
      applyOp(frameId, { k: "note.add", note: textNoteAt({ x: spot.x + 6 / z, y: spot.y }, z, "hi 👋") }, `ghost-${ghost.id}`);
    }
  }
  // Then hangs around, drifting now and then, like someone watching.
  while (!run.stop) {
    await sleep(rand(1800, 4200));
    if (run.stop || !(f = frameNow())) return;
    const near = { x: pos.x + rand(-1, 1) * f.w * 0.18, y: pos.y + rand(-1, 1) * f.h * 0.18 };
    await moveTo({
      x: Math.min(f.x + f.w * 0.92, Math.max(f.x + f.w * 0.08, near.x)),
      y: Math.min(f.y + f.h * 0.92, Math.max(f.y + f.h * 0.08, near.y)),
    });
  }
}

/** A spot in the frame clear of windows and notes, for a small note. */
function freeSpot(f: Rect & { id: string }): { x: number; y: number } | undefined {
  const taken: Rect[] = [
    ...windowsIn(f).map((w) => ({ x: w.x, y: w.y - TITLE_H, w: w.w, h: w.h + TITLE_H })),
    ...getNotes()
      .notes.filter((n) => n.id !== f.id)
      .map(boundsOf)
      .filter((b): b is Rect => !!b),
  ];
  const free = (p: { x: number; y: number }) =>
    !taken.some((t) => p.x > t.x - 60 && p.x < t.x + t.w + 20 && p.y > t.y - 30 && p.y < t.y + t.h + 30);
  for (let i = 0; i < 40; i++) {
    const p = { x: f.x + f.w * rand(0.08, 0.8), y: f.y + f.h * rand(0.12, 0.9) };
    if (free(p)) return p;
  }
  return undefined;
}
