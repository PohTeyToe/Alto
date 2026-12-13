// Each app's AI spend limit, as the user set it (the permission prompt,
// App info, Settings), and what the app spent today on this device when the
// shell calls the provider itself (signed out). Signed in, the limit is the
// account's (src/lib/ai-account.ts), which meters and enforces it
// (workers/cloud/ai-account.ts); this device's is used signed out.
// Prices and formats: src/lib/ai-spend.ts.
import { META, req, store } from "./db";
import { DEFAULT_LIMIT, utcDay, type SpendLimit } from "./ai-spend";
import { signedIn } from "./account-resource";

const LIMITS = "ai-limits";
const SPEND = "ai-spend";

type Listener = (did: string, what: "limit" | "spend") => void;
const listeners = new Set<Listener>();
export function onBudgetChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = (did: string, what: "limit" | "spend") => listeners.forEach((fn) => fn(did, what));

/** This device's limits, by app. */
export async function allLimits(): Promise<Record<string, SpendLimit>> {
  return ((await req((await store("readonly", META)).get(LIMITS))) as Record<string, SpendLimit> | undefined) ?? {};
}

/** The app's daily limit (the account's, signed in); DEFAULT_LIMIT until the user picks one. */
export async function limitOf(did: string): Promise<SpendLimit> {
  const policy = (await signedIn()) ? (await (await import("./ai-account")).loadCloudAi())?.apps[did]?.policy : undefined;
  const l = policy ? policy.limit : (await allLimits())[did];
  return l === undefined ? DEFAULT_LIMIT : l;
}

/**
 * Sets the app's daily limit: signed in, in the account, with its grant (none there yet: nothing to set). An account
 * that can't be read throws, so the editor says so rather than closing as if saved.
 */
export async function setLimit(did: string, limit: SpendLimit): Promise<void> {
  if (await signedIn()) {
    const { loadCloudAi, putAiPolicy } = await import("./ai-account");
    const summary = (await loadCloudAi()) ?? (await loadCloudAi(true));
    if (!summary) throw new Error("Couldn't reach your account. The limit wasn't changed.");
    const policy = summary.apps[did]?.policy;
    if (policy) await putAiPolicy(did, { ...policy, limit });
    changed(did, "limit");
    return;
  }
  const s = await store("readwrite", META);
  const all = ((await req(s.get(LIMITS))) as Record<string, SpendLimit> | undefined) ?? {};
  all[did] = limit;
  await req(s.put(all, LIMITS));
  changed(did, "limit");
}

/** Drops this device's limit for the app (the account holds it now). */
export async function clearLimit(did: string): Promise<void> {
  const s = await store("readwrite", META);
  const all = ((await req(s.get(LIMITS))) as Record<string, SpendLimit> | undefined) ?? {};
  delete all[did];
  await req(s.put(all, LIMITS));
}

interface Spend {
  day: string;
  apps: Record<string, number>;
}

async function readSpend(): Promise<Spend> {
  const s = (await req((await store("readonly", META)).get(SPEND))) as Spend | undefined;
  return s?.day === utcDay() ? s : { day: utcDay(), apps: {} };
}

/** Micro-dollars the app spent today through this device's own key. */
export async function localSpent(did: string): Promise<number> {
  return (await readSpend()).apps[did] ?? 0;
}

export async function addLocalSpend(did: string, micros: number): Promise<void> {
  if (!(micros > 0)) return;
  const s = await store("readwrite", META);
  const prev = (await req(s.get(SPEND))) as Spend | undefined;
  const cur: Spend = prev?.day === utcDay() ? prev : { day: utcDay(), apps: {} };
  cur.apps[did] = (cur.apps[did] ?? 0) + micros;
  await req(s.put(cur, SPEND));
  changed(did, "spend");
}
