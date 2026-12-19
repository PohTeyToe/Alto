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

/**
 * What a signed-out Home starts with on its desktop, in this order (pages/Dashboard.tsx). Stickies works with no
 * account, on a board kept on this device; Draw's boards are shared, so it asks for one.
 */
export const STARTERS = [STICKIES_ENTRY, DRAW_ENTRY];
