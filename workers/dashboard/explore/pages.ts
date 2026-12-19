// The landing page's own pages, by path: Explore, and what Library, Bots and Chats are before sign-in. One list for the
// page (Explore.tsx), the worker that serves it (../members-only.ts) and pnpm dev (../vite.config.ts). They are under
// /explore, a reserved handle, so no file's address is at any of them.
export const PAGES = { "/explore": "explore", "/explore/library": "library", "/explore/bots": "bots", "/explore/chats": "chats" } as const;
export type Page = (typeof PAGES)[keyof typeof PAGES];

/** The page at a path, if it is one. /explore/ is Explore too. */
export const pageAt = (pathname: string): Page | undefined => PAGES[(pathname === "/explore/" ? "/explore" : pathname) as keyof typeof PAGES];
