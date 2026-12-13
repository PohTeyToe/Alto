import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { closeTab, useTabInfo, useTabs } from "../lib/tabs";
import { TabPane, activeAppId } from "../pages/AppView";
import { PRODUCT_NAME } from "../name";
import {
  INTERACTIVE_ZOOM,
  bounds,
  clampZoom,
  fitRect,
  overlaps,
  placeWindow,
  visibleFraction,
  zoomAt,
  type Camera,
  type Rect,
} from "./geometry";
import {
  HOME_ID,
  freshCanvas,
  getCanvas,
  pruneWindows,
  raiseWindow,
  setCamera,
  setWindowRect,
  useCanvas,
} from "./store";
import { CANVAS_PINCH, pinchFactor, type CanvasPinch } from "./pinch";
import { Launcher, openLauncher, takePlacement } from "./Launcher";
import { PlaceTool } from "./PlaceTool";
import { MiniNotes, NoteTools, NotesLayer, notesBounds, startText, useImageInput, useNoteInput, useNoteKeys } from "./Annotations";
import { getNotes, useNotes, type Note } from "./notes";
import { DesktopIcons, useFolderDrop } from "./DesktopIcons";
import { ShareLayer, frameAt } from "../share/OwnerUI";
import { canvasHooks, openShareSheet, useShares } from "../share/owner";
import { Menu } from "../components/HomeSheets";
import "./canvas.css";
import "./annotate.css";

const NEW_WINDOW = { w: 900, h: 640 };
const getCamera = () => getCanvas().camera;
const getViewport = () => document.querySelector<HTMLElement>("[data-testid=canvas]");
const MIN_W = 280;
const MIN_H = 180;
const FLY_MS = 320;
/** The title bar sits above a window's rect (the rect is the app's own size). */
const TITLE_H = 30;
const withTitle = (r: Rect): Rect => ({ x: r.x, y: r.y - TITLE_H, w: r.w, h: r.h + TITLE_H });

type Corner = "nw" | "ne" | "sw" | "se";

/** The windows on screen: the store keeps Home's rect only as an anchor. */
const shownWindows = (windows: Record<string, Rect>) =>
  Object.entries(windows)
    .filter(([id]) => id !== HOME_ID)
    .map(([, r]) => r);

/**
 * A new window's rect: centred on `at`, or the nearest free slot around it
 * (a window's width or height away), else stepped off the windows there.
 */
function placeNear(at: { x: number; y: number }, taken: Rect[]): Rect {
  const { w, h } = NEW_WINDOW;
  const centred = { x: Math.round(at.x - w / 2), y: Math.round(at.y - (h - TITLE_H) / 2), w, h };
  const free = (r: Rect) => !taken.some((t) => overlaps(withTitle(r), t, 16));
  const slots: Rect[] = [];
  for (let ring = 1; ring <= 2; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        slots.push({ ...centred, x: centred.x + i * (w + 40), y: centred.y + j * (h + TITLE_H + 40) });
      }
    }
  }
  const dist = (r: Rect) => Math.hypot(r.x - centred.x, (r.y - centred.y) * 1.4);
  const slot = [centred, ...slots.sort((a, b) => dist(a) - dist(b))].find(free);
  if (slot) return slot;
  const r = { ...centred };
  while (taken.some((t) => Math.abs(t.x - r.x) < 16 && Math.abs(t.y + TITLE_H - r.y) < 16)) {
    r.x += 32;
    r.y += 32;
  }
  return r;
}

/** The world point at the viewport's centre. */
const viewCentre = (cam: Camera, size: { w: number; h: number }) =>
  size.w ? { x: (size.w / 2 - cam.x) / cam.z, y: (size.h / 2 - cam.y) / cam.z } : undefined;

/** Keyboard focus is in a window (an app frame, a terminal, Home's controls). */
/** Keyboard focus is in a window (an app frame, a terminal) or a note being edited. */
const focusInWindow = () => !!document.activeElement?.closest(".canvas-window, .canvas-note-editing");

/**
 * The canvas window manager: Home and every open tab as windows on one
 * zoomable, pannable plane. One world element carries the camera as a CSS
 * transform, so app frames stay alive (and laid out at their own size)
 * while the view moves. A frame takes pointer and keyboard input when its
 * window is focused and no gesture is running, at any zoom; other windows
 * have a shield, so a click there focuses the window and dragging and
 * scrolling move the canvas. One uniform scale() on the world maps pointer
 * events into frames correctly; xterm needs its own fix (TerminalPane).
 */
export function Canvas({ hidden }: { hidden: boolean }) {
  const tabs = useTabs();
  const { camera, windows } = useCanvas();
  const location = useLocation();
  const navigate = useNavigate();
  const active = activeAppId(location.pathname);
  // Home is the launcher here (Cmd+K), not a window; "/" focuses none.
  const focused = active;
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [gesture, setGesture] = useState(false);
  const [flying, setFlying] = useState(false);
  const flyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The next focus change came from the canvas itself: don't fly to it. */
  const selfNav = useRef(false);
  // What the page loads on is already where the saved camera looks.
  const flownTo = useRef<string | undefined>(freshCanvas ? undefined : focused);

  const fly = useCallback((target: Camera) => {
    setFlying(true);
    setCamera(target);
    clearTimeout(flyTimer.current);
    flyTimer.current = setTimeout(() => setFlying(false), FLY_MS + 30);
  }, []);
  const stopFlying = () => {
    clearTimeout(flyTimer.current);
    setFlying(false);
  };

  // Viewport size.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // First run: show Home.
  const fittedFresh = useRef(false);
  useEffect(() => {
    if (!freshCanvas || fittedFresh.current || size.w === 0) return;
    fittedFresh.current = true;
    setCamera(fitRect(withTitle(getCanvas().windows[HOME_ID]), size.w, size.h, 32, 1));
  }, [size]);

  // Every tab has a window. One picked in the launcher (or App Store) is
  // drawn: the place tool arms, and the window waits for it. Others centre
  // where they were asked to (a folder icon), else on the viewport's centre,
  // or the nearest free slot around it. Opening never moves the camera.
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const [placing, setPlacing] = useState<string>();
  const placingRef = useRef<string>(undefined);
  const setPlacingNow = (id: string | undefined) => {
    placingRef.current = id;
    setPlacing(id);
  };
  useLayoutEffect(() => {
    pruneWindows(tabs);
    if (placingRef.current && !tabs.includes(placingRef.current)) setPlacingNow(undefined);
    const current = getCanvas().windows;
    for (const id of tabs) {
      if (current[id] || id === placingRef.current) continue;
      const p = takePlacement();
      if (p?.draw && !hiddenRef.current && sizeRef.current.w) {
        // A second pick while one waits: the first one is dropped.
        if (placingRef.current) closeTab(placingRef.current);
        setPlacingNow(id);
        continue;
      }
      // No camera move to a window that just opened.
      flownTo.current = id;
      const at = p?.at ?? viewCentre(getCanvas().camera, sizeRef.current);
      if (!at) {
        const taken = Object.values(getCanvas().windows);
        setWindowRect(id, placeWindow(getCanvas().windows[HOME_ID], taken, NEW_WINDOW.w, NEW_WINDOW.h, TITLE_H + 32));
        continue;
      }
      const others = shownWindows(getCanvas().windows).map(withTitle);
      setWindowRect(id, placeNear(at, others));
    }
  }, [tabs]);

  const launch = useCallback(() => openLauncher(), []);

  // The route before the one a waiting window opened, to go back on cancel.
  const paths = useRef<{ prev?: string; cur: string }>({ cur: location.pathname });
  useEffect(() => {
    if (paths.current.cur !== location.pathname) paths.current = { prev: paths.current.cur, cur: location.pathname };
  }, [location.pathname]);

  const placeAt = useCallback((r: Rect) => {
    const id = placingRef.current;
    if (!id) return;
    setPlacingNow(undefined);
    flownTo.current = id;
    setWindowRect(id, { x: r.x, y: r.y + TITLE_H, w: r.w, h: Math.max(MIN_H, r.h - TITLE_H) });
    raiseWindow(id);
  }, []);
  const cancelPlace = useCallback(() => {
    const id = placingRef.current;
    if (!id) return;
    setPlacingNow(undefined);
    closeTab(id);
    if (activeAppId(paths.current.cur) === id) {
      const prev = paths.current.prev;
      const back = prev && activeAppId(prev) !== id ? prev : "/";
      // Back to where it was, without a camera move.
      if (activeAppId(back)) selfNav.current = true;
      flownTo.current = undefined;
      navigate(back);
    }
  }, [navigate]);
  // Leaving the canvas (Tabs layout) opens a waiting window the usual way.
  useEffect(() => {
    if (hidden && placingRef.current) {
      const id = placingRef.current;
      setPlacingNow(undefined);
      const at = viewCentre(getCanvas().camera, sizeRef.current) ?? { x: 0, y: 0 };
      setWindowRect(id, placeNear(at, shownWindows(getCanvas().windows).map(withTitle)));
    }
  }, [hidden]);

  // Cmd+K opens the launcher from anywhere but a window's own input (keys
  // typed in an app frame never reach this page).
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      if (focusInWindow() || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      launch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, launch]);

  // Focus follows the route (header tabs, Home links, new terminals): raise
  // the window and, unless the canvas itself asked, fly to it when it is
  // mostly off screen.
  const focusedRect = focused ? windows[focused] : undefined;
  useEffect(() => {
    if (!focused || !focusedRect || size.w === 0) return;
    raiseWindow(focused);
    if (flownTo.current === focused) return;
    flownTo.current = focused;
    if (selfNav.current) {
      selfNav.current = false;
      return;
    }
    if (hidden) return;
    const cam = getCanvas().camera;
    if (visibleFraction(focusedRect, cam, size.w, size.h) < 0.7 || cam.z < INTERACTIVE_ZOOM) {
      fly(fitRect(withTitle(focusedRect), size.w, size.h, 48, 1));
    }
  }, [focused, focusedRect, size, hidden, fly]);

  const focusWindow = useCallback(
    (id: string) => {
      raiseWindow(id);
      if (id === focused) return;
      selfNav.current = true;
      flownTo.current = undefined;
      navigate(id === HOME_ID ? "/" : `/apps/${id}`);
    },
    [focused, navigate],
  );

  // Guests with edit access focus windows in a shared frame.
  canvasHooks.focus = focusWindow;
  const [frameMenu, setFrameMenu] = useState<{ x: number; y: number; frame: string }>();
  const { sessions: shares } = useShares();

  const fitWindow = useCallback(
    (id: string) => {
      const r = getCanvas().windows[id];
      if (r && size.w) fly(fitRect(withTitle(r), size.w, size.h, 24, 1.5));
    },
    [size, fly],
  );

  const fitAll = useCallback(() => {
    const notes = notesBounds(getNotes().notes);
    const b = bounds([...shownWindows(getCanvas().windows).map(withTitle), ...(notes ? [notes] : [])]);
    if (b && size.w) fly(fitRect(b, size.w, size.h, 56, 1));
  }, [size, fly]);

  const zoomBy = useCallback(
    (factor: number) => {
      if (!size.w) return;
      fly(zoomAt(getCanvas().camera, factor, size.w / 2, size.h / 2));
    },
    [size, fly],
  );

  // Wheel: trackpad scroll pans; pinch (ctrlKey) and Cmd/Ctrl+wheel zoom at
  // the pointer, anywhere, even over a focused window. A focused window
  // scrolls itself. Zoom is caught on the way down, so what is inside a
  // window (xterm, Home's lists) never takes it. Pinches inside app frames
  // and Browser views arrive as CANVAS_PINCH (./pinch.ts).
  useEffect(() => {
    const el = viewport.current;
    if (!el || hidden) return;
    const zoomTo = (p: CanvasPinch) => {
      stopFlying();
      const box = el.getBoundingClientRect();
      setCamera(zoomAt(getCanvas().camera, pinchFactor(p), p.clientX - box.left, p.clientY - box.top));
    };
    const onZoomWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      zoomTo({ clientX: e.clientX, clientY: e.clientY, deltaY: e.deltaY, deltaMode: e.deltaMode });
    };
    const onWheel = (e: WheelEvent) => {
      const target = e.target as Element;
      if (target.closest(".canvas-window.interactive .canvas-window-body")) return;
      e.preventDefault();
      stopFlying();
      const cam = getCanvas().camera;
      const line = e.deltaMode === 1 ? 16 : 1;
      setCamera({ ...cam, x: cam.x - e.deltaX * line, y: cam.y - e.deltaY * line });
    };
    const onInnerPinch = (e: Event) => zoomTo((e as CustomEvent<CanvasPinch>).detail);
    // Safari's trackpad pinch.
    let gestureScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      const box = el.getBoundingClientRect();
      setCamera(zoomAt(getCanvas().camera, g.scale / gestureScale, g.clientX - box.left, g.clientY - box.top));
      gestureScale = g.scale;
    };
    el.addEventListener("wheel", onZoomWheel, { passive: false, capture: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    window.addEventListener(CANVAS_PINCH, onInnerPinch);
    return () => {
      window.removeEventListener(CANVAS_PINCH, onInnerPinch);
      el.removeEventListener("wheel", onZoomWheel, { capture: true });
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [hidden]);

  // Keys: + / - zoom, 0 fits all, 1 is 100%, F fits the focused window.
  // Bare keys only when the keyboard is on the canvas itself (its background
  // or toolbar); inside a window they belong to it, and only Cmd/Ctrl + - 0
  // reach the canvas. (Keys typed in an app frame never reach this page.)
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      if (document.querySelector("[role=dialog], [role=menu], dialog[open]")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod && focusInWindow()) return;
      if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-" || e.key === "_") zoomBy(0.8);
      else if (e.key === "0") fitAll();
      else if (mod) return;
      else if (e.key === "1" && size.w) {
        const c = getCanvas().camera;
        fly(zoomAt(c, 1 / c.z, size.w / 2, size.h / 2));
      } else if ((e.key === "f" || e.key === "F") && focused) fitWindow(focused);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, zoomBy, fitAll, fitWindow, focused, size, fly]);

  // Background drag pans; two pointers pinch-zoom (touch).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // Notes (Annotations.tsx) get the first press on bare canvas or a note:
  // drawing, moving, resizing, erasing. What they don't take pans.
  const [draft, setDraft] = useState<Note>();
  const notesInput = useNoteInput({
    viewport: () => viewport.current,
    camera: () => getCanvas().camera,
    windows: () =>
      Object.fromEntries(
        Object.entries(getCanvas().windows)
          .filter(([id]) => id !== HOME_ID)
          .map(([id, r]) => [id, withTitle(r)]),
      ),
    moveWindow: (id, r) => setWindowRect(id, { x: r.x, y: r.y + TITLE_H, w: r.w, h: r.h - TITLE_H }),
    onDraft: setDraft,
  });
  const notePointer = useRef<number>(undefined);
  useNoteKeys(hidden);
  // Images first: folder drops leave image files to it.
  useImageInput(hidden, getViewport, getCamera);
  useFolderDrop(hidden, getViewport, getCamera);
  const { tool, background } = useNotes();
  const [bgOpen, setBgOpen] = useState(false);

  const onBgPointerDown = (e: ReactPointerEvent) => {
    const t = e.target as Element;
    const onNote = !!t.closest(".canvas-notes");
    if (t.closest(".canvas-note-editing")) return;
    if (t !== viewport.current && !t.classList.contains("canvas-world") && !onNote) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    stopFlying();
    // The keyboard comes back to the canvas (its shortcuts) from any window.
    viewport.current?.focus({ preventScroll: true });
    viewport.current?.setPointerCapture(e.pointerId);
    if (pointers.current.size === 0 && notePointer.current === undefined && notesInput.down(e)) {
      notePointer.current = e.pointerId;
      setGesture(true);
      return;
    }
    if (notePointer.current !== undefined) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setGesture(true);
  };
  const onBgPointerMove = (e: ReactPointerEvent) => {
    if (notePointer.current === e.pointerId) return notesInput.move(e);
    const ps = pointers.current;
    const prev = ps.get(e.pointerId);
    if (!prev) return;
    const cam = getCanvas().camera;
    if (ps.size === 1) {
      ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setCamera({ ...cam, x: cam.x + e.clientX - prev.x, y: cam.y + e.clientY - prev.y });
      return;
    }
    const [a, b] = [...ps.values()];
    const before = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a2, b2] = [...ps.values()];
    const after = { cx: (a2.x + b2.x) / 2, cy: (a2.y + b2.y) / 2, d: Math.hypot(a2.x - b2.x, a2.y - b2.y) };
    const box = viewport.current!.getBoundingClientRect();
    const z = zoomAt(cam, before.d > 0 ? after.d / before.d : 1, after.cx - box.left, after.cy - box.top);
    setCamera({ ...z, x: z.x + after.cx - before.cx, y: z.y + after.cy - before.cy });
  };
  const onBgPointerUp = (e: ReactPointerEvent) => {
    if (notePointer.current === e.pointerId) {
      notePointer.current = undefined;
      notesInput.up();
      setGesture(false);
      return;
    }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) setGesture(false);
  };

  const canInteract = !gesture && !flying && !placing;
  const ordered = tabs.filter((id) => windows[id]);

  return (
    <div
      ref={viewport}
      className={`canvas tool-${tool} bg-${background}${hidden ? " hidden" : ""}${gesture ? " gesturing" : ""}`}
      data-testid="canvas"
      tabIndex={-1}
      aria-hidden={hidden || undefined}
      inert={hidden}
      onPointerDown={onBgPointerDown}
      onPointerMove={onBgPointerMove}
      onPointerUp={onBgPointerUp}
      onPointerCancel={onBgPointerUp}
      onContextMenu={(e) => {
        // On a frame (a rectangle), anywhere inside it but its windows: Share.
        const t = e.target as Element;
        if (t.closest(".canvas-window, .canvas-toolbar, .canvas-tools, .canvas-minimap, .canvas-home, .share-badge")) return;
        const box = viewport.current!.getBoundingClientRect();
        const cam = getCanvas().camera;
        const frame = frameAt({ x: (e.clientX - box.left - cam.x) / cam.z, y: (e.clientY - box.top - cam.y) / cam.z });
        if (!frame) return;
        e.preventDefault();
        setFrameMenu({ x: e.clientX, y: e.clientY, frame });
      }}
      onDoubleClick={(e) => {
        // What is under the pointer: with the press's pointer capture, the
        // event's own target is the canvas.
        const t = document.elementFromPoint(e.clientX, e.clientY);
        // On a text note: edit it. On empty canvas: a new text note there.
        if (!t || notesInput.dblclick(t)) return;
        if (t !== viewport.current && !t.classList.contains("canvas-world")) return;
        const box = viewport.current!.getBoundingClientRect();
        const cam = getCanvas().camera;
        startText({ x: (e.clientX - box.left - cam.x) / cam.z, y: (e.clientY - box.top - cam.y) / cam.z }, cam.z);
      }}
      style={{ "--grid": `${24 * camera.z}px`, "--gx": `${camera.x}px`, "--gy": `${camera.y}px` } as React.CSSProperties}
    >
      <div
        className={`canvas-world${flying ? " flying" : ""}`}
        data-testid="canvas-world"
        style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})` }}
      >
        <NotesLayer zoom={camera.z} draft={draft} />
        <DesktopIcons zoom={camera.z} />
        {ordered.map((id) => (
          <CanvasWindow
            key={id}
            id={id}
            rect={windows[id]}
            zoom={camera.z}
            focused={focused === id}
            interactive={focused === id && canInteract}
            onFocus={focusWindow}
            onFit={fitWindow}
            onGesture={setGesture}
            onClose={(wid) => {
              closeTab(wid);
              if (wid === focused) {
                selfNav.current = true;
                flownTo.current = undefined;
                navigate("/");
              }
            }}
          >
            <TabPane id={id} active={focused === id} windowed inView={!hidden} />
          </CanvasWindow>
        ))}
      </div>
      <button
        className="canvas-home"
        aria-label={`${PRODUCT_NAME}: apps and files`}
        title="Apps and files (⌘K)"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => launch()}
      >
        <AppIcon name={PRODUCT_NAME} icon="/icons/icon.svg" appKey="appos" />
        <span className="canvas-home-hint">Search</span>
        <kbd>⌘K</kbd>
      </button>
      <Toolbar zoom={camera.z} onZoom={zoomBy} onFitAll={fitAll} />
      <NoteTools bgOpen={bgOpen} onBgOpen={setBgOpen} />
      {size.w > 0 && <Minimap size={size} onJump={(cam) => setCamera(cam)} />}
      {!hidden && placing && (
        <PlaceTool
          key={placing}
          id={placing}
          camera={camera}
          size={{ w: NEW_WINDOW.w, h: NEW_WINDOW.h + TITLE_H }}
          onPlace={placeAt}
          onCancel={cancelPlace}
        />
      )}
      {!hidden && <Launcher />}
      {!hidden && <ShareLayer camera={camera} viewport={() => viewport.current} focused={focused} />}
      {frameMenu && (
        <Menu
          label="Frame"
          x={frameMenu.x}
          y={frameMenu.y}
          onClose={() => setFrameMenu(undefined)}
          items={[{ label: shares[frameMenu.frame]?.id ? "Sharing…" : "Share…", run: () => openShareSheet(frameMenu.frame) }]}
        />
      )}
    </div>
  );
}

function CanvasWindow({
  id,
  rect,
  zoom,
  focused,
  interactive,
  onFocus,
  onFit,
  onGesture,
  onClose,
  children,
}: {
  id: string;
  rect: Rect & { order: number };
  zoom: number;
  focused: boolean;
  interactive: boolean;
  onFocus: (id: string) => void;
  onFit: (id: string) => void;
  onGesture: (on: boolean) => void;
  onClose: (id: string) => void;
  children: ReactNode;
}) {
  const info = useTabInfo(id);
  const home = id === HOME_ID;
  const name = home ? PRODUCT_NAME : (info?.name ?? "…");
  const drag = useRef<{ x: number; y: number; rect: Rect; corner?: Corner } | null>(null);

  const start = (e: ReactPointerEvent, corner?: Corner) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, corner };
    onGesture(true);
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / zoom;
    const dy = (e.clientY - d.y) / zoom;
    const r = { ...d.rect };
    if (!d.corner) {
      r.x += dx;
      r.y += dy;
    } else {
      if (d.corner.includes("e")) r.w = Math.max(MIN_W, d.rect.w + dx);
      if (d.corner.includes("s")) r.h = Math.max(MIN_H, d.rect.h + dy);
      if (d.corner.includes("w")) {
        r.w = Math.max(MIN_W, d.rect.w - dx);
        r.x = d.rect.x + d.rect.w - r.w;
      }
      if (d.corner.includes("n")) {
        r.h = Math.max(MIN_H, d.rect.h - dy);
        r.y = d.rect.y + d.rect.h - r.h;
      }
    }
    setWindowRect(id, r);
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    onGesture(false);
  };

  // A window that becomes focused takes the keyboard: focus its app frame,
  // unless the keyboard is already inside it. Only on focus, not after each
  // pan or zoom. (Terminals focus themselves.)
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = section.current;
    if (!focused || home || !el || el.contains(document.activeElement)) return;
    el.querySelector<HTMLIFrameElement>("iframe.app-frame")?.focus({ preventScroll: true });
  }, [focused, home]);

  // Keep the title bar readable when zoomed out: it scales up as the zoom drops.
  const chrome = Math.min(3, Math.max(1, 0.6 / zoom));

  return (
    <section
      ref={section}
      className={`canvas-window${focused ? " focused" : ""}${interactive ? " interactive" : ""}${home ? " home-window" : ""}`}
      data-window-id={id}
      aria-label={name}
      style={
        {
          transform: `translate(${rect.x}px, ${rect.y}px)`,
          width: rect.w,
          height: rect.h,
          zIndex: rect.order,
          "--chrome": chrome,
        } as React.CSSProperties
      }
      onPointerDownCapture={() => onFocus(id)}
    >
      <header
        className="canvas-window-title"
        onPointerDown={(e) => start(e)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => onFit(id)}
      >
        {!home && (
          <button
            className="canvas-window-close"
            aria-label={`Close ${name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => onClose(id)}
          >
            <span className="canvas-window-dot" aria-hidden>
              <svg viewBox="0 0 12 12" width="12" height="12">
                <path d="M4 4l4 4M8 4l-4 4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </span>
          </button>
        )}
        <AppIcon name={name} icon={home ? "/icons/icon.svg" : info?.icon} appKey={home ? "appos" : (info?.appKey ?? id)} />
        <span className="canvas-window-name">{home ? "Home" : name}</span>
      </header>
      <div className="canvas-window-body">
        {children}
        {!interactive && <div className="canvas-window-shield" data-testid="window-shield" />}
      </div>
      {(["nw", "ne", "sw", "se"] as Corner[]).map((c) => (
        <div
          key={c}
          className={`canvas-resize ${c}`}
          aria-hidden
          onPointerDown={(e) => start(e, c)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        />
      ))}
    </section>
  );
}

function Toolbar({
  zoom,
  onZoom,
  onFitAll,
}: {
  zoom: number;
  onZoom: (f: number) => void;
  onFitAll: () => void;
}) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Canvas" onPointerDown={(e) => e.stopPropagation()}>
      <button aria-label="Zoom out" onClick={() => onZoom(0.8)}>
        −
      </button>
      <span className="canvas-zoom" data-testid="canvas-zoom">
        {Math.round(clampZoom(zoom) * 100)}%
      </span>
      <button aria-label="Zoom in" onClick={() => onZoom(1.25)}>
        +
      </button>
      <span className="canvas-toolbar-sep" />
      <button onClick={onFitAll}>Fit all</button>
    </div>
  );
}

const MINI_W = 168;
const MINI_H = 112;

/** Every window as a block, the view as an outline; click or drag to move there. */
function Minimap({ size, onJump }: { size: { w: number; h: number }; onJump: (cam: Camera) => void }) {
  const { camera, windows } = useCanvas();
  const notes = notesBounds(useNotes().notes);
  const view: Rect = { x: -camera.x / camera.z, y: -camera.y / camera.z, w: size.w / camera.z, h: size.h / camera.z };
  const all = bounds([...shownWindows(windows), view, ...(notes ? [notes] : [])])!;
  const pad = Math.max(all.w, all.h) * 0.04;
  const world = { x: all.x - pad, y: all.y - pad, w: all.w + pad * 2, h: all.h + pad * 2 };
  const s = Math.min(MINI_W / world.w, MINI_H / world.h);
  const ox = (MINI_W - world.w * s) / 2;
  const oy = (MINI_H - world.h * s) / 2;
  const toMini = (r: Rect) => ({ x: ox + (r.x - world.x) * s, y: oy + (r.y - world.y) * s, w: r.w * s, h: r.h * s });
  const jump = (e: ReactPointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const wx = world.x + (e.clientX - box.left - ox) / s;
    const wy = world.y + (e.clientY - box.top - oy) / s;
    onJump({ ...camera, x: size.w / 2 - wx * camera.z, y: size.h / 2 - wy * camera.z });
  };
  const v = toMini(view);
  return (
    <svg
      className="canvas-minimap"
      width={MINI_W}
      height={MINI_H}
      aria-hidden
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        jump(e);
      }}
      onPointerMove={(e) => e.buttons && jump(e)}
    >
      {Object.entries(windows).map(([id, r]) => {
        if (id === HOME_ID) return null;
        const m = toMini(r);
        return <rect key={id} className="mini-window" x={m.x} y={m.y} width={m.w} height={m.h} rx={2} />;
      })}
      <MiniNotes toMini={toMini} />
      <rect className="mini-view" x={v.x} y={v.y} width={v.w} height={v.h} rx={2} />
    </svg>
  );
}
