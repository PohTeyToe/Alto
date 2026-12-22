// Every lazy import of the shell's build goes through Vite's preload helper: this puts src/lib/chunk-retry.ts around it,
// so a chunk that isn't there for a moment (a deploy still reaching Cloudflare's machines) is asked for again.
import { join } from "node:path";
import type { Plugin } from "vite";

const RETRY = join(import.meta.dirname, "../workers/dashboard/src/lib/chunk-retry.ts");
const EXPORT = "export const __vitePreload =";

export function chunkRetry(): Plugin {
  return {
    name: "alto:chunk-retry",
    apply: "build",
    transform: {
      filter: { id: /vite\/preload-helper/ },
      handler(code) {
        if (!code.includes(EXPORT)) throw new Error("alto:chunk-retry: Vite's preload helper changed; lazy chunks would not be retried.");
        return { code: `import { retried } from ${JSON.stringify(RETRY)};\n${code.replace(EXPORT, "const loadOnce =")};\nexport const __vitePreload = (...args) => retried(() => loadOnce(...args));`, map: null };
      },
    },
  };
}
