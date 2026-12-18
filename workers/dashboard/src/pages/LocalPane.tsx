import { useEffect, useState } from "react";
import { Link } from "react-router";
import { IconButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { isKeptLocalUrl, keepLocalUrl, localUrl } from "../lib/local-url";
import { closeTab, setTabInfo } from "../lib/tabs";
import { localIdUrl } from "../lib/tab-ids";
import { PRODUCT_NAME } from "../name";

/**
 * Sandboxed, with its own origin (a dev server needs it for its modules, storage and hot reload), which is never the
 * shell's (localUrl refuses that), so the page can't reach into the shell. No bridge: every shell listener checks the
 * frame a message came from. No allow: no camera, mic or clipboard, and no local network beyond its own server.
 */
const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";

type Reach = "asking" | "probing" | "up" | "down";

/**
 * A local page's tab (src/lib/local-url.ts): a page served on this computer in a sandboxed frame, under a bar that says
 * it is a local page. Before the frame loads, the shell asks the server once (a no-cors request); one that doesn't
 * answer, or that the browser blocks (mixed content, local network access), says so, with the page in a new window as
 * the way round. A link to a page not opened from the plus on this browser asks first.
 */
export function LocalPane({ id, active, side }: { id: string; active: boolean; side?: boolean }) {
  const raw = localIdUrl(id);
  const checked = raw === undefined ? { error: "This tab's address doesn't name a page." } : localUrl(raw);
  const url = "url" in checked ? checked.url : undefined;
  const [reach, setReach] = useState<Reach>(() => (url && isKeptLocalUrl(url) ? "probing" : "asking"));
  const [load, setLoad] = useState(0);

  useEffect(() => {
    if (!url) return setTabInfo(id, { name: "Local page", appKey: id, title: "Local page", error: "error" in checked ? checked.error : undefined });
    const host = new URL(url).host;
    setTabInfo(id, { name: host, appKey: host, title: `Local page: ${url}\nA page on this computer. It can't reach ${PRODUCT_NAME} or your apps and files.` });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `checked` follows `id`
  }, [id, url]);

  // Asked once its tab first shows, and again on Try again.
  const shown = active;
  useEffect(() => {
    if (!url || !shown || reach !== "probing") return;
    let stale = false;
    fetch(url, { mode: "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }).then(
      () => !stale && setReach("up"),
      () => !stale && setReach("down"),
    );
    return () => {
      stale = true;
    };
  }, [url, shown, reach]);

  const pane = `app-pane local-pane${active ? " active" : ""}${side ? " side" : ""}`;
  const openWindow = () => url && void window.open(url, "_blank", "noopener,noreferrer");

  if (!url)
    return (
      <div className={pane} data-app-id={id} inert={!active}>
        <div className="app-message" role="alert">
          <h2>This local page can't open</h2>
          <p>{"error" in checked ? checked.error : null}</p>
          <Link className="ghost" to="/" onClick={() => closeTab(id)}>
            Close tab
          </Link>
        </div>
      </div>
    );

  return (
    <div className={pane} data-app-id={id} inert={!active}>
      <div className="local-bar">
        <Icon name="computer" size={14} />
        <span className="local-bar-kind">Local page</span>
        <span className="local-bar-url" title={url}>
          {url}
        </span>
        {reach === "up" && <IconButton size="sm" label="Reload" tip="Reload" icon="refresh" onClick={() => setLoad((n) => n + 1)} />}
        <IconButton size="sm" label="Open in a new window" tip="Open in a new window" icon="arrow-up-right-01" onClick={openWindow} />
      </div>
      {reach === "up" ? (
        <iframe key={load} className="app-frame loaded local-frame" title={`Local page ${url}`} src={url} sandbox={SANDBOX} allow="" referrerPolicy="no-referrer" />
      ) : (
        <div className="app-message local-message">
          {reach === "asking" ? (
            <>
              <h2>Open this local page?</h2>
              <p>
                A link asks to open <code>{url}</code>, a page on this computer. It opens in a sandbox, with no access to
                your apps or files.
              </p>
              <button
                type="button"
                onClick={() => {
                  keepLocalUrl(url);
                  setReach("probing");
                }}
              >
                Open
              </button>
            </>
          ) : reach === "probing" ? (
            <p role="status">Opening {url}…</p>
          ) : (
            <>
              <h2>Couldn't reach {new URL(url).host}</h2>
              <p role="alert">
                Is its server running? This browser may also block a local page in a tab here: it can still open in a new
                window.
              </p>
              <div className="local-actions">
                <button type="button" onClick={() => setReach("probing")}>
                  Try again
                </button>
                <button type="button" className="ghost" onClick={openWindow}>
                  Open in a new window
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
