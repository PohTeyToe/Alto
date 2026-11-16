import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStatewire } from "statewire";
import { appos, CloudError, type Cloud, type Room } from "appos-cloud";
import { cloudTransport } from "appos-statewire/client";
import { COLORS, SIZES, type BoardCommands, type BoardState, type Stroke } from "./board";

appos.setName("Draw");

const ROOM_KEY = "draw:room";
/** The board a share link opened Draw with, read once. */
const LINK = appos.launchRoom();
const newRoomName = () => `b-${crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), "")}`;

type Phase =
  | { kind: "connecting" }
  | { kind: "signed-out" }
  | { kind: "error"; message: string }
  | { kind: "ready"; cloud: Cloud; room: Room };

/** Signs in, picks the board (a share link's, the last one, or a new one) and joins it. */
function useBoardRoom(nonce: number): Phase {
  const [phase, setPhase] = useState<Phase>({ kind: "connecting" });
  useEffect(() => {
    let dead = false;
    (async () => {
      const cloud = await appos.cloud();
      const link = nonce === 0 ? LINK : undefined;
      // A cloud file is one board (its room). A local file remembers the
      // board it last showed, under its own id (the primary one keeps the
      // key from before files existed).
      const grain = await appos.grain().catch(() => undefined);
      const key = grain && !grain.primary ? `${ROOM_KEY}:${grain.id}` : ROOM_KEY;
      let name = link?.room ?? grain?.room ?? localStorage.getItem(key) ?? newRoomName();
      if (nonce > 0 && !link) name = newRoomName();
      const room = cloud.room("Board", name);
      if (link) await room.join(link.key);
      await room.open();
      if (!grain?.room) localStorage.setItem(key, name);
      if (!dead) setPhase({ kind: "ready", cloud, room });
    })().catch((e: unknown) => {
      if (dead) return;
      if (e instanceof CloudError && e.code === "signed-out") setPhase({ kind: "signed-out" });
      else if (e instanceof CloudError && e.code === "bad-key") {
        setPhase({ kind: "error", message: "This share link no longer works. Ask for a new one." });
      } else setPhase({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      dead = true;
    };
  }, [nonce]);
  return phase;
}

export function App() {
  const [nonce, setNonce] = useState(0);
  const phase = useBoardRoom(nonce);
  if (phase.kind === "ready") {
    return (
      <Board
        key={phase.room.name}
        cloud={phase.cloud}
        room={phase.room}
        // A new board is a new file in appOS (its own tab); older appOS
        // without files switches this one.
        onNew={() => void appos.newGrain().catch(() => setNonce((n) => n + 1))}
      />
    );
  }
  return (
    <main className="center">
      {phase.kind === "connecting" && <p className="muted">Connecting…</p>}
      {phase.kind === "signed-out" && (
        <>
          <h1>Draw together</h1>
          <p className="muted">Sign in with assistant-ui to draw on shared boards.</p>
        </>
      )}
      {phase.kind === "error" && (
        <p role="alert" className="error">
          {phase.message}
        </p>
      )}
    </main>
  );
}

function Board({ cloud, room, onNew }: { cloud: Cloud; room: Room; onNew: () => void }) {
  const { state, commands, connection } = useStatewire<BoardState | undefined, BoardCommands>({
    transport: cloudTransport<BoardState, BoardCommands>(room),
  });
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [toast, setToast] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Stroke | null>(null);
  const lastSent = useRef(0);

  const paint = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const strokes = [
      ...(state?.strokes ?? []),
      ...Object.values(state?.live ?? {}).filter((s) => s.id !== drawing.current?.id),
      ...(drawing.current ? [drawing.current] : []),
    ];
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const s of strokes) {
      g.strokeStyle = s.color;
      g.lineWidth = s.size * w;
      g.beginPath();
      g.moveTo(s.points[0] * w, s.points[1] * w);
      if (s.points.length === 2) g.lineTo(s.points[0] * w + 0.01, s.points[1] * w);
      for (let i = 2; i < s.points.length; i += 2) g.lineTo(s.points[i] * w, s.points[i + 1] * w);
      g.stroke();
    }
  }, [state]);

  useLayoutEffect(paint, [paint]);
  useEffect(() => {
    const ro = new ResizeObserver(paint);
    if (canvas.current) ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [paint]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const round = (n: number) => Math.round(n * 10000) / 10000;
    return [round((e.clientX - r.left) / r.width), round((e.clientY - r.top) / r.width)];
  };
  const onDown = (e: React.PointerEvent) => {
    if (!state) return;
    canvas.current!.setPointerCapture(e.pointerId);
    drawing.current = { id: crypto.randomUUID().slice(0, 18), color, size, points: point(e) };
    paint();
  };
  const onMove = (e: React.PointerEvent) => {
    const s = drawing.current;
    if (!s) return;
    if (s.points.length < 3998) s.points.push(...point(e));
    paint();
    if (Date.now() - lastSent.current > 60) {
      lastSent.current = Date.now();
      void commands.draw({ ...s, points: [...s.points] }).catch(() => {});
    }
  };
  const onUp = () => {
    const s = drawing.current;
    if (!s) return;
    drawing.current = null;
    void commands.commit(s).catch((e: Error) => flash(e.message));
    paint();
  };

  const flash = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(null), 2500);
  };
  const share = async () => {
    try {
      const url = await cloud.shareLink(room);
      await navigator.clipboard.writeText(url).then(
        () => flash("Share link copied"),
        () => window.prompt("Copy this link", url),
      );
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    }
  };
  const rotate = async () => {
    try {
      await room.rotateInvite();
      flash("Old share links no longer work");
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="board">
      <header className="bar">
        <div className="swatches" role="radiogroup" aria-label="Colour">
          {COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={c === color}
              aria-label={c}
              className="swatch"
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <div className="sizes" role="radiogroup" aria-label="Size">
          {SIZES.map((s) => (
            <button key={s} role="radio" aria-checked={s === size} aria-label={`Size ${s}`} className="size" onClick={() => setSize(s)}>
              <span style={{ width: 4 + s * 400, height: 4 + s * 400 }} />
            </button>
          ))}
        </div>
        <span className="spacer" />
        <span className={`status ${connection.status}`} data-testid="status">
          {state ? connection.status : "connecting"}
        </span>
        <button onClick={() => void commands.undo()}>Undo</button>
        <button onClick={() => void commands.clear()}>Clear</button>
        <button className="primary" onClick={() => void share()}>
          Share
        </button>
        <details className="more">
          <summary aria-label="More">⋯</summary>
          <div className="menu">
            <button onClick={onNew}>New board</button>
            <button onClick={() => void rotate()}>Reset share link</button>
            <p className="muted small" data-testid="room">
              Board {room.name}
              <br />
              You: <span data-testid="me">{cloud.user}</span>
            </p>
          </div>
        </details>
      </header>
      <canvas
        ref={canvas}
        className="canvas"
        data-testid="canvas"
        data-strokes={state?.strokes.length ?? -1}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}
