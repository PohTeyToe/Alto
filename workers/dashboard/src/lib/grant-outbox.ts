// Signed in, the account is the one copy of each app's AI grant and limit and its GitHub and Atmosphere grants
// (src/lib/permissions.ts inAccount). Every change to one is an op in this outbox, kept on the device and tagged with
// the account it was made under, and sent in order until the account takes it. What the shell reads is the account's
// answer with that account's waiting ops on top, so a change holds from the moment it's made: a Reset made while an
// earlier upload waits replaces that upload, a limit set before the grant reaches the account goes after it, and No
// limit is a value like any other. An op is sent only to its own account: one made under another person's account
// waits for them to sign in here again.
import { META, req, store } from "./db";
import { loadAccount } from "./cloud";
import type { SpendLimit } from "./ai-spend";
import type { AppPolicy } from "./ai-spend";
import type { ConnectionPolicy } from "../../../cloud/connections";

export type AccountCap = "ai" | "github" | "atproto";

export type Op = { id: string; account: string; did: string; cap: AccountCap; error?: string } & (
  | /** The decision, whole: a yes or no with its limit (AI) or scopes (a provider's). */ { kind: "set"; policy: AppPolicy | ConnectionPolicy }
  | /** Forget it: the app asks again. */ { kind: "reset" }
  | /** AI's new daily limit, onto whatever the account then holds. */ { kind: "limit"; limit: SpendLimit }
  | /** A grant made signed out on this device: taken only where the account has none for the app. */ { kind: "upload"; policy: AppPolicy | ConnectionPolicy }
);
type NewOp = Op extends infer O ? (O extends Op ? Omit<O, "id" | "account" | "error"> : never) : never;

const KEY = "grant-outbox";

export interface AccountView {
  ai: Record<string, AppPolicy>;
  providers: Record<"github" | "atproto", Record<string, ConnectionPolicy>>;
}

async function read(): Promise<Op[]> {
  return ((await req((await store("readonly", META)).get(KEY))) as Op[] | undefined) ?? [];
}

/** Changes the list in one transaction (another tab may be sending too). */
async function update(fn: (ops: Op[]) => Op[]): Promise<void> {
  const s = await store("readwrite", META);
  const ops = ((await req(s.get(KEY))) as Op[] | undefined) ?? [];
  await req(s.put(fn(ops), KEY));
}

const listeners = new Set<(did: string, cap: AccountCap) => void>();
/** An op was added, taken, dropped or failed. */
export function onOutboxChanged(fn: (did: string, cap: AccountCap) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = (did: string, cap: AccountCap) => listeners.forEach((fn) => fn(did, cap));

/**
 * Adds an op for the signed-in account and starts sending. A whole decision (set, reset) replaces the app's waiting
 * ops for that capability; a limit replaces a waiting limit.
 */
export async function enqueue(account: string, op: NewOp): Promise<void> {
  const full: Op = { ...op, id: crypto.randomUUID(), account } as Op;
  await update((ops) => [
    ...ops.filter((o) => !(o.account === account && o.did === op.did && o.cap === op.cap && (op.kind !== "limit" || o.kind === "limit"))),
    full,
  ]);
  changed(op.did, op.cap);
  void flush();
}

/** The waiting ops of the signed-in account for an app, by capability: pending, or failed with why (the last try's). */
export async function pendingOf(did: string): Promise<Partial<Record<AccountCap, { error?: string }>>> {
  const account = await loadAccount();
  if (account.status !== "signed-in") return {};
  const out: Partial<Record<AccountCap, { error?: string }>> = {};
  for (const o of await read()) {
    if (o.account !== account.user.id || o.did !== did) continue;
    out[o.cap] = o.error ? { error: o.error } : (out[o.cap] ?? {});
  }
  return out;
}

const apply = (view: AccountView, op: Op) => {
  const into = (op.cap === "ai" ? view.ai : view.providers[op.cap]) as Record<string, AppPolicy | ConnectionPolicy>;
  if (op.kind === "set") into[op.did] = op.policy;
  else if (op.kind === "reset") delete into[op.did];
  else if (op.kind === "upload") into[op.did] ??= op.policy;
  else if (op.cap === "ai" && view.ai[op.did]) view.ai[op.did] = { ...view.ai[op.did]!, limit: op.limit };
};

/** The account's grants with its waiting ops on top; undefined signed out or while the account can't be read. */
export async function accountView(force = false): Promise<AccountView | undefined> {
  const account = await loadAccount();
  if (account.status !== "signed-in") return undefined;
  const [{ loadCloudAi }, { loadCloudConnections }] = await Promise.all([import("./ai-account"), import("./connections-account")]);
  const [ai, conns] = await Promise.all([loadCloudAi(force), loadCloudConnections(force)]);
  if (!ai || !conns) return undefined;
  const view: AccountView = { ai: {}, providers: { github: {}, atproto: {} } };
  for (const [did, a] of Object.entries(ai.apps)) if (a.policy) view.ai[did] = a.policy;
  for (const cap of ["github", "atproto"] as const) Object.assign(view.providers[cap], conns.providers[cap]?.apps ?? {});
  for (const op of await read()) if (op.account === account.user.id) apply(view, op);
  return view;
}

/** Sends one op; resolves once the account has it (or it no longer applies), throws the account's refusal. */
async function send(op: Op): Promise<void> {
  const [{ loadCloudAi, putAiPolicy }, { loadCloudConnections, pushPolicy }] = await Promise.all([import("./ai-account"), import("./connections-account")]);
  const put = (policy: AppPolicy | ConnectionPolicy | null) =>
    op.cap === "ai" ? putAiPolicy(op.did, policy as AppPolicy | null) : pushPolicy(op.cap, op.did, policy as ConnectionPolicy | null);
  const held = async () => {
    const summary = op.cap === "ai" ? await loadCloudAi(true) : await loadCloudConnections(true);
    if (!summary) throw new Error("Couldn't reach your account.");
    return op.cap === "ai" ? (summary as Awaited<ReturnType<typeof loadCloudAi>>)!.apps[op.did]?.policy : (summary as Awaited<ReturnType<typeof loadCloudConnections>>)!.providers[op.cap]?.apps[op.did];
  };
  if (op.kind === "set") return put(op.policy);
  if (op.kind === "reset") return put(null);
  if (op.kind === "upload") {
    if (!(await held())) await put(op.policy);
    return;
  }
  // A limit with no grant in the account: the grant was Reset (here, its op went first, or on another device), so
  // there's nothing for it to limit.
  const policy = (await held()) as AppPolicy | undefined;
  if (policy) await put({ ...policy, limit: op.limit });
}

const RETRY_MS = [2_000, 10_000, 30_000, 120_000];
let tries = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | undefined;

/** Sends the signed-in account's ops in order; at the first refusal, keeps it with why and tries again later. */
export function flush(): Promise<void> {
  running ??= (async () => {
    try {
      const account = await loadAccount();
      if (account.status !== "signed-in") return;
      for (;;) {
        const op = (await read()).find((o) => o.account === account.user.id);
        if (!op) break;
        try {
          await send(op);
        } catch (e) {
          const error = e instanceof Error ? e.message : typeof (e as { message?: unknown })?.message === "string" ? (e as { message: string }).message : String(e);
          await update((ops) => ops.map((o) => (o.id === op.id ? { ...o, error } : o)));
          changed(op.did, op.cap);
          clearTimeout(timer);
          timer = setTimeout(() => void flush(), RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
          return;
        }
        tries = 0;
        await update((ops) => ops.filter((o) => o.id !== op.id));
        changed(op.did, op.cap);
      }
    } finally {
      running = undefined;
    }
  })();
  return running;
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void flush();
  });
}
