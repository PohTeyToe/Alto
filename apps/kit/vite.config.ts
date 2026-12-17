// Kit: the design system of appOS apps, to look at (did:web:appos.assistant-ui.workers.dev:apps:kit). A static bundle
// with no backend. It shows the real things: the kit's components and tokens, and the appos-app skill's own pages.
import { staticApp } from "../static-app.vite.ts";

export default staticApp(import.meta.dirname, 10050);
