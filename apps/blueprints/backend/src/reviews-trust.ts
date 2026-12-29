// Pure sliding-window trust aggregation over hunch reviews, owner answers, and missed hunches.
import { UNWRITTEN, type Hunch, type Miss, type PrincipleTrust, type Review, type Trust } from "./reviews-schema";
import { UNNAMED, lineOf, principleKey } from "./reviews-validate";

/** How many of a principle's reviews its trust counts. */
const TRUST_WINDOW = 10;

/**
 * The name trust counts a hunch under: its principle; an unwritten one's restsOn (a review from before the marker named
 * it as its principle); one filed with the bare marker and no name is UNNAMED.
 */
const nameOf = (h: Hunch) => h.restsOn ?? (principleKey(h.principle) === UNWRITTEN ? UNNAMED : h.principle);

/**
 * Trust per principle: over each principle's last TRUST_WINDOW reviews (newest first) that name it (in a hunch or a
 * miss), how often the code bore out its hunches (held, or dropped by the agent itself), and how often the owner agreed
 * with its verdicts, each miss counting against it.
 */
export function computeTrust(
  reviews: Review[],
  answers: ReadonlyMap<string, boolean>,
  missed: ReadonlyMap<number, Miss[]>,
  principlesFor: (blueprint: string, proposal?: number) => string[],
): Trust {
  // A name counts under the line of its review's philosophy, as it is now, that it opens.
  const lines = new Map<string, string[]>();
  const lineIn = (r: Review, name: string) => {
    const at = `${r.philosophy.blueprint}:${r.philosophy.proposal ?? ""}`;
    let list = lines.get(at);
    if (!list) lines.set(at, (list = principlesFor(r.philosophy.blueprint, r.philosophy.proposal)));
    return lineOf(name, list);
  };
  type Acc = PrincipleTrust & { key: string };
  const by = new Map<string, Acc>();
  const fresh = (principle: string, unwritten: boolean): Acc => ({
    key: principleKey(principle),
    principle,
    unwritten,
    reviews: 0,
    hunches: 0,
    held: 0,
    dropped: 0,
    answered: 0,
    agreed: 0,
    missed: 0,
    agreement: null,
  });
  const overall = fresh("", false);
  let overallReviews = 0;
  // Newest review first: a principle counts its first TRUST_WINDOW.
  for (const r of reviews) {
    const seen = new Set<string>();
    const take = (name: string) => {
      const line = lineIn(r, name);
      const key = principleKey(line ?? name);
      let acc = by.get(key);
      if (!acc) by.set(key, (acc = fresh(line ?? name, !line)));
      if (line) acc.unwritten = false;
      if (!seen.has(key)) {
        seen.add(key);
        acc.reviews++;
      }
      return acc.reviews <= TRUST_WINDOW ? acc : undefined;
    };
    const counted = overallReviews++ < TRUST_WINDOW;
    for (const h of r.hunches) {
      const acc = take(nameOf(h));
      const said = answers.get(`${r.id}:${h.id}`);
      for (const a of [acc, counted ? overall : undefined]) {
        if (!a) continue;
        a.hunches++;
        if (h.verdict === "fine") a.dropped++;
        else a.held++;
        if (said !== undefined) {
          a.answered++;
          if (said) a.agreed++;
        }
      }
    }
    for (const m of missed.get(r.id) ?? []) {
      // A miss names a line of the philosophy, a name an unwritten hunch rests on, or nothing (unnamed).
      const named = m.principle && principleKey(m.principle) !== UNWRITTEN ? m.principle : undefined;
      const acc = take(named ?? UNNAMED);
      if (acc) acc.missed++;
      if (counted) overall.missed++;
    }
  }
  const rate = (a: Acc) => (a.answered + a.missed ? a.agreed / (a.answered + a.missed) : null);
  // The philosophy's own principles first, then the ones it doesn't say yet; the most reviewed first in each.
  const principles = [...by.values()]
    .map(({ key: _k, ...a }) => ({ ...a, reviews: Math.min(a.reviews, TRUST_WINDOW), agreement: rate({ ...a, key: "" }) }))
    .sort((a, b) => Number(a.unwritten) - Number(b.unwritten) || b.reviews - a.reviews || b.hunches - a.hunches);
  const { key: _k, principle: _p, unwritten: _u, ...o } = overall;
  return { window: TRUST_WINDOW, principles, overall: { ...o, reviews: Math.min(overallReviews, TRUST_WINDOW), agreement: rate(overall) } };
}
