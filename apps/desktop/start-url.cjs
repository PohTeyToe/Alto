// Where appOS Desktop opens: --url=<origin>, then APPOS_URL, then the
// deployed page for a packaged app or the local dev server for `electron .`.
// The deployed page is app-os (wrangler.dashboard.jsonc env "app-os"). The old
// address, appos.assistant-ui.workers.dev, has no page (APPOS_PROGRAMS_ONLY)
// and answers only what programs fetch, so the app must never open it.

const DEMO_URL = "https://app-os.assistant-ui.workers.dev";
const DEV_URL = "http://localhost:10031";

/** @param {string[]} argv @param {string} name */
function argValue(argv, name) {
  const hit = argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : undefined;
}

/** @param {{ argv: string[], env: Record<string, string | undefined>, packaged: boolean }} o */
function startUrl({ argv, env, packaged }) {
  return new URL(argValue(argv, "--url") ?? env.APPOS_URL ?? (packaged ? DEMO_URL : DEV_URL));
}

module.exports = { DEMO_URL, DEV_URL, startUrl };
