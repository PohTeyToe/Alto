// Parent origins allowed to load bundles into this sandbox. This is the only
// list: the boot page checks it, the injected log agent only reports to it,
// and the deployed worker (sandbox/worker.ts) turns it into the CSP
// frame-ancestors. Add the production dashboard origin here, then run
// `pnpm sandbox:deploy`.
export const ALLOWED_PARENTS = [
  "http://localhost:10031",
  "http://127.0.0.1:10031",
  "https://mac-mini.taile68139.ts.net:10031",
  // Extra origins for local test runs on other ports, set at build time:
  // VITE_APPOS_TEST_PARENTS=http://localhost:10041 pnpm sandbox:build
  ...((import.meta.env?.VITE_APPOS_TEST_PARENTS as string | undefined) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
];

// Paths under this prefix belong to the sandbox itself and are never
// answered from a bundle.
export const RESERVED_PREFIX = "/__appos/";
