// app-os.assistant-ui.workers.dev, where appOS's page lived Dec 2-11 (AUI-602): every request goes to the same path
// on appos.assistant-ui.workers.dev (AUI-853). A GET or HEAD gets 301; anything else gets 308, which keeps its method
// and body. Deployed by hand, once: `pnpm exec wrangler deploy -c redirect/app-os/wrangler.jsonc`.
const TO = "https://appos.assistant-ui.workers.dev";

export default {
  fetch(request: Request): Response {
    const { pathname, search } = new URL(request.url);
    const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
    return new Response(null, { status, headers: { Location: `${TO}${pathname}${search}` } });
  },
};
