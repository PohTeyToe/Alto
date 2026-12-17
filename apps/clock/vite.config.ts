// Clock: the time here and in the cities the person picks (did:web:appos.assistant-ui.workers.dev:apps:clock). A
// static bundle with no backend, signed into its feed by scripts/app-publish.mjs.
import { staticApp } from "../static-app.vite.ts";

export default staticApp(import.meta.dirname, 10065);
