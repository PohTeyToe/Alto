import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { listApps } from "../lib/apps";
import { loadAccount, ownCloudTree, signIn } from "../lib/cloud";
import { installRef, liveFileForLiveWorker } from "../lib/files";
import { listLiveFiles } from "../lib/live-files";
import { LiveWorkerHostClient } from "../lib/live-workers/host-client";
import type { HostFile } from "../lib/live-workers/hosts";
import { CLOUD, parseLiveWorkerId } from "../lib/live-workers/model";
import { addHost, loadHosts } from "../lib/live-workers/saved-hosts";

// A file's link by its LiveWorker id: /apps/<host>-<Class>-<key>[/<page>], as `appos host new` prints it and as an
// agent or another device knows a file. /apps/ otherwise names this device's live file (src/lib/app-url.ts), which a
// LiveWorker id never is, so the link opens here as Home and the Files app open a host's file: this device's live file
// for it (made the first time, its app got from what the host names when it isn't here), then its tab, on the link's
// page. A host this shell isn't signed in to is offered to add (back here after); the cloud, to sign in.

type State =
  | { kind: "opening" }
  | { kind: "add-host"; host: string }
  | { kind: "sign-in" }
  | { kind: "error"; message: string; host?: string };

/** What to type to add a host by its name in ids: https, except on this machine (a host in development). */
const hostAddress = (host: string) => (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? `http://${host}` : host);

export function LiveWorkerOpen({ id, page }: { id: string; page?: string }) {
  const navigate = useNavigate();
  const { search, hash } = useLocation();
  const [state, setState] = useState<State>({ kind: "opening" });
  const ref = parseLiveWorkerId(id)!;
  const here = `/apps/${id}${page ?? ""}${search}${hash}`;

  useEffect(() => {
    let dead = false;
    (async (): Promise<State | undefined> => {
      const go = (liveFile: string) => void navigate(`/apps/${liveFile}${page ?? ""}${search}${hash}`, { replace: true });
      // Opened here before: its live file.
      const had = (await listLiveFiles()).find((g) => g.actor === id && !g.actors);
      if (had) return go(had.id);
      let files: HostFile[];
      if (ref.host === CLOUD) {
        if ((await loadAccount()).status !== "signed-in") return { kind: "sign-in" };
        files = (await ownCloudTree()).files;
      } else {
        const saved = (await loadHosts()).hosts.find((h) => h.id === ref.host);
        if (!saved) return { kind: "add-host", host: ref.host };
        try {
          files = await new LiveWorkerHostClient(saved).files();
        } catch (e) {
          const status = (e as { status?: number }).status;
          if (status === 401 || status === 403) return { kind: "error", host: ref.host, message: `${ref.host} no longer takes this device's sign-in.` };
          throw e;
        }
      }
      const file = files.find((f) => f.id === id);
      if (!file) return { kind: "error", message: `Nothing at this link on ${ref.host === CLOUD ? "appOS cloud" : ref.host}, or it isn't yours.` };
      const app = (await listApps()).find((a) => a.bundleId === file.app.did) ?? (await installRef(file.app));
      if (dead) return;
      return go(await liveFileForLiveWorker(app, id, "link", file.title));
    })().then(
      (s) => !dead && s && setState(s),
      (e: unknown) => !dead && setState({ kind: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      dead = true;
    };
    // The link is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const add = (host: string) =>
    addHost(hostAddress(host), here).catch((e: unknown) => setState({ kind: "error", host, message: e instanceof Error ? e.message : String(e) }));

  if (state.kind === "add-host") {
    return (
      <div className="share-open" role="alert">
        <h2>Add {state.host} to open this file</h2>
        <p>The file is on {state.host}, and this device isn't signed in there yet. Add it, then the file opens.</p>
        <button type="button" onClick={() => void add(state.host)}>
          Add {state.host}
        </button>
      </div>
    );
  }
  if (state.kind === "sign-in") {
    return (
      <div className="share-open" role="alert">
        <h2>Sign in to open this file</h2>
        <p>It's on appOS cloud.</p>
        <button type="button" onClick={() => signIn(here)}>
          Sign in
        </button>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="share-open" role="alert">
        <h2>Can't open this file</h2>
        <p>{state.message}</p>
        {state.host && (
          <button type="button" onClick={() => void add(state.host!)}>
            Sign in to {state.host} again
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="share-open" role="status">
      <p>Opening…</p>
    </div>
  );
}
