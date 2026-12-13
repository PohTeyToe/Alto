import { useEffect, useRef, useState } from "react";
import type { Camera } from "../canvas/geometry";
import { useCanvas } from "../canvas/store";
import { getNotes, useNotes } from "../canvas/notes";
import { useTabInfoVersion } from "../lib/tabs";
import { signIn, useAccount } from "../lib/cloud";
import {
  canvasHooks,
  frameOf,
  linkFor,
  openShareSheet,
  ownerCursor,
  publishAll,
  restoreShares,
  setAccess,
  setOwnerName,
  simulateGuest,
  startShare,
  stopGhost,
  stopShare,
  takeShareBack,
  useCursors,
  useShares,
  type Cursor,
  type ShareSession,
} from "./owner";
import type { Access, Peer } from "./protocol";
import "./share.css";

// The owner's share UI on the canvas: cursors of guests (and simulated
// guests), a badge on each shared frame, and the Share sheet.

/** The smallest frame (rectangle note) around a world point. */
export function frameAt(p: { x: number; y: number }): string | undefined {
  let best: { id: string; area: number } | undefined;
  for (const n of getNotes().notes) {
    if (n.type !== "rect" || p.x < n.x || p.x > n.x + n.w || p.y < n.y || p.y > n.y + n.h) continue;
    const area = n.w * n.h;
    if (!best || area < best.area) best = { id: n.id, area };
  }
  return best?.id;
}

/** A remote pointer: an arrow in the person's colour with their name. */
export function CursorMark({ c, sx, sy }: { c: Pick<Cursor, "name" | "color" | "clickAt">; sx: number; sy: number }) {
  const clicked = c.clickAt && Date.now() - c.clickAt < 700;
  return (
    <div className="share-cursor" style={{ transform: `translate(${sx}px, ${sy}px)`, "--c": c.color } as React.CSSProperties}>
      {clicked && <span key={c.clickAt} className="share-ripple" aria-hidden />}
      <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden>
        <path d="M2 1.5l13.5 7.2-6.1 1.6-3 5.9z" fill="var(--c)" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span className="share-cursor-name">{c.name}</span>
    </div>
  );
}

/**
 * Over the canvas: cursors, frame badges and the sheet. Also keeps every
 * shared frame's scene published and sends the owner's pointer.
 */
export function ShareLayer({
  camera,
  viewport,
  focused,
}: {
  camera: Camera;
  viewport: () => HTMLElement | null;
  focused?: string;
}) {
  const { sessions, sheet } = useShares();
  const cursors = useCursors();
  const { windows } = useCanvas();
  const { notes } = useNotes();
  const infoVersion = useTabInfoVersion();
  const account = useAccount();
  canvasHooks.focused = focused;
  const name = ownerNameOf(account);
  useEffect(() => setOwnerName(name), [name]);

  useEffect(() => restoreShares(), []);
  // Any change to the canvas: the frames' scenes (sent only when they differ).
  useEffect(() => publishAll(), [windows, notes, infoVersion, focused, sessions]);

  // The owner's pointer, for guests.
  const anyGuests = Object.values(sessions).some((s) => s.peers.some((p) => p.role === "guest"));
  useEffect(() => {
    const el = viewport();
    if (!el || !anyGuests) return;
    const world = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const cam = camRef.current;
      return { x: (e.clientX - box.left - cam.x) / cam.z, y: (e.clientY - box.top - cam.y) / cam.z };
    };
    const move = (e: PointerEvent) => ownerCursor(world(e));
    const down = (e: PointerEvent) => ownerCursor(world(e), true);
    const leave = () => ownerCursor(null);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerleave", leave);
    };
  }, [viewport, anyGuests]);
  const camRef = useRef(camera);
  camRef.current = camera;

  const toScreen = (x: number, y: number) => ({ sx: x * camera.z + camera.x, sy: y * camera.z + camera.y });

  return (
    <>
      <div className="share-layer" aria-hidden>
        {[...cursors.entries()].map(([k, c]) => {
          const { sx, sy } = toScreen(c.x, c.y);
          return <CursorMark key={k} c={c} sx={sx} sy={sy} />;
        })}
      </div>
      {Object.values(sessions).map((s) => {
        const f = notes.find((n) => n.id === s.frameId);
        if (!f || f.type !== "rect") return null;
        const { sx, sy } = toScreen(f.x, f.y);
        return <FrameBadge key={s.frameId} s={s} sx={sx} sy={sy} />;
      })}
      {sheet && frameOf(sheet) && <ShareSheet frameId={sheet} session={sessions[sheet]} onClose={() => openShareSheet(undefined)} />}
    </>
  );
}

const ownerNameOf = (account: ReturnType<typeof useAccount>) =>
  account.status === "signed-in" ? (account.user.name ?? account.user.email ?? undefined) : undefined;

const guestsOf = (s: ShareSession): Peer[] => [...s.peers.filter((p) => p.role === "guest"), ...s.ghosts];

function FrameBadge({ s, sx, sy }: { s: ShareSession; sx: number; sy: number }) {
  const guests = guestsOf(s);
  const label =
    s.status === "local"
      ? "Demo"
      : s.status === "live"
        ? "Shared"
        : s.status === "connecting"
          ? "Sharing…"
          : s.status === "replaced"
            ? "Shared elsewhere"
            : "Offline";
  return (
    <button
      className={`share-badge status-${s.status}`}
      style={{ transform: `translate(${sx}px, ${sy}px)` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => openShareSheet(s.frameId)}
      aria-label={`${label}: sharing settings`}
    >
      <span className="share-dot" aria-hidden />
      {label}
      {guests.length > 0 && (
        <span className="share-faces" aria-label={guests.map((g) => g.name).join(", ")}>
          {guests.slice(0, 4).map((g) => (
            <span key={g.id} className="share-face" style={{ background: g.color }} title={g.name}>
              {g.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

function ShareSheet({ frameId, session, onClose }: { frameId: string; session?: ShareSession; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const account = useAccount();
  const ownerName = ownerNameOf(account);
  const shared = !!session?.id;
  const [access, setLocalAccess] = useState<Access>(session?.access ?? "read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => {
    if (session?.access) setLocalAccess(session.access);
  }, [session?.access]);

  const pickAccess = (a: Access) => {
    setLocalAccess(a);
    if (shared) setAccess(frameId, a);
  };
  const create = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await startShare(frameId, access);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(linkFor(session));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Couldn't copy. Select the link and copy it.");
    }
  };
  const simulate = () => {
    simulateGuest(frameId);
    ref.current?.close();
  };

  const people = session ? guestsOf(session) : [];
  const signedOut = account.status === "signed-out";
  const unavailable = account.status === "unavailable";

  return (
    <dialog
      ref={ref}
      className="app-info sheet share-sheet"
      aria-labelledby="share-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <h2 id="share-title">Share frame</h2>
      <p className="sheet-text">People with the link see this frame live in their browser: notes, windows and cursors.</p>

      <div className="share-access" role="radiogroup" aria-label="Access">
        {(
          [
            ["read", "Can view", "Sees and points"],
            ["write", "Can edit", "Also moves things and adds notes"],
          ] as const
        ).map(([a, label, hint]) => (
          <button key={a} role="radio" aria-checked={access === a} className={access === a ? "on" : undefined} onClick={() => pickAccess(a)}>
            <span className="share-access-label">{label}</span>
            <span className="share-access-hint">{hint}</span>
          </button>
        ))}
      </div>

      {shared && session ? (
        <>
          <div className="share-link">
            <input readOnly value={linkFor(session)} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
            <button onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
          <p className="share-status">
            <span className={`share-dot status-${session.status}`} aria-hidden />
            {session.status === "live"
              ? "Live"
              : session.status === "connecting"
                ? "Connecting…"
                : session.status === "replaced"
                  ? "Shared from another appOS page now. Guests see that page."
                  : "Reconnecting…"}
          </p>
          {session.status === "replaced" && (
            <button className="share-primary" onClick={() => takeShareBack(frameId)}>
              Share from this page
            </button>
          )}
        </>
      ) : signedOut ? (
        <button className="share-primary" onClick={() => signIn()}>
          Sign in to share
        </button>
      ) : unavailable ? (
        <p className="sheet-text">Sharing needs the appOS cloud, which this build doesn't have.</p>
      ) : (
        <button className="share-primary" onClick={create} disabled={busy || account.status === "loading"}>
          {busy ? "Creating link…" : "Create link"}
        </button>
      )}
      {error && <p className="app-info-problem">{error}</p>}

      <h3 className="share-people-title">People</h3>
      <ul className="share-people">
        <li>
          <span className="share-face owner">{(ownerName ?? "Y").slice(0, 1).toUpperCase()}</span>
          <span className="share-person">{ownerName ?? "You"}</span>
          <span className="share-person-role">You</span>
        </li>
        {people.map((p) => (
          <li key={p.id}>
            <span className="share-face" style={{ background: p.color }}>
              {p.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="share-person">{p.name}</span>
            <span className="share-person-role">{p.ghost ? "Simulated" : access === "write" ? "Can edit" : "Can view"}</span>
            {p.ghost && (
              <button className="share-remove" aria-label={`Remove ${p.name}`} onClick={() => stopGhost(frameId, p.id)}>
                ×
              </button>
            )}
          </li>
        ))}
        {!people.length && <li className="share-nobody">Nobody else yet.</li>}
      </ul>

      <div className="share-actions">
        <button onClick={simulate} title="A pretend guest joins, looks around and clicks something">
          Simulate guest
        </button>
        <span className="share-spacer" />
        {shared && (
          <button
            className="danger"
            onClick={() => {
              void stopShare(frameId);
              ref.current?.close();
            }}
          >
            Stop sharing
          </button>
        )}
        <button onClick={() => ref.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
