import type { NextConfig } from "next";

// appOS's build adapter: `next build` also writes the app as an appOS app, in .next/appos/, and packs it into the
// bundle APPOS_OUT names (package.json's build:app).
// The app's code doesn't change; next dev works as always.
const config: NextConfig = {
  adapterPath: import.meta.resolve("@assistant-ui/appos/next"),
};

export default config;
