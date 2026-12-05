// The user's GitHub in their appOS account (cloud/github-account.ts, 01-spec/09-github.md): connected once in
// Settings → GitHub, signed in. The token stays in the cloud; the shell only starts the sign-in, finishes it with the
// code GitHub sends back to /settings/github, and relays an app frame's calls (POST /api/cloud/github/call) with the
// scopes the app's signed manifest declares. Each app's decision is a grant like AI's (src/lib/permissions.ts), kept
// in the account so every device and the app's LiveWorkers follow it.
import { loadAccount } from "./cloud";
import { onPermissionsChanged, grantsOf, type Grant } from "./permissions";
import { listApps } from "./apps";

export interface GithubPolicy {
  allowed: boolean;
  scopes: string[];
}

export interface CloudGithub {
  configured: boolean;
  connected: { login: string; avatar?: string; at: number } | null;
  apps: Record<string, GithubPolicy>;
  /** Where to install appOS's GitHub App on an account or organization, for its private repositories. */
  install?: string;
}

/** GitHub's answer to an app's call, as the app gets it. */
export interface GithubAnswer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export class GithubError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const signedIn = async () => (await loadAccount()).status === "signed-in";

function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`/api/cloud/github${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: init.body ? { "content-type": "application/json" } : undefined,
  });
}

async function failure(res: Response): Promise<GithubError> {
  const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
  return new GithubError(body?.error ?? "unavailable", body?.message ?? `The cloud answered ${res.status}.`);
}

let cached: CloudGithub | null | undefined;
const listeners = new Set<() => void>();
export function onCloudGithubChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = () => listeners.forEach((fn) => fn());

/** The account's GitHub: set up?, connected as whom, each app's decision. Null signed out. */
export async function loadCloudGithub(force = false): Promise<CloudGithub | null> {
  if (cached !== undefined && !force) return cached;
  if (!(await signedIn())) return (cached = null);
  const res = await call("").catch(() => undefined);
  cached = res?.ok ? ((await res.json()) as CloudGithub) : null;
  changed();
  return cached;
}

/** Starts Connect GitHub: the browser goes to GitHub's sign-in, which sends it back to /settings/github. */
export async function startGithubConnect(): Promise<void> {
  const res = await call("/connect", { method: "POST", body: "{}" });
  if (!res.ok) throw await failure(res);
  const { url } = (await res.json()) as { url: string };
  location.assign(url);
}

/** Finishes it with what GitHub sent back. */
export async function finishGithubConnect(code: string, state: string): Promise<string> {
  const res = await call("/connect", { method: "POST", body: JSON.stringify({ code, state }) });
  if (!res.ok) throw await failure(res);
  await loadCloudGithub(true);
  return ((await res.json()) as { login: string }).login;
}

/** Disconnect: GitHub ends appOS's authorization, and the account forgets the token. */
export async function disconnectGithub(): Promise<void> {
  const res = await call("", { method: "DELETE" });
  if (!res.ok) throw await failure(res);
  await loadCloudGithub(true);
}

/** The account's decision for an app, as a grant, when there is one (another device made it, or Settings did). */
export async function accountGithubGrant(did: string): Promise<Grant | undefined> {
  const p = (await loadCloudGithub())?.apps[did];
  return p ? (p.allowed ? "granted" : "denied") : undefined;
}

/** Sends an app's decision to the account: allowed or not, for the scopes it declares. Null forgets it (ask again). */
export async function pushGithubPolicy(did: string, policy: GithubPolicy | null): Promise<void> {
  if (!(await signedIn())) return;
  const res = await call("/apps", { method: "PUT", body: JSON.stringify({ [did]: policy }) }).catch(() => undefined);
  if (res?.ok) await loadCloudGithub(true);
}

/** One call of an app frame's, made by the cloud as the user. Throws GithubError when appOS won't make it. */
export async function githubCall(did: string, scopes: string[], request: unknown): Promise<GithubAnswer> {
  if (!(await signedIn())) throw new GithubError("not-connected", "Sign in to appOS and connect GitHub in Settings.");
  const res = await call("/call", { method: "POST", body: JSON.stringify({ app: did, scopes, request }) });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as GithubAnswer;
}

// A GitHub grant changed here (the prompt, App info, Settings): the account follows, with the scopes the app declares.
onPermissionsChanged((did, cap) => {
  if (cap !== "github") return;
  void (async () => {
    const grant = (await grantsOf(did)).github;
    if (!grant) return pushGithubPolicy(did, null);
    const app = (await listApps()).find((a) => a.bundleId === did);
    await pushGithubPolicy(did, { allowed: grant === "granted", scopes: app?.github?.scopes ?? ["read"] });
  })();
});
