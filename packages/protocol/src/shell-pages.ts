// Each first path segment the shell owns, and whether a link anyone wrote may open it.
// A link must never open a page that acts on its address alone, such as consent or a sign-in's way back.
const linkable = {
  a: true,
  f: true,
  apps: true,
  agents: true,
  library: true,
  trash: true,
  explore: true,
  privacy: true,
  terms: true,
  docs: true,
  mac: true,
  "whats-new": true,
  chat: true,
  dev: false,
  settings: false,
  accounts: false,
  oauth: false,
  dbcr: false,
  admin: false,
} as const;

export type PageName = keyof typeof linkable;

export const PAGE_NAMES: readonly string[] = Object.keys(linkable);
export const LINKED: readonly string[] = Object.entries(linkable).flatMap(([name, linked]) => (linked ? [name] : []));
