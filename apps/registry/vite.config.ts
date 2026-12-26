// Registry: the kit's pieces to copy into a project with shadcn's command (did:web:alto-os.com:apps:registry). A static
// bundle with no backend. The dashboard serves the items themselves (serve.ts).
import { staticApp } from "../static-app.vite.ts";

export default staticApp(import.meta.dirname, 10079);
