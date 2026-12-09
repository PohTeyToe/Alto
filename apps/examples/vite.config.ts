import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { exampleRoutes } from "./gallery/server.ts";

export default defineConfig({
  plugins: [react(), exampleRoutes()],
  server: { port: 10195, strictPort: true },
  preview: { port: 10195, strictPort: true },
});
