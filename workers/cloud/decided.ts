// Which of two decisions about an app's permission stands (AiAccount, ConnectionsAccount, Inbox): the later click, by
// real time, whichever arrives last; the no when their order can't be told.
//
// One device's decisions are told apart by its own clock, which orders its clicks whatever each request took. Two
// devices' are compared on the cloud's clock: the device sends the click's time and its clock as it sends, and only the
// difference counts (shell-entry.ts decidedAt), so a clock that is wrong changes nothing. What stays unknown is how
// long the request was on its way, at most DOUBT_MS (the shell gives up on one after that): closer than that, taking
// access away beats giving it, and of two limits the lower wins. A device never makes a decision newer than its click. A page from before devices were
// named (Dec 22, 2026) sends the time alone: against those, the later one stands, as it always did.

/** The device a decision was made on and the click's time on its clock; none from an older page. Whatever keeps it is named in the privacy policy (workers/dashboard/explore/legal/privacy.md). */
export interface By {
  device: string;
  clock: number;
}
/** Also the longest the shell waits for a decision's request (src/lib/account-resource.ts): the two are one rule. */
export const DOUBT_MS = 10_000;

interface Decision {
  /** When it was made, on the cloud's clock (decidedAt). */
  at: number;
  by?: By;
}

/** `stricter`: above 0 where `next` allows less than `held`, below 0 where it allows more, 0 where that's the same. */
export function stands(next: Decision, held: Decision, stricter: number): boolean {
  if (next.by && next.by.device === held.by?.device) return next.by.clock > held.by.clock || (next.by.clock === held.by.clock && stricter > 0);
  if (next.by && held.by && stricter !== 0 && Math.abs(next.at - held.at) <= DOUBT_MS) return stricter > 0;
  return next.at > held.at;
}

/** What each app's decision was: `at` as it always was kept, and beside it who made it. */
export interface Ledger {
  at: Record<string, number>;
  by: Record<string, By>;
}

/**
 * Whether `did`'s decision `next` stands over the one in `ledger`; noted if so. What is held with no time is from before
 * times were kept: older than any that has one, never "not decided" where a time beside it says when (AiAccount).
 */
export function decide(ledger: Ledger, did: string, next: Decision, stricter: number): boolean {
  if (!stands(next, { at: ledger.at[did] ?? 0, by: ledger.by[did] }, stricter)) return false;
  ledger.at[did] = next.at;
  if (next.by) ledger.by[did] = next.by;
  else delete ledger.by[did];
  return true;
}

/** How much stricter a grant is than the one held (none and a no allow the same: nothing). */
export const stricterGrant = (next: { allowed: boolean } | null | undefined, held: { allowed: boolean } | null | undefined): number => Number(!!held?.allowed) - Number(!!next?.allowed);
