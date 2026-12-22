// Alto's landing page, at /explore for everyone (workers/dashboard/worker.ts shellFile). Its own build, at
// /explore/ in the dashboard's dist, so it shares no chunk with the shell, whose files are for members only.
// The root is the dashboard's, so explore/index.html is the same page under pnpm dev (../vite.config.ts alto-explore).
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { join } from "node:path";
import { storeApps } from "./store-apps.ts";
import { docs } from "./guides.ts";
import { legal } from "./legal.ts";
import { ENTRY_RETRY } from "../entry-retry.ts";

const root = join(import.meta.dirname, "..");

export default defineConfig({
  root,
  publicDir: false,
  define: { "import.meta.env.ALTO_ENTRY_RETRY": JSON.stringify(ENTRY_RETRY) },
  plugins: [react(), storeApps(), docs(), legal()],
  build: {
    outDir: "dist",
    emptyOutDir: false,
    assetsDir: "explore/assets",
    rollupOptions: {
      // members-only: the refusal page's script (../members-only.ts SIGN_IN_SCRIPT); handoff: an installed app's
      // sign-in hand-off pages' (../handoff.ts HANDOFF_SCRIPT). Each at a name the worker knows.
      input: { index: join(root, "explore/index.html"), "members-only": join(root, "explore/members-only.ts"), handoff: join(root, "explore/handoff.ts") },
      output: { entryFileNames: (chunk) => (chunk.name === "members-only" || chunk.name === "handoff" ? `explore/${chunk.name}.js` : "explore/assets/[name]-[hash].js") },
    },
  },
});
