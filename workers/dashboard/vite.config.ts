import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { altoAppIcons } from "../../scripts/app-icons.ts";
import { altoPwa } from "../../scripts/pwa.ts";
import { reactRuntime, reactTemplate } from "../../scripts/react-runtime.ts";
import { altoRelay } from "../../scripts/relay.ts";
import { devBackend, devBackendProxy } from "../../scripts/dev-backend.ts";
import { STARTUP } from "./startup.ts";
import { clientMetadata } from "./client-metadata.ts";
import { BUNDLES_ORIGIN } from "./src/lib/bundle-url.ts";
import { storeApps } from "./explore/store-apps.ts";
import { docs } from "./explore/guides.ts";
import { pageAt } from "./explore/pages.ts";

export default defineConfig({
  // index.html, public/ and dist/ are this folder's; run from the repo root (pnpm dev, pnpm dashboard:build).
  root: import.meta.dirname,
  define: {
    "import.meta.env.ALTO_BUNDLES_ORIGIN": JSON.stringify(BUNDLES_ORIGIN),
    "import.meta.env.ALTO_STARTUP": JSON.stringify(STARTUP),
  },
  plugins: [
    react(),
    // Tailwind's utilities for the shell (src/tailwind.css).
    tailwindcss(),
    reactRuntime(),
    altoRelay(),
    // Sign-in and the cloud: the dashboard Worker and the cloud under wrangler dev (scripts/dev-backend.ts).
    devBackend(),
    altoPwa(),
    altoAppIcons(),
    reactTemplate(),
    // This shell's client metadata (client-metadata.ts), as the worker serves it, for a local host.
    {
      name: "oauth-client-metadata",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url !== "/oauth-client.json") return next();
          const proto = req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
          const origin = `${proto}://${req.headers.host ?? "localhost:10031"}`;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(clientMetadata(origin)));
        });
      },
    },
    // The landing page at /explore and its pages under it, as the worker serves them (worker.ts shellFile): explore/index.html, not the shell.
    // Its list of the store's apps is a module made from the catalog (explore/store-apps.ts).
    storeApps(),
    docs(),
    {
      name: "alto-explore",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (pageAt(req.url?.split("?")[0] ?? "")) req.url = "/explore/index.html";
          next();
        });
      },
    },
    // The deployed commit, for error reports (src/lib/error-filing.ts): in index.html, so no hashed chunk changes with it.
    {
      name: "alto-build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { name: "alto-build", content: (process.env.ALTO_DEPLOY_SHA ?? "dev").slice(0, 12) }, injectTo: "head" }],
    },
  ],
  // Zod probes for eval (`Function("")`) when a z.object() is made, and the page's CSP (csp.ts) blocks and reports it:
  // every chunk turns the probe off before any of its code runs, as an app's does (apps/static-app.vite.ts).
  build: { rolldownOptions: { output: { intro: "(globalThis.__zod_globalConfig ??= {}).jitless = true;" } } },
  server: {
    host: "0.0.0.0",
    port: 10031,
    strictPort: true,
    allowedHosts: ["mac-mini.taile68139.ts.net"],
    proxy: devBackendProxy,
    fs: {
      // Vite's defaults, plus the relay token.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", ".alto-token", "**/.alto-token", ".appos-token", "**/.appos-token"],
    },
  },
});
