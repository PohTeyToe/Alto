import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 10031,
    strictPort: true,
    allowedHosts: ["mac-mini.taile68139.ts.net"],
  },
});
