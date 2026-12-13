import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useParams } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { NotesLayer } from "../canvas/Annotations";
import { TITLE_H, fitRect, type Camera } from "../canvas/geometry";
import { moveNote, textNoteAt, type Note } from "../canvas/notes";
import { imagesFromOwnerOnly, provideImageUrl } from "../canvas/images";
import { PRODUCT_NAME } from "../name";
import { CursorMark } from "./OwnerUI";
import {
  KEY_PROTOCOL,
  SHARE_ID_RE,
  SHARE_KEY_RE,
  SHARE_PROTOCOL,
  type Access,
  type GuestMessage,
  type GuestOp,
  type Peer,
  type RoomMessage,
  type Scene,
  type SceneWindow,
  type Shot,
} from "./protocol";
import "../canvas/canvas.css";
import "../canvas/annotate.css";
import "./share.css";

// A shared frame in any browser: /share/<id>#k=<key>. Shows the owner's
// frame live (notes, windows and everyone's cursors) with window previews;
// with edit access, guests move notes and windows, focus windows and add
// text notes, which the owner's canvas applies.

const NAME_KEY = "appos:share-name";
const BAR_H = 58;

type Status = "connecting" | "waiting" | "live" | "reconnecting" | "ended" | "bad";
interface RemoteCursor {
  x: number;
  y: number;
  name: string;
  color: string;
  clickAt?: number;
}

/**
 * Pictures the owner names load only from the message itself (a data: image) or from this site: a picture at any other
 * address would tell whoever serves it that this visitor is looking, and from where.
 */
const OWN_PICTURE = /^(data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]|\/(?!\/))/i;
const ownPicture = (src: unknown): src is string => typeof src === "string" && OWN_PICTURE.test(src);
const ownShot = (shot: Shot | null): Shot | null => (shot?.kind === "image" && !ownPicture(shot.src) ? null : shot);
const ownIcons = (scene: Scene): Scene => ({
  ...scene,
  windows: (Array.isArray(scene.windows) ? scene.windows : []).map((w) => (w.icon === undefined || ownPicture(w.icon) ? w : { ...w, icon: undefined })),
});

function savedName(): string | undefined {
  try {
    return localStorage.getItem(NAME_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

type Drag =
  | { kind: "note"; id: string; start: { x: number; y: number }; sent: { x: number; y: number }; moved: boolean; note: Note }
  | { kind: "window"; id: string; start: { x: number; y: number }; sent: { x: number; y: number }; moved: boolean; win: SceneWindow };

// This page is lazy: loaded only for /share/<id>, where pictures come from the owner.
imagesFromOwnerOnly();

export function ShareViewer() {
  const { id = "" } = useParams();
  const key = useMemo(() => new URLSearchParams(location.hash.slice(1)).get("k") ?? "", []);
  const valid = SHARE_ID_RE.test(id) && SHARE_KEY_RE.test(key);

  const [status, setStatus] = useState<Status>(valid ? "connecting" : "bad");
  const [scene, setScene] = useState<Scene>();
  const [shots, setShots] = useState<Record<string, Shot | null>>({});
  const [peers, setPeers] = useState<Peer[]>([]);
  const [me, setMe] = useState<Peer>();
  const [access, setAccess] = useState<Access>("read");
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});
  const [toast, setToast] = useState<string>();
  const [name, setName] = useState(savedName() ?? "");
  const ws = useRef<WebSocket>(undefined);

  const send = useCallback((m: GuestMessage) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
  }, []);

  // The connection.
  useEffect(() => {
    if (!valid) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    let tries = 0;
    const open = () => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const sock = new WebSocket(`${proto}//${location.host}/api/cloud/share/${id}/connect?role=guest`, [SHARE_PROTOCOL, KEY_PROTOCOL + key]);
      ws.current = sock;
      let opened = false;
      sock.onopen = () => {
        opened = true;
        tries = 0;
        const n = nameRef.current;
        if (n) sock.send(JSON.stringify({ t: "name", name: n } satisfies GuestMessage));
      };
      sock.onmessage = (e) => {
        let m: RoomMessage;
        try {
          m = JSON.parse(String(e.data));
        } catch {
          return;
        }
        switch (m.t) {
          case "welcome":
            setMe(m.you);
            setAccess(m.access);
            setPeers(m.peers);
            setStatus((s) => (s === "live" ? s : "waiting"));
            return;
          case "peers": {
            setPeers(m.peers);
            // The room says goodbye only for guests: drop everyone else's
            // cursor that left too (the owner's, and its simulated guests'
            // when the owner is gone).
            const here = new Set(m.peers.map((p) => p.id));
            const ownerHere = m.peers.some((p) => p.role === "owner");
            if (!ownerHere) setStatus("waiting");
            setCursors((c) => {
              const gone = Object.keys(c).filter((k) => !here.has(k) && !(ownerHere && k.startsWith("ghost-")));
              if (!gone.length) return c;
              const next = { ...c };
              for (const k of gone) delete next[k];
              return next;
            });
            return;
          }
          case "scene":
            setScene(ownIcons(m.scene));
            setStatus("live");
            return;
          case "shot":
            setShots((s) => ({ ...s, [m.id]: ownShot(m.shot) }));
            return;
          case "image":
            provideImageUrl(m.blob, m.src);
            return;
          case "cursor":
            setCursors((c) => {
              const next = { ...c };
              if (m.x === null || m.y === null) delete next[m.from];
              else next[m.from] = { x: m.x, y: m.y, name: m.name, color: m.color, clickAt: m.click ? Date.now() : c[m.from]?.clickAt };
              return next;
            });
            return;
          case "access":
            setAccess(m.access);
            setToast(m.access === "write" ? "You can edit now" : "View only now");
            return;
          case "error":
            if (m.code === "read-only") setToast("This share is view only");
            return;
          case "ended":
            stopped = true;
            setStatus("ended");
            return;
        }
      };
      sock.onclose = (e) => {
        if (ws.current !== sock) return;
        ws.current = undefined;
        if (stopped || e.code === 4000) {
          setStatus("ended");
          return;
        }
        if (!opened && tries === 0 && navigator.onLine) {
          // Refused before opening: unknown share, wrong key, or stopped.
          setStatus("bad");
          return;
        }
        tries++;
        setStatus("reconnecting");
        retry = setTimeout(open, Math.min(15_000, 800 * 2 ** Math.min(tries, 4)));
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(retry);
      ws.current?.close();
    };
  }, [id, key, valid]);

  // Your name: only what you type here (remembered for the next share). Your account's name isn't sent on its own: the
  // owner of the link learns it only if you give it.
  const shownName = name;
  const nameRef = useRef(shownName);
  nameRef.current = shownName;
  useEffect(() => {
    if (!shownName) return;
    const t = setTimeout(() => send({ t: "name", name: shownName }), 300);
    return () => clearTimeout(t);
  }, [shownName, send, me?.id]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  // The camera fits the frame below the bar.
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const camera: Camera = useMemo(() => {
    if (!scene || !size.w) return { x: 0, y: 0, z: 1 };
    const pad = size.w < 600 ? 12 : 40;
    const c = fitRect(scene.frame, size.w, Math.max(100, size.h - BAR_H), pad, 2);
    return { ...c, y: c.y + BAR_H };
  }, [scene?.frame.x, scene?.frame.y, scene?.frame.w, scene?.frame.h, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const camRef = useRef(camera);
  camRef.current = camera;

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const box = stage.current!.getBoundingClientRect();
    const c = camRef.current;
    return { x: (e.clientX - box.left - c.x) / c.z, y: (e.clientY - box.top - c.y) / c.z };
  };

  // Your pointer, for everyone.
  const lastSent = useRef(0);
  const pointerMove = (e: ReactPointerEvent) => {
    if (!scene) return;
    onDragMove(e);
    const now = Date.now();
    if (now - lastSent.current < 40) return;
    lastSent.current = now;
    const p = toWorld(e);
    send({ t: "cursor", x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  };

  // Editing (write access): dragging notes and windows, clicks, new text.
  const canEdit = access === "write";
  const drag = useRef<Drag>(undefined);
  const [override, setOverride] = useState<{ id: string; note?: Note; win?: SceneWindow }>();
  const [typing, setTyping] = useState<{ x: number; y: number }>();

  const op = (o: GuestOp) => send({ t: "op", op: o });

  const pointerDown = (e: ReactPointerEvent) => {
    if (!scene) return;
    const p = toWorld(e);
    send({ t: "cursor", x: p.x, y: p.y, click: true });
    if (!canEdit || (e.button !== 0 && e.pointerType === "mouse")) return;
    const t = e.target as Element;
    if (t.closest(".share-text-input")) return;
    const winEl = t.closest<HTMLElement>("[data-window-id]");
    if (winEl) {
      const win = scene.windows.find((w) => w.id === winEl.dataset.windowId);
      if (!win) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { kind: "window", id: win.id, start: p, sent: { x: 0, y: 0 }, moved: false, win };
      return;
    }
    const noteId = t.closest("[data-note-id]")?.getAttribute("data-note-id");
    const note = scene.notes.find((n) => n.id === noteId);
    if (note && note.id !== scene.frame.id) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { kind: "note", id: note.id, start: p, sent: { x: 0, y: 0 }, moved: false, note };
    }
  };

  const flushDrag = (d: Drag, total: { x: number; y: number }) => {
    const dx = total.x - d.sent.x;
    const dy = total.y - d.sent.y;
    if (!dx && !dy) return;
    d.sent = total;
    op({ k: d.kind === "note" ? "note.move" : "window.move", id: d.id, dx, dy });
  };

  const lastFlush = useRef(0);
  const onDragMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toWorld(e);
    const total = { x: p.x - d.start.x, y: p.y - d.start.y };
    if (!d.moved && Math.hypot(total.x, total.y) * camRef.current.z < 3) return;
    d.moved = true;
    if (d.kind === "note") setOverride({ id: d.id, note: moveNote(d.note, total.x, total.y) });
    else setOverride({ id: d.id, win: { ...d.win, x: d.win.x + total.x, y: d.win.y + total.y } });
    if (Date.now() - lastFlush.current > 50) {
      lastFlush.current = Date.now();
      flushDrag(d, total);
    }
  };

  const pointerUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = undefined;
    if (!d) return;
    const p = toWorld(e);
    if (d.moved) {
      flushDrag(d, { x: p.x - d.start.x, y: p.y - d.start.y });
      // Keep showing where it was dropped until the owner's scene catches up.
      setTimeout(() => setOverride((o) => (o?.id === d.id ? undefined : o)), 600);
    } else if (d.kind === "window") {
      op({ k: "window.focus", id: d.id });
    }
  };

  const doubleClick = (e: React.MouseEvent) => {
    if (!canEdit || !scene) return;
    const t = e.target as Element;
    if (t.closest("[data-window-id], [data-note-id]:not([data-note-id='" + scene.frame.id + "']), .share-bar")) return;
    const p = toWorld(e);
    const f = scene.frame;
    if (p.x < f.x || p.x > f.x + f.w || p.y < f.y || p.y > f.y + f.h) return;
    setTyping(p);
  };

  const addText = (text: string) => {
    const p = typing;
    setTyping(undefined);
    if (!p || !text.trim()) return;
    op({ k: "note.add", note: textNoteAt(p, camRef.current.z, text.slice(0, 2000)) });
  };

  // What's drawn: the owner's scene, with your drag in progress on top.
  const shown = useMemo(() => {
    if (!scene) return undefined;
    if (!override) return scene;
    return {
      ...scene,
      notes: override.note ? scene.notes.map((n) => (n.id === override.id ? override.note! : n)) : scene.notes,
      windows: override.win ? scene.windows.map((w) => (w.id === override.id ? override.win! : w)) : scene.windows,
    };
  }, [scene, override]);

  const owner = peers.find((p) => p.role === "owner");
  /** The owner's name, once their page sent one (the room calls them "Owner" until then). */
  const ownerName = owner && owner.name !== "Owner" ? owner.name : undefined;
  const others = peers.filter((p) => p.id !== me?.id && p.role === "guest");

  const message =
    status === "bad"
      ? { title: "This link doesn't work", text: "It may have been stopped, or it's incomplete. Ask for a new one." }
      : status === "ended"
        ? { title: "Sharing ended", text: `${ownerName ?? "The owner"} stopped sharing this frame.` }
        : status === "connecting"
          ? { title: "Connecting…", text: "" }
          : status === "waiting" || !shown
            ? { title: `Waiting for ${ownerName ?? "the owner"}`, text: "Their screen shows up here as soon as their appOS is online." }
            : undefined;

  return (
    <div className={`share-viewer${canEdit ? " can-edit" : ""}`}>
      <div
        ref={stage}
        className={`canvas tool-select bg-${shown?.background ?? "plain"}`}
        style={{ "--grid": `${24 * camera.z}px`, "--gx": `${camera.x}px`, "--gy": `${camera.y}px`, "--title-base": `${TITLE_H}px` } as React.CSSProperties}
        onPointerMove={pointerMove}
        onPointerDown={pointerDown}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        onPointerLeave={() => send({ t: "cursor", x: null, y: null })}
        onDoubleClick={doubleClick}
      >
        {shown && !message && (
          <div className="canvas-world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})` }}>
            <NotesLayer zoom={camera.z} notes={shown.notes} />
            {shown.windows.map((w) => (
              <ViewerWindow key={w.id} w={w} shot={shots[w.id]} zoom={camera.z} ownerName={ownerName} />
            ))}
          </div>
        )}
        {!message && (
          <div className="share-layer" aria-hidden>
            {Object.entries(cursors).map(([k, c]) => (
              <CursorMark key={k} c={c} sx={c.x * camera.z + camera.x} sy={c.y * camera.z + camera.y} />
            ))}
          </div>
        )}
        {typing && (
          <input
            className="share-text-input"
            autoFocus
            placeholder="Type, then Enter"
            style={{ left: typing.x * camera.z + camera.x, top: typing.y * camera.z + camera.y - 16 }}
            onKeyDown={(e) => {
              if (e.key === "Enter") addText(e.currentTarget.value);
              if (e.key === "Escape") setTyping(undefined);
            }}
            onBlur={(e) => addText(e.currentTarget.value)}
            onPointerDown={(e) => e.stopPropagation()}
          />
        )}
      </div>

      <div className="share-bar">
        <div className="share-pill">
          <AppIcon name={PRODUCT_NAME} icon="/icons/icon.svg" appKey="appos" />
          <span>
            <strong>{ownerName ? `${ownerName}'s frame` : "Shared frame"}</strong>
          </span>
          {status === "live" && (
            <span className="share-hide-narrow muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="share-dot status-live" aria-hidden /> Live
            </span>
          )}
          {status === "reconnecting" && <span className="muted">Reconnecting…</span>}
        </div>
        <span className="share-bar-spacer" />
        {others.length > 0 && (
          <div className="share-pill share-hide-narrow">
            <span className="share-faces">
              {others.slice(0, 5).map((p) => (
                <span key={p.id} className="share-face" style={{ background: p.color }} title={p.name}>
                  {p.name.slice(0, 1).toUpperCase()}
                </span>
              ))}
            </span>
          </div>
        )}
        {status !== "bad" && status !== "ended" && (
          <div className="share-pill">
            <span className="muted">
              {canEdit ? "Can edit" : "View only"}
            </span>
            {me && <span className="share-face" style={{ background: me.color }} aria-hidden />}
            <input
              className="share-name-input"
              aria-label="Your name"
              placeholder="Your name"
              value={shownName}
              maxLength={40}
              onChange={(e) => {
                setName(e.target.value);
                try {
                  localStorage.setItem(NAME_KEY, e.target.value);
                } catch {
                  // Not remembered.
                }
              }}
            />
          </div>
        )}
      </div>

      {message && (
        <div className="share-message">
          <div className="share-message-card">
            <h1>{message.title}</h1>
            {message.text && <p>{message.text}</p>}
          </div>
        </div>
      )}
      {toast && <div className="share-toast">{toast}</div>}
    </div>
  );
}

function ViewerWindow({ w, shot, zoom, ownerName }: { w: SceneWindow; shot: Shot | null | undefined; zoom: number; ownerName?: string }) {
  const chrome = Math.min(3, Math.max(1, 0.6 / zoom));
  return (
    <section
      className={`canvas-window${w.focused ? " focused" : ""}`}
      data-window-id={w.id}
      aria-label={w.name}
      style={{ transform: `translate(${w.x}px, ${w.y}px)`, width: w.w, height: w.h, zIndex: w.order, "--chrome": chrome } as React.CSSProperties}
    >
      <header className="canvas-window-title">
        <AppIcon name={w.name} icon={w.icon} appKey={w.appKey} />
        <span className="canvas-window-name">{w.name}</span>
        {shot && <span className="share-preview-tag" title="A picture of the window, refreshed every few seconds">Preview</span>}
      </header>
      <div className="canvas-window-body">
        {shot?.kind === "image" ? (
          <img className="share-shot" src={shot.src} alt="" draggable={false} />
        ) : shot?.kind === "text" ? (
          <pre className={`share-term${shot.dark ? " dark" : ""}`}>{shot.text}</pre>
        ) : (
          <div className="share-placeholder">
            <AppIcon name={w.name} icon={w.icon} appKey={w.appKey} />
            <span>
              {w.name} is open on {ownerName ? `${ownerName}'s` : "their"} screen
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
