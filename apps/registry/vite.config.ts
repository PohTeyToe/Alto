// Registry: components to copy into a project with shadcn's command (did:web:alto-os.com:apps:registry). A static bundle
// with one LiveWorker (backend/, a package), which keeps a team's own. The dashboard serves the kit's.
import { resolve } from "node:path";
import { mergeConfig } from "vite";
import { sandboxPackages } from "../shared/sandbox/packages.ts";
import { docs } from "../../workers/dashboard/explore/guides.ts";
import { staticApp } from "../static-app.vite.ts";
import { kitCode } from "./kit-code.ts";

export default mergeConfig(staticApp(import.meta.dirname, 10041), { plugins: [sandboxPackages({ packages: ["@paper-design/shaders-react", "diagrammatic", "diagrammatic/interactive"], with: resolve(import.meta.dirname, "src/frame-glass.tsx") }), kitCode(), docs("pictures")] });
