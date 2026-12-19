// The App Store's entries everyone gets, not only its members (who alone may read public/apps/catalog.json): each word
// for word as the catalog lists it, which scripts/app-icons.ts checkCatalog holds them to at build.

/** Draw, which a Home with no apps starts with: its folder is public (workers/dashboard/store.ts). */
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

/** Baseline, which every dock starts with (pages/Dashboard.tsx DOCKED): its folder is public, as every app's this dashboard is the DID host of. */
export const BASELINE_ENTRY = {
  id: "did:web:appos.assistant-ui.workers.dev:apps:baseline",
  name: "Baseline",
  category: "create",
  description: "Notes in one file. Live for everyone on it and for their agents. Every Alto app starts as a copy of it.",
  icon: "baseline/icon.svg",
  publisher: "appos.assistant-ui.workers.dev",
  feed: "baseline/updates.json",
  bundle: "baseline/baseline.wbn",
};
