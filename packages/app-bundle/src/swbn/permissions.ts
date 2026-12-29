/**
 * What alto.apis may list: the Alto APIs an app uses that no other manifest field declares. The list is a ceiling,
 * not a grant: a call to an API it doesn't list fails at once with code "not-declared" (notDeclared), and the shell
 * asks nothing. Each is one of two kinds, by whether there is anything for the person to judge:
 *   "declared"  a capability the app has once it lists it, with no prompt, as alto.network, alto.actors,
 *               alto.server and alto.storage are: "sign-in" (liveWorker.oauth's signIn: the tab to the file's host's sign-in start,
 *               after Alto's question naming the app and the file), "files" (the Open and New dialogs, the app's own list of its
 *               files, the Files app's every-file calls), "install" (handing Alto an app to install, which asks
 *               the person itself) and "file-fetch" (env.alto.files.fetch: a LiveWorker calls another file of its
 *               app as the person whose request it serves, workers/cloud/runtime/runner/app-runner.ts platformFileFetch), and "drafts"
 *               (alto.drafts: making apps, for the person's assistant alone, whom they pick, workers/dashboard/src/apps/drafts/app-drafts.ts).
 *   "asked"     an optional permission, asked the first time a feature needs it: "ai" (alto.LanguageModel, and the app's
 *               server's model calls: the cloud's Gateway refuses them without it), "microphone" (alto.voice) and
 *               "notifications" (pushing what its LiveWorkers notify() to the person's devices: Alto asks as the app
 *               opens, signed in; workers/dashboard/src/runtime/capabilities/push.ts), and "agents" (alto.agents: agent sessions on the person's
 *               Agentbase hosts with the app's file open; every start also takes the person's pick in Alto's own sheet,
 *               workers/dashboard/src/agents/sessions/agent-start.ts).
 * "notifications", "agents" and "drafts" count only where listed: a manifest from before alto.apis doesn't have them
 * (declares).
 * What other fields declare stays theirs: alto.network, alto.actors (and sharing a file), alto.server,
 * alto.connections, alto.storage, alto.openWeb, alto.mcp, and alto.permissions' clipboard-read and local-network.
 * What every app has needs no entry: its own file (alto.liveFile, liveText), its title, errors, updates, restart,
 * Settings, external links and embeds.
 */
export const APIS = { ai: "asked", microphone: "asked", notifications: "asked", agents: "asked", drafts: "declared", files: "declared", install: "declared", "sign-in": "declared", "file-fetch": "declared" } as const;
export type Api = keyof typeof APIS;
/** The APIs an app's first call of asks the person for. */
export type AskedApi = { [K in Api]: (typeof APIS)[K] extends "asked" ? K : never }[Api];

/** alto.apis: the names it knows, once each; anything else is ignored (a newer Alto may know it). One that isn't a list declares none. */
export function parseApis(v: unknown): Api[] {
  return Array.isArray(v) ? [...new Set(v.filter((a): a is Api => typeof a === "string" && Object.hasOwn(APIS, a)))] : [];
}

/**
 * Whether an app whose manifest lists `apis` (undefined: from before alto.apis: every API but LISTED_ONLY's) may use
 * `api`.
 */
export const declares = (apis: readonly Api[] | undefined, api: Api): boolean => Object.hasOwn(APIS, api) && (apis ? apis.includes(api) : !LISTED_ONLY.includes(api));
/** The APIs an app has only by listing them, whatever its manifest is from. */
const LISTED_ONLY: readonly Api[] = ["notifications", "agents", "drafts"];

/** What a call to an API the manifest doesn't list answers ("not-declared"): the entry to add. */
export const notDeclared = (api: Api): string =>
  `This app's manifest doesn't list "${api}" in alto.apis, so Alto refuses the call. Add "${api}" to alto.apis in its manifest.`;

/**
 * What alto.permissions may list: the iframe allow feature each delegates (`allow`), and the capability the person
 * allows the app first (`ask`, workers/dashboard/src/runtime/permissions/permissions.ts). Chrome keys a delegated
 * permission on the top-level origin, so after one browser grant every frame whose allow names it would use it
 * silently, whichever app runs there.
 */
const FRAME_PERMISSIONS = {
  "local-network": { allow: "local-network-access", ask: "local-network" },
  "clipboard-read": { allow: "clipboard-read", ask: "clipboard" },
} as const;
export type FramePermission = keyof typeof FRAME_PERMISSIONS;
type AskedCapability = (typeof FRAME_PERMISSIONS)[FramePermission]["ask"];

/** alto.permissions: the known names, once each; anything else is ignored (a newer Alto may know it). */
export function parsePermissions(v: unknown): FramePermission[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.filter((p): p is FramePermission => typeof p === "string" && Object.hasOwn(FRAME_PERMISSIONS, p)))];
  return out.length ? out : undefined;
}

/**
 * What every app's frame gets: copying (share links and the like) and keeping the screen on while it's in front (a
 * dictation, a recipe). Without screen-wake-lock Chrome refuses navigator.wakeLock in the frame by permissions policy.
 */
export const BASE_FRAME_ALLOW = ["clipboard-write", "screen-wake-lock"] as const;

/** The allow features for an app's frame: what it declared (FRAME_PERMISSIONS), once the person allowed each. A name that isn't in the table gets nothing. */
export function frameAllow(permissions: readonly FramePermission[] | undefined, allowed: (cap: AskedCapability) => boolean): string[] {
  return (permissions ?? []).flatMap((p) => (Object.hasOwn(FRAME_PERMISSIONS, p) && allowed(FRAME_PERMISSIONS[p].ask) ? [FRAME_PERMISSIONS[p].allow] : []));
}
