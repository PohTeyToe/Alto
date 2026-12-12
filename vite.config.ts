import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { apposAppIcons } from "./scripts/app-icons.ts";
import { apposPwa } from "./scripts/pwa.ts";
import { apposRelay } from "./scripts/relay.ts";
import { reactTemplate } from "./scripts/react-template.ts";

export default defineConfig({
  plugins: [react(), apposRelay(), apposPwa(), apposAppIcons(), reactTemplate()],
  server: {
    host: "0.0.0.0",
    port: 10031,
    strictPort: true,
    allowedHosts: ["mac-mini.taile68139.ts.net"],
    fs: {
      // Vite's defaults, plus the relay token.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", ".appos-token", "**/.appos-token"],
    },
  },
});
