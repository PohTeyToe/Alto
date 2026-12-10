import { appos } from "@assistant-ui/appos/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `vite build` writes the app to dist/, and appos() packs it into the bundle the host page loads.
export default defineConfig({
  plugins: [react(), appos({ out: "../../../public/apps/error-reports.wbn" })],
});
