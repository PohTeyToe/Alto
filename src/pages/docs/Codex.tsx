import { useEffect, useState } from "react";
import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";
import { TOOL_DEFS } from "../../lib/tool-defs";

// The relay (MCP server, `appos push`, the token) lives in the Vite dev
// server. A production build such as the public demo has only WebMCP.
const HAS_RELAY = import.meta.env.DEV;

function useAgentStatus() {
  const read = () => ({
    webmcp: document.documentElement.dataset.webmcp ?? "none",
    relay: document.documentElement.dataset.relay ?? "off",
  });
  const [status, setStatus] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setStatus(read()));
    obs.observe(document.documentElement, { attributes: true });
    return () => obs.disconnect();
  }, []);
  return status;
}

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

function Block({ text }: { text: string }) {
  return (
    <div className="copy-block">
      <pre>
        <code>{text}</code>
      </pre>
      <Copy text={text} />
    </div>
  );
}

export function Codex() {
  const origin = location.origin;
  const status = useAgentStatus();
  const [token, setToken] = useState<string | null>(null);

  const instructions = `You can build and install apps in my ${PRODUCT_NAME} at ${origin}.

An ${PRODUCT_NAME} app is a static web app: an index.html at the root plus any
CSS, JS (ES modules), images and JSON. No server code. It runs on its own
sandbox origin, so it may use fetch, localStorage and IndexedDB. Use relative
or root paths (/main.js). For npm packages use an import map to
https://esm.sh, or build with Vite and push the dist/ folder.

To install or update an app from a folder:

  export APPOS_URL=${origin}
  export APPOS_TOKEN=<token from .appos-token in the appOS repo>
  curl -fsSL "$APPOS_URL/__appos/cli.mjs" -o /tmp/appos.mjs
  node /tmp/appos.mjs push ./my-app        # or a .wbn file

Pushing the same folder again updates the app in place: push signs it with
a key kept for that folder in ~/.config/appos/keys/, so it keeps its
did:key, origin and data. On the appOS machine itself,
\`pnpm --dir ~/code/appos appos push ./my-app\` works too. To publish an
app under a domain, see ${origin}/docs/signing.

To iterate live instead, use the appOS MCP server (${origin}/__appos/mcp,
header Authorization: Bearer $APPOS_TOKEN): create_dev_app, write_file,
open_app, get_app_logs to check for errors, then promote_dev_app to put it
on the home screen. The appOS page must be open in a browser for tools to run.`;

  const codexToml = `[mcp_servers.appos]
url = "${origin}/__appos/mcp"
bearer_token_env_var = "APPOS_TOKEN"`;

  const claudeCmd = `claude mcp add --transport http appos ${origin}/__appos/mcp \\
  --header "Authorization: Bearer $APPOS_TOKEN"`;

  return (
    <>
      <h1>Build with agents</h1>
      <p>
        Agents can write {PRODUCT_NAME} apps three ways: with tools on this page (WebMCP), with
        the same tools over MCP, or by pushing a finished folder. Status here:{" "}
        <code data-testid="webmcp-status">WebMCP {status.webmcp === "none" ? "not available" : "on"}</code>
        {HAS_RELAY && (
          <>
            {" · "}
            <code data-testid="relay-status">relay {status.relay}</code>
          </>
        )}
      </p>
      {!HAS_RELAY && (
        <p className="muted" data-testid="relay-unavailable">
          This is a hosted build, so only WebMCP works here. The MCP server and{" "}
          <code>appos push</code> need the dev server: run <code>pnpm dev</code> in the{" "}
          {PRODUCT_NAME} repo.
        </p>
      )}

      <h2>ChatGPT desktop (WebMCP)</h2>
      <ol>
        <li>
          Open <code>{origin}</code> in the ChatGPT desktop app's built-in browser.
        </li>
        <li>
          Turn on Settings → Browser → Permissions → <b>Enable site tools</b>.
        </li>
        <li>
          In a Work or Codex chat with that tab, ask for an app: "Make a pomodoro timer app in
          appOS". ChatGPT calls <code>create_dev_app</code> and <code>write_file</code>, and the{" "}
          <Link to="/dev">Dev</Link> viewer reloads on every write.
        </li>
        <li>Ask it to promote the app when it's done. It then shows on the home screen.</li>
      </ol>
      <p className="muted">
        Chrome also exposes these tools with <code>chrome://flags/#enable-webmcp-testing</code>.
      </p>

      {HAS_RELAY && (
        <>
          <h2>MCP server (Codex, Claude Code, ChatGPT desktop)</h2>
          <p>
            The dev server offers the same tools at <code>{origin}/__appos/mcp</code> (streamable
            HTTP, bearer token). Calls run in the newest open {PRODUCT_NAME} tab, so keep one open.
            The token is in <code>.appos-token</code> in the repo and is printed when the dev server
            starts.{" "}
            {token ? (
              <code className="token">{token}</code>
            ) : (
              <button
                className="ghost"
                onClick={async () => {
                  const res = await fetch("/__appos/relay/token");
                  if (res.ok) setToken(((await res.json()) as { token: string }).token);
                }}
              >
                Show token
              </button>
            )}
          </p>
          <p>Codex, in <code>~/.codex/config.toml</code>:</p>
          <Block text={codexToml} />
          <p>Claude Code:</p>
          <Block text={claudeCmd} />

          <h2>Push a folder or bundle</h2>
          <Block
            text={`pnpm appos push examples/todo          # in the appOS repo
    node /tmp/appos.mjs push ./my-app      # anywhere, after the curl above`}
          />
          <p>
            Folders with a <code>build</code> script are built first, then <code>dist/</code> is
            packed and signed with a key kept for that folder in{" "}
            <code>~/.config/appos/keys/</code>. The app's DID is that key's <code>did:key</code>,
            so pushing again updates the same app and keeps its data. The open dashboard installs
            it; with no dashboard open, the upload waits for the next one. To sign as your own
            domain, see <Link to="/docs/signing">Signing and identity</Link>.
          </p>

          <h2>Instructions for Codex or Claude Code</h2>
          <p>Paste this into the agent:</p>
          <Block text={instructions} />
        </>
      )}

      <h2>Tools</h2>
      <dl className="tool-list">
        {TOOL_DEFS.map((t) => (
          <div key={t.name}>
            <dt>
              <code>{t.name}</code>
            </dt>
            <dd>{t.description}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
