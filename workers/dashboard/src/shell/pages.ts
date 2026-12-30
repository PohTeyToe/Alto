import type { PageName } from "../../../../packages/protocol/src/shell-pages";

type Page = {
  /** It shows someone signed out what is on the device: its boards (apps), the assistant, Settings and the lists. */
  guest: boolean;
  timing: string;
};

export const SHELL_PAGES = {
  a: { guest: false, timing: "link" },
  f: { guest: false, timing: "link" },
  apps: { guest: true, timing: "apps" },
  agents: { guest: true, timing: "agents" },
  library: { guest: true, timing: "library" },
  trash: { guest: true, timing: "trash" },
  explore: { guest: false, timing: "explore" },
  privacy: { guest: false, timing: "docs" },
  terms: { guest: false, timing: "docs" },
  docs: { guest: true, timing: "docs" },
  mac: { guest: false, timing: "docs" },
  "whats-new": { guest: true, timing: "whats-new" },
  chat: { guest: true, timing: "chat" },
  dev: { guest: true, timing: "dev" },
  settings: { guest: true, timing: "settings" },
  accounts: { guest: true, timing: "settings" },
  oauth: { guest: false, timing: "consent" },
  dbcr: { guest: false, timing: "consent" },
  admin: { guest: false, timing: "link" },
} as const satisfies Record<PageName, Page>;

export const GUEST_PAGES: readonly string[] = Object.entries(SHELL_PAGES).flatMap(([name, page]) => (page.guest ? [name] : []));
