// Movement between two places, for what someone else moves: a drag comes some 30 times a second and an agent's change
// once, and the page draws every frame. Something set to go somewhere goes there from where it is drawn now, evenly,
// and is then exactly there. It is behind by about one update and no more: nothing is guessed ahead, so nothing
// overshoots or comes back. Stage (stage.tsx) moves the board's items and the others' cursors with it.

/** A place on the board: a point, or a box with its turn and the size of its words. */
export type Place = { x: number; y: number; w?: number; h?: number; rot?: number; size?: number };

const PARTS = ["x", "y", "w", "h", "rot", "size"] as const;
export const samePlace = (a: Place, b: Place) => PARTS.every((k) => (a[k] ?? 0) === (b[k] ?? 0));

export class Glide {
  #moves = new Map<string, { from: Place; to: Place; at: number; ms: number }>();

  /** Whether anything is on its way at `now`. What has arrived is let go. */
  moving(now: number): boolean {
    for (const [key, m] of this.#moves) if (now >= m.at + m.ms) this.#moves.delete(key);
    return this.#moves.size > 0;
  }

  /** Sends `key` from where it is, `from` when it is at rest, to `to` in `ms`; 0 puts it there at once. */
  go(key: string, from: Place, to: Place, now: number, ms: number) {
    const start = this.at(key, now) ?? from;
    if (ms <= 0 || samePlace(start, to)) this.#moves.delete(key);
    else this.#moves.set(key, { from: start, to, at: now, ms });
  }

  /** Where `key` is at `now`, while it is on its way. */
  at(key: string, now: number): Place | undefined {
    const m = this.#moves.get(key);
    if (!m) return undefined;
    const t = Math.min(1, Math.max(0, (now - m.at) / m.ms));
    if (t === 1) return m.to;
    const place: Place = { ...m.to };
    for (const k of PARTS) {
      const from = m.from[k];
      const to = m.to[k];
      if (from === undefined || to === undefined) continue;
      // A turn goes the short way round.
      const by = k === "rot" ? ((((to - from) % 360) + 540) % 360) - 180 : to - from;
      place[k] = from + by * t;
    }
    return place;
  }
}

/** The time between someone's updates, as they come: how long the way to each new place takes. */
export class Pace {
  #last = -Infinity;
  /** The last few gaps: the longest of them is the time to give, so one that comes a moment late finds the last still under way. */
  #gaps = [40];
  /** One came at `now`: how long its way takes. */
  beat(now: number): number {
    const gap = now - this.#last;
    this.#last = now;
    // A pause isn't the pace: the first after one goes as those before it did.
    if (gap < 250) this.#gaps = [...this.#gaps.slice(-5), gap];
    return Math.max(...this.#gaps) + 4;
  }
}
