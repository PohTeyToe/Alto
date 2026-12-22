// Which of two decisions about an app's permission stands (AiAccount, ConnectionsAccount, Inbox): the later click, by
// real time, whichever arrives last; the no when their order can't be told.
//
// One device's decisions are told apart by its own clock, which orders its clicks whatever each request took. Two
// devices' are compared on the cloud's clock: the device sends the click's time and its clock as it sends, and only the
// difference counts (shell-entry.ts decidedAt), so a clock that is wrong changes nothing. What stays unknown is how
// long the request was on its way, at most DOUBT_MS (the shell gives up on one after that): closer than that, taking
// access away beats giving it. A device never makes a decision newer than its click. A page from before devices were
// named (Dec 22, 2026) sends the time alone: against those, the later one stands, as it always did.

/** The device a decision was made on and the click's time on its clock; none from an older page. */
export interface By {
  device: string;
  clock: number;
}
export const DOUBT_MS = 10_000;

interface Decision {
  /** When it was made, on the cloud's clock (decidedAt). */
  at: number;
  by?: By;
  /** It takes access away: a no, or "ask again". */
  away: boolean;
}

export function stands(next: Decision, held: Decision | undefined): boolean {
  if (!held) return true;
  if (next.by && next.by.device === held.by?.device) return next.by.clock > held.by.clock || (next.by.clock === held.by.clock && next.away);
  if (next.by && held.by && next.away !== held.away && Math.abs(next.at - held.at) <= DOUBT_MS) return next.away;
  return next.at > held.at;
}

/** What each app's decision was: `at` as it always was kept, and beside it who made it. */
export interface Ledger {
  at: Record<string, number>;
  by: Record<string, By>;
}

/** Whether `did`'s decision `next` stands over the one in `ledger`, whose policy takes access away or not; noted if so. */
export function decide(ledger: Ledger, did: string, next: Decision, heldAway: boolean): boolean {
  const at = ledger.at[did];
  if (!stands(next, at === undefined ? undefined : { at, by: ledger.by[did], away: heldAway })) return false;
  ledger.at[did] = next.at;
  if (next.by) ledger.by[did] = next.by;
  else delete ledger.by[did];
  return true;
}
