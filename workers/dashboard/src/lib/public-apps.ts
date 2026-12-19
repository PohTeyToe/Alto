// The App Store's entries everyone gets, not only its members (who alone may read public/apps/catalog.json): each word
// for word as the catalog lists it, which scripts/app-icons.ts checkCatalog holds them to at build.

/** Stickies: its folder is public, as every app's this dashboard is the DID host of. */
export const STICKIES_ENTRY = {
  id: "did:web:appos.assistant-ui.workers.dev:apps:stickies",
  name: "Stickies",
  category: "create",
  description: "Sticky notes on one board. Jot one down, give it a color, and it is live for everyone on the board and for their agents.",
  icon: "stickies/icon.svg",
  publisher: "appos.assistant-ui.workers.dev",
  feed: "stickies/updates.json",
  bundle: "stickies/stickies.wbn",
};

/** Draw: its folder is public too (workers/dashboard/store.ts): its install links and feed predate the store. */
export const DRAW_ENTRY = {
  id: "did:web:simonfarshid.com:apps:draw",
  name: "Draw",
  category: "create",
  description: "Shared whiteboards.",
  needs: "sign-in",
  icon: "draw/icon.svg",
  publisher: "simonfarshid.com",
  feed: "draw/updates.json",
  bundle: "draw/draw.wbn",
};

/** Canvas: its folder is public, as Stickies' is. */
export const CANVAS_ENTRY = {
  id: "did:web:appos.assistant-ui.workers.dev:apps:canvas",
  name: "Canvas",
  category: "create",
  description: "Boards without edges. Draw, write, drop in shapes, stickies and pictures, and connect them, live for everyone on the board and for their agents.",
  icon: "canvas/icon.svg",
  publisher: "appos.assistant-ui.workers.dev",
  feed: "canvas/updates.json",
  bundle: "canvas/canvas.wbn",
};

/** Browse: its folder is public, as Stickies' is. Home's dock starts with it, for everyone (pages/Dashboard.tsx DOCKED). */
export const BROWSE_ENTRY = {
  id: "did:web:appos.assistant-ui.workers.dev:apps:browse",
  name: "Browse",
  category: "system",
  description: "Your files on every host, as a file manager shows them: places in a sidebar, folders, search, Trash.",
  icon: "browse/icon.svg",
  publisher: "appos.assistant-ui.workers.dev",
  feed: "browse/updates.json",
  bundle: "browse/browse.wbn",
};

/**
 * What a signed-out Home starts with on its desktop, in this order (pages/Dashboard.tsx). Both work with no account,
 * on a board kept on this device. Draw was the second until Canvas took its place: it is still in the App Store.
 */
export const STARTERS = [STICKIES_ENTRY, CANVAS_ENTRY];
/** Every entry here that Home shows whoever is signed in: each is held to the catalog's at build (scripts/app-icons.ts checkCatalog). */
export const FOR_EVERYONE = [...STARTERS, BROWSE_ENTRY];
