// The shell's own pages, by the first segment of their address: every route of src/main.tsx's, in lower case. Pure, and imports nothing.

type Page = {
  /** It shows someone signed out what is on the device: its boards (apps), the assistant, Settings and the lists. */
  guest: boolean;
  /**
   * A link anyone wrote may open it. The iPhone apps' rule is made of these and the handles nobody can have
   * (scripts/link-rule.mjs), and Alto for Mac's of a copy of what that prints: never a page that does something
   * by its address alone (Settings, accounts, consent, a sign-in's way back, a dev build).
   */
  linked: boolean;
  timing: string;
};

export const SHELL_PAGES = {
  a: { guest: false, linked: true, timing: "link" },
  f: { guest: false, linked: true, timing: "link" },
  apps: { guest: true, linked: true, timing: "apps" },
  agents: { guest: true, linked: true, timing: "agents" },
  library: { guest: true, linked: true, timing: "library" },
  trash: { guest: true, linked: true, timing: "trash" },
  explore: { guest: false, linked: true, timing: "explore" },
  privacy: { guest: false, linked: true, timing: "docs" },
  terms: { guest: false, linked: true, timing: "docs" },
  docs: { guest: true, linked: true, timing: "docs" },
  mac: { guest: false, linked: true, timing: "docs" },
  "whats-new": { guest: true, linked: true, timing: "whats-new" },
  chat: { guest: true, linked: true, timing: "chat" },
  dev: { guest: true, linked: false, timing: "dev" },
  settings: { guest: true, linked: false, timing: "settings" },
  accounts: { guest: true, linked: false, timing: "settings" },
  oauth: { guest: false, linked: false, timing: "consent" },
  dbcr: { guest: false, linked: false, timing: "consent" },
  admin: { guest: false, linked: false, timing: "link" },
} as const satisfies Record<string, Page>;

export type PageName = keyof typeof SHELL_PAGES;

export const PAGE_NAMES: readonly string[] = Object.keys(SHELL_PAGES);

const namesWith = (field: "guest" | "linked"): readonly string[] => Object.entries(SHELL_PAGES).flatMap(([name, page]) => (page[field] ? [name] : []));
export const GUEST_PAGES = namesWith("guest");
export const LINKED = namesWith("linked");
