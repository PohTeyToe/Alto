import { appos } from "@assistant-ui/appos/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `vite build` writes the app to node_modules/.appos/site/, only the input to its bundle, and appos() packs that into
// dist/app.wbn, the bundle a host page loads: dist/ holds the bundle alone.
export default defineConfig({
  build: { outDir: "node_modules/.appos/site" },
  plugins: [react(), tailwindcss(), appos({ out: "dist/app.wbn" })],
});
