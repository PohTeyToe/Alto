// Coding agents don't run appOS's tests. Running or importing this file exits with one line saying so under a coding
// agent, outside CI. `pnpm test`, `pnpm test:e2e`, `pnpm test:cloud` and the appOS CLI's `test` run it first, and
// vitest.config.ts, playwright.config.ts and playwright.cloud.config.ts import it, so `npx vitest` and
// `npx playwright test` stop too.
//
// A coding agent is told by what each sets in the shells it runs: Claude Code CLAUDECODE and CLAUDE_CODE_ENTRYPOINT;
// Codex CODEX_THREAD_ID, and CODEX_SANDBOX, CODEX_SANDBOX_NETWORK_DISABLED and CODEX_CI by sandbox and mode; Cursor's
// agent CURSOR_AGENT; Gemini CLI GEMINI_CLI. Under GitHub Actions (GITHUB_ACTIONS=true, test.yml) they always run.
// CI=1 alone doesn't: agents set it themselves for quieter output. A person who wants a run under an agent's shell
// sets APPOS_RUN_TESTS=1; an agent never does.
const AGENT_MARKERS = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CODEX_THREAD_ID", "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "CODEX_CI", "CURSOR_AGENT", "GEMINI_CLI"];

const agent = AGENT_MARKERS.find((name) => process.env[name]);
if (agent && process.env.GITHUB_ACTIONS !== "true" && process.env.APPOS_RUN_TESTS !== "1") {
  console.error(`Coding agents don't run tests in this repo; leave them to a person or CI. (${agent} is set)`);
  process.exit(1);
}
