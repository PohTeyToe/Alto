// The App Store's entries everyone gets, not only its members (who alone may read public/apps/catalog.json): each word
// for word as the catalog lists it, which scripts/app-icons.ts checkCatalog holds them to at build.

/** Stickies, which a Home with no apps starts with (pages/Dashboard.tsx): its folder is public, as every app's this dashboard is the DID host of. */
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
