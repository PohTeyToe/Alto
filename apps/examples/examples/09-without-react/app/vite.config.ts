import { appos } from "@assistant-ui/appos/vite";
import { defineConfig } from "vite";

// `vite build` writes the app to dist/, and appos() packs it into app.wbn, the bundle a host page loads.
export default defineConfig({
  plugins: [appos()],
});
