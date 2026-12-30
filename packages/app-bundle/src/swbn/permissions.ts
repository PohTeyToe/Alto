// What the manifest must declare for each capability, who can ask and where the decision lives.
// An older app without alto.apis has every API except those marked listedOnly. A declaration is never a grant.
type Grant = { asks: "frame" | "shell"; kept: "device" | "account" };
type Permission =
  | ({ field: "apis"; listedOnly: boolean; /** The iframe allow feature its frame gets once the person allowed it. */ allow?: string } & (Grant | { asks: false }))
  | ({ field: "permissions"; name: string; allow: string } & Grant)
  | ({ field: "connections" } & Grant)
  | ({ field: "api"; /** The alto.apis entry whose call asks for it: that entry declares it. */ api: string } & Grant);

export const PERMISSIONS = {
  ai: { field: "apis", listedOnly: false, asks: "frame", kept: "account" },
  microphone: { field: "apis", listedOnly: false, allow: "microphone", asks: "frame", kept: "device" },
  github: { field: "connections", asks: "frame", kept: "account" },
  atproto: { field: "connections", asks: "frame", kept: "account" },
  notifications: { field: "apis", listedOnly: true, asks: "shell", kept: "account" },
  agents: { field: "apis", listedOnly: true, asks: "shell", kept: "device" },
  names: { field: "api", api: "files", asks: "shell", kept: "device" },
  "local-network": { field: "permissions", name: "local-network", allow: "local-network-access", asks: "frame", kept: "device" },
  clipboard: { field: "permissions", name: "clipboard-read", allow: "clipboard-read", asks: "frame", kept: "device" },
  drafts: { field: "apis", listedOnly: true, asks: false },
  files: { field: "apis", listedOnly: false, asks: false },
  install: { field: "apis", listedOnly: false, asks: false },
  "sign-in": { field: "apis", listedOnly: false, asks: false },
  "file-fetch": { field: "apis", listedOnly: false, asks: false },
} as const satisfies Record<string, Permission>;

type Rules = typeof PERMISSIONS;
type Matching<T> = { [K in keyof Rules]: Rules[K] extends T ? K : never }[keyof Rules];
export type Api = Matching<{ field: "apis" }>;
export type AskedApi = Matching<{ field: "apis" } & Grant>;

function names<F extends Permission["field"]>(field: F) {
  return (Object.keys(PERMISSIONS) as (keyof Rules)[]).filter((name): name is Matching<{ field: F }> => PERMISSIONS[name].field === field);
}

const apis = /* @__PURE__ */ names("apis");
export const APIS = /* @__PURE__ */ apiKinds();
function apiKinds() {
  return Object.fromEntries(apis.map((api) => [api, PERMISSIONS[api].asks ? "asked" : "declared"])) as {
    readonly [K in Api]: K extends AskedApi ? "asked" : "declared";
  };
}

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
const LISTED_ONLY = /* @__PURE__ */ apis.filter((api) => PERMISSIONS[api].listedOnly);

/** What a call to an API the manifest doesn't list answers ("not-declared"): the entry to add. */
export const notDeclared = (api: Api): string =>
  `This app's manifest doesn't list "${api}" in alto.apis, so Alto refuses the call. Add "${api}" to alto.apis in its manifest.`;

/**
 * What alto.permissions may list: the iframe allow feature each delegates (`allow`), and the capability the person
 * allows the app first (`ask`). Chrome keys a delegated
 * permission on the top-level origin, so after one browser grant every frame whose allow names it would use it
 * silently, whichever app runs there.
 */
type AskedCapability = Matching<{ field: "permissions" }>;
export type FramePermission = Rules[AskedCapability]["name"];
const FRAME_PERMISSIONS = /* @__PURE__ */ framePermissions();
function framePermissions() {
  return Object.fromEntries(
    names("permissions").map((ask) => {
      const { name, allow } = PERMISSIONS[ask];
      return [name, { allow, ask }];
    }),
  ) as Record<FramePermission, { allow: string; ask: AskedCapability }>;
}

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
