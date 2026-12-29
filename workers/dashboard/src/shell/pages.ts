// The shell's own pages, by the first segment of their address: every route of src/main.tsx's, in lower case. Pure, and imports nothing.

export const SHELL_PAGES = {
  a: { timing: "link" },
  f: { timing: "link" },
  apps: { timing: "apps" },
  agents: { timing: "agents" },
  library: { timing: "library" },
  trash: { timing: "trash" },
  explore: { timing: "explore" },
  privacy: { timing: "docs" },
  terms: { timing: "docs" },
  docs: { timing: "docs" },
  mac: { timing: "docs" },
  "whats-new": { timing: "whats-new" },
  chat: { timing: "chat" },
  dev: { timing: "dev" },
  settings: { timing: "settings" },
  accounts: { timing: "settings" },
  oauth: { timing: "consent" },
  dbcr: { timing: "consent" },
  admin: { timing: "link" },
} as const satisfies Record<string, { timing: string }>;

export type PageName = keyof typeof SHELL_PAGES;

export const PAGE_NAMES: readonly string[] = Object.keys(SHELL_PAGES);
