// OS roles, like Android's RoleManager: a job the OS hands to one app per person, such as serving every other app's AI
// calls. The shell, the cloud and the App Store's checks share this file.
//
// - An app says it can fill a role in its signed manifest: "appos": { "roles": ["ai-gateway"] }. Saying so grants
//   nothing.
// - One app holds each role per person, or none, and then appOS's built-in one serves it. The person picks it in
//   appOS's Settings, under Roles, and nowhere else: no app can ask for a role or prompt for one.
// - In appOS as shipped, only an app whose DID is under an allowlisted developer (ROLE_DEVELOPERS) may hold a role.
//   Any other app that declares one needs developer mode, a switch in the same Settings section.
//
// "ai-gateway": the app that serves other apps' AI calls with the person's provider keys. The host sends it each call
// in the AI SDK gateway's wire protocol (workers/cloud/ai.ts), with the calling app's identity, which the host proves
// and the shell never sets (workers/cloud/roles.ts). docs: appos-examples/gallery/docs/01-spec/12-roles.md.

export const ROLES = {
  "ai-gateway": {
    title: "AI gateway",
    /** What serves the role while no app holds it. */
    builtIn: "appOS",
    hint: "Serves every app's AI calls with your provider keys. Apps never see the keys.",
  },
} as const;

export type RoleName = keyof typeof ROLES;

export const isRole = (v: unknown): v is RoleName => typeof v === "string" && Object.hasOwn(ROLES, v);

/**
 * The developers whose apps may hold a role without developer mode, as the start of their DIDs: a did:web app's DID
 * names the domain its signing key is published at, so the prefix is the developer. A did:key app has no developer.
 */
export const ROLE_DEVELOPERS = ["did:web:appos.assistant-ui.workers.dev:"] as const;

/** Whether `did` may hold a role here: an allowlisted developer's app, or any app in developer mode. */
export function mayHoldRole(did: string, devMode: boolean): boolean {
  return devMode || ROLE_DEVELOPERS.some((p) => did.startsWith(p));
}

/** appos.roles: the roles it names that appOS knows, once each; anything else is ignored (a newer appOS may know it). */
export function parseRoles(v: unknown): RoleName[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.filter(isRole))];
  return out.length ? out : undefined;
}

/** The person's roles, as the cloud keeps them (Workspace) and answers GET /api/cloud/roles. */
export interface RolesState {
  /** Each role's holder by DID; a role that isn't here is the built-in one's. */
  holders: Partial<Record<RoleName, string>>;
  /** Developer mode: any app that declares a role may hold it, not only ROLE_DEVELOPERS' apps. */
  devMode: boolean;
}

/**
 * The protocol a role holder serves. "ai-gateway": POST <path> in the AI SDK gateway's wire protocol
 * (workers/cloud/ai.ts), language models only. The path is versioned so the protocol can grow (a trustedAI call's
 * destination rule, such as "only Anthropic, zero retention", is the next step: reserved, not sent yet).
 */
export const AI_GATEWAY_PATH = "/appos/ai-gateway/v1/language-model";
