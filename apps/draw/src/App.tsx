import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStatewire } from "statewire";
import { appos, CloudError, type AppFile, type LiveWorker } from "@assistant-ui/appos";
import { cloudTransport } from "appos-statewire/client";
import { COLORS, MAX_POINTS, SIZES, type BoardCommands, type BoardState, type Stroke } from "./board";

appos.setName("Draw");

const BOARD_KEY = "draw:board";

type Phase =
  | { kind: "connecting" }
  | { kind: "signed-out" }
  | { kind: "error"; message: string }
  | { kind: "ready"; board: LiveWorker };

/** The board to show: a share link's, this file's, the last one, or a new one. */
async function pickBoard(): Promise<LiveWorker> {
  const linked = await appos.liveWorkers.launched();
  if (linked) return linked;
  // A shared file is one board. A local file remembers the board it last
  // showed, under its own id.
  const liveFile = await appos.liveFile().catch(() => undefined);
  if (liveFile?.actor) return appos.liveWorkers.open(liveFile.actor);
  const key = liveFile && !liveFile.primary ? `${BOARD_KEY}:${liveFile.id}` : BOARD_KEY;
  const last = localStorage.getItem(key);
  if (last) {
    try {
      return await appos.liveWorkers.open(last);
    } catch (e) {
      // Gone, or no longer ours: start a new one.
      if (!(e instanceof CloudError) || !["no-actor", "not-member"].includes(e.code)) throw e;
    }
  }
  const { id } = await appos.liveWorkers.create("Board");
  localStorage.setItem(key, id);
  return appos.liveWorkers.open(id);
}

function useBoard(): Phase {
  const [phase, setPhase] = useState<Phase>({ kind: "connecting" });
  useEffect(() => {
    let dead = false;
    (async () => {
      const board = await pickBoard();
      if (!dead) setPhase({ kind: "ready", board });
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
  }, []);
  return phase;
}

export function App() {
  const phase = useBoard();
  if (phase.kind === "ready") return <Board key={phase.board.id} board={phase.board} />;
  return (
    <main className="center">
      {phase.kind === "connecting" && <p className="muted">Connecting…</p>}
      {phase.kind === "signed-out" && (
        <>
          <h1>Draw together</h1>
          <p className="muted">Sign in to appOS Cloud to draw on shared boards.</p>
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

const canDraw = (roles: readonly string[]) => roles.includes("owner") || roles.includes("editor");

function Board({ board }: { board: LiveWorker }) {
  const { state, commands, connection } = useStatewire<BoardState | undefined, BoardCommands>({
    transport: cloudTransport<BoardState, BoardCommands>(board),
  });
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [toast, setToast] = useState<string | null>(null);
  /** The link Share made, shown to copy by hand when the clipboard refused it. */
  const [link, setLink] = useState<string | null>(null);
  // A viewer watches: only the owner and editors draw (the backend refuses the rest).
  const [writer, setWriter] = useState(() => canDraw(board.roles));
  useEffect(() => appos.onAccess(({ actor, role }) => actor === board.id && setWriter(role === "owner" || role === "editor")), [board.id]);
  const [boards, setBoards] = useState(false);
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
    if (!state || !writer) return;
    canvas.current!.setPointerCapture(e.pointerId);
    drawing.current = { id: crypto.randomUUID().slice(0, 18), color, size, points: point(e) };
    paint();
  };
  const onMove = (e: React.PointerEvent) => {
    const s = drawing.current;
    if (!s) return;
    if (s.points.length + 2 <= MAX_POINTS) s.points.push(...point(e));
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
      const url = await appos.share(board.id);
      // App frames can't show window.prompt, so a refused copy shows the link here instead.
      await navigator.clipboard.writeText(url).then(
        () => flash("Share link copied"),
        () => setLink(url),
      );
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="board">
      <header className="bar">
        <button aria-pressed={boards} onClick={() => setBoards((b) => !b)}>
          Boards
        </button>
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
        <span className={`status ${connection.status}`}>{state ? connection.status : "connecting"}</span>
        {writer ? (
          <>
            <button onClick={() => void commands.undo().catch((e: Error) => flash(e.message))}>Undo</button>
            <button onClick={() => void commands.clear().catch((e: Error) => flash(e.message))}>Clear</button>
          </>
        ) : (
          <span className="muted">View only</span>
        )}
        <button className="primary" onClick={() => void share()}>
          Share
        </button>
      </header>
      {link && (
        <div className="link" role="dialog" aria-label="Share link">
          <span>Copy this link:</span>
          <input readOnly value={link} autoFocus onFocus={(e) => e.currentTarget.select()} />
          <button onClick={() => setLink(null)}>Done</button>
        </div>
      )}
      {boards && <Boards onOpened={() => setBoards(false)} />}
      <canvas
        ref={canvas}
        className="canvas"
        hidden={boards}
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

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday". */
function ago(ms: number): string {
  const s = Math.round((ms - Date.now()) / 1000);
  const unit = UNITS.find(([, size]) => Math.abs(s) >= size);
  return unit ? RELATIVE.format(Math.round(s / unit[1]), unit[0]) : "just now";
}

/** Your boards (each one you own or someone shared with you) and the ones opened here lately. One opens in its own tab. */
function Boards({ onOpened }: { onOpened: () => void }) {
  const [lists, setLists] = useState<{ yours: AppFile[]; recent: AppFile[] } | { error: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    Promise.all([appos.files.list(), appos.files.recent({ limit: 5 })]).then(
      ([all, recent]) => !dead && setLists({ yours: [...all].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.name.localeCompare(b.name)), recent }),
      () => !dead && setLists({ error: "Open Draw from appOS to see your boards." }),
    );
    return () => {
      dead = true;
    };
  }, []);
  const open = (f: AppFile) =>
    appos.files.open(f.address).then(onOpened, () => setNote(`${f.name} isn't there any more, or isn't shared with you now.`));
  const row = (f: AppFile, kind: "changed" | "opened") => {
    const at = kind === "changed" ? f.updatedAt : f.openedAt;
    return (
      <li key={f.address}>
        <button className="board-row" onClick={() => void open(f)}>
          <span className="board-name">{f.name}</span>
          {f.shared && <span className="chip">Shared</span>}
          <span className="board-meta">
            {[f.host, f.folder, at !== undefined && `${kind === "changed" ? "Changed" : "Opened"} ${ago(at)}`].filter(Boolean).join(" · ")}
          </span>
        </button>
      </li>
    );
  };
  return (
    <section className="boards" aria-label="Boards">
      <div className="boards-head">
        <h2>Boards</h2>
        <span className="spacer" />
        <button className="primary" onClick={() => void appos.newLiveFile().catch((e: Error) => setNote(e.message))}>
          New board
        </button>
      </div>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
      {lists && "error" in lists && <p className="muted">{lists.error}</p>}
      {lists && "yours" in lists && (
        <>
          {lists.recent.length > 0 && (
            <>
              <h3>Recent</h3>
              <ul className="board-list" aria-label="Recent">
                {lists.recent.map((f) => row(f, "opened"))}
              </ul>
            </>
          )}
          <h3>Your boards</h3>
          {lists.yours.length ? (
            <ul className="board-list" aria-label="Your boards">
              {lists.yours.map((f) => row(f, "changed"))}
            </ul>
          ) : (
            <p className="muted">No boards yet.</p>
          )}
        </>
      )}
    </section>
  );
}
