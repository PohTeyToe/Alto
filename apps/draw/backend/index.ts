// The Draw backend: one Statewire host per board (a LiveWorker), whose state is
// the strokes, stored in the LiveWorker's own SQLite (live-worker.ts).
// Built to dist/backend.js and declared in the manifest's appos.actors.
import { resource } from "@assistant-ui/tap";
import { useEffect, useRef } from "react";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { canWrite } from "appos-statewire/server";
import { StatewireLiveWorker, durable } from "./live-worker";
import { MAX_STROKES, validStroke, type BoardState, type Stroke } from "../src/board";

/**
 * The caller's user id, when they are the board's owner or an editor: only they draw, undo and clear; a viewer
 * watches. Every attach is authorized (appOSStatewireOptions), so the id and roles are always there.
 */
const writer = (ctx: StatewireHost.Ctx) => {
  if (!canWrite(ctx)) throw new StatewireReject("Only the board's owner and editors draw on it.", { code: "forbidden" });
  return ctx.caller.auth!;
};
/** A stroke in progress whose author sent nothing for this long is dropped (their page closed or lost its connection). */
const LIVE_MS = 10_000;

const BoardHost = resource((restored: unknown) => {
  const [state] = useStatewireState<BoardState>(() => {
    const r = restored as BoardState | undefined;
    // Live strokes don't outlive a restart.
    return r ? { strokes: r.strokes, live: {} } : { strokes: [], live: {} };
  });
  // A live stroke quiet for LIVE_MS goes when its time is up, whether or not anyone draws after it: the page paints
  // every live stroke it gets. One timer, set by a draw, for the next stroke to expire.
  const expire = useRef<() => void>(undefined);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sweep = () => {
      timer = undefined;
      const now = Date.now();
      let next = Infinity;
      for (const [by, s] of Object.entries(state.live)) {
        const left = (s.at ?? 0) + LIVE_MS - now;
        if (left <= 0) delete state.live[by];
        else next = Math.min(next, left);
      }
      if (next !== Infinity) timer = setTimeout(sweep, next);
    };
    expire.current = () => void (timer ??= setTimeout(sweep, LIVE_MS));
    return () => clearTimeout(timer);
  }, [state]);
  const commands = useStatewireCommands({
    draw(stroke: Stroke) {
      const me = writer(this);
      if (!validStroke(stroke)) throw new StatewireReject("Not a stroke.");
      // A draw that lands after its own commit would show the stroke live again until it expires.
      if (state.strokes.some((s) => s.id === stroke.id)) return;
      // One stroke in progress per person: a new one replaces the last.
      state.live[me] = { ...stroke, by: me, at: Date.now() };
      expire.current?.();
    },
    commit(stroke: Stroke) {
      const me = writer(this);
      if (!validStroke(stroke)) throw new StatewireReject("Not a stroke.");
      delete state.live[me];
      if (state.strokes.some((s) => s.id === stroke.id)) return;
      if (state.strokes.length >= MAX_STROKES) throw new StatewireReject("This board is full. Clear it to keep drawing.");
      state.strokes.push({ ...stroke, by: me });
    },
    undo() {
      const me = writer(this);
      for (let i = state.strokes.length - 1; i >= 0; i--) {
        if (state.strokes[i].by === me) {
          state.strokes.splice(i, 1);
          return;
        }
      }
    },
    clear() {
      writer(this);
      state.strokes = [];
      state.live = {};
    },
  });
  return durable(state, commands);
});

export class Board extends StatewireLiveWorker((restored) => BoardHost(restored)) {}
