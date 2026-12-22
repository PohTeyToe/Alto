// The landing page's own pages, by path: Explore, and what Library, Bots and Chats are before sign-in. One list for the
// page (Explore.tsx), the worker that serves it (../members-only.ts) and pnpm dev (../vite.config.ts). They are under
// /explore, a reserved handle, so no file's address is at any of them; the privacy policy and the terms (legal.ts) are at
// addresses of their own, reserved too.
export const PAGES = { "/explore": "explore", "/explore/library": "library", "/explore/bots": "bots", "/explore/chats": "chats", "/privacy": "privacy", "/terms": "terms" } as const;
export type Page = (typeof PAGES)[keyof typeof PAGES];

/** A page that is a text of ours (legal.ts). */
export const isLegal = (page: Page | undefined): page is "privacy" | "terms" => page === "privacy" || page === "terms";

/** The page at a path, if it is one, with or without a slash at its end. */
export const pageAt = (pathname: string): Page | undefined => PAGES[pathname.replace(/(?<=.)\/$/, "") as keyof typeof PAGES];
