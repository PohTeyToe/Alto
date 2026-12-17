import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router";
import { AppIcon } from "../components/AppIcon";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { ago } from "appos-ui/ago";
import { getApp, isDevBuild, onAppsChanged, type InstalledApp } from "../lib/apps";
import { loadOwnFiles, startLists, type Own } from "../lib/app-files";
import { useAccount } from "../lib/cloud";
import { DEVICE, hostLabel, liveFileForLiveWorker, newFromDialog, openHomeFile } from "../lib/files";
import { onLiveFilesChanged } from "../lib/live-files";
import { onHostsChanged } from "../lib/live-workers/saved-hosts";
import { canMakeOnHosts, classesOf, lastPlace, newHosts, pickFiles } from "../lib/picker";
import { launch, markOpenStart } from "../lib/sandbox";
import { frameAllowFor, grantsOf } from "../lib/permissions";
import { appManifest } from "../lib/hosted";
import { closeTab, replaceTab, setTabInfo } from "../lib/tabs";
import { renameScreen } from "../lib/windows";
import { tabAt } from "../lib/file-addresses";
import { startAppId } from "../lib/tab-ids";
import "./start.css";

/**
 * An app's own start page (appos.startPage): the app itself, run without a file. It lists its files and asks the
 * shell to open or make one, which opens in a tab of its own; this one stays, the app's home.
 */
function OwnStart({ app }: { app: InstalledApp }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const build = app.bundleHash ?? app.hash;
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    setLoaded(false);
    setProblem(null);
    let cancelled = false;
    let stop: (() => void) | undefined;
    void grantsOf(app.bundleId).then((grants) => {
      if (cancelled) return;
      iframe.allow = frameAllowFor(app.permissions, grants, app.apis);
      stop = launch(iframe, app, { onError: setProblem, onAppLoaded: () => setLoaded(true), onHide: () => setLoaded(false) });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
    // The build it runs: an update starts it over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id, build]);
  return (
    <div className="app-stage">
      {problem && (
        <div className="app-loading error" role="alert">
          {problem}
        </div>
      )}
      <iframe ref={frame} referrerPolicy="no-referrer" className={`app-frame${loaded && !problem ? " loaded" : ""}`} title={app.name} />
    </div>
  );
}

/** The files get a filter past this many. */
const FILTER_FROM = 10;

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where New makes a file: the host the person last made or picked one of the app's files on, else the default; this device for an app without LiveWorkers or a host. */
async function newPlace(app: InstalledApp): Promise<string> {
  if (app.remote || !classesOf(app).length || !(await canMakeOnHosts())) return DEVICE;
  return lastPlace(app.bundleId)?.host ?? newHosts()[0];
}

/**
 * A file-based app's start page (apps/examples/gallery/docs/01-spec/01-app-files.md, "Apps and files"): what the app opens on from Home or Apps
 * when none of its files is open. The shell draws it, so apps need nothing: the app, New file and
 * Open… (the shell's dialogs), and every file of the app on every host and here as a grid of cards: New first, then
 * its home file, the ones opened on this device (newest first) and the rest by name. Picking or making one turns this
 * tab into the file, in its place. `onPick`: the page is shown outside a tab (Developer's preview), which gets the
 * file picked instead. An app that draws its own start page (appos.startPage) runs here instead, without a file.
 */
export function StartPane({ id, active, side, onPick }: { id: string; active: boolean; side?: boolean; onPick?: (file: string) => void }) {
  const appId = startAppId(id);
  const [app, setApp] = useState<InstalledApp | null | undefined>(undefined);
  const [own, setOwn] = useState<Own[] | undefined>(undefined);
  const [listError, setListError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState<string | undefined>(undefined);
  const [filter, setFilter] = useState("");
  const [relist, setRelist] = useState(0);
  const account = useAccount();
  const navigate = useNavigate();
  const pane = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const read = () => void getApp(appId).then((a) => setApp(a ?? null));
    read();
    return onAppsChanged(read);
  }, [appId]);

  useEffect(() => {
    if (!app || onPick) return;
    setTabInfo(id, {
      name: app.name,
      icon: app.icon,
      appKey: app.key,
      dev: isDevBuild(app),
      title: `${app.name}\nPick a file, or make one`,
    });
  }, [id, app]);

  // A late Store icon changes the record, but the same build still lists the same files.
  const build = app?.bundleHash ?? app;
  const user = account.status === "signed-in" ? account.user.id : account.status;
  useEffect(() => {
    if (!app) return;
    let run = 0;
    const load = () => {
      const mine = ++run;
      void Promise.all([loadOwnFiles(app), newPlace(app)]).then(
        ([files, place]) => {
          if (mine !== run) return;
          setOwn(files);
          setWhere(place);
          setListError(null);
        },
        (e) => mine === run && setListError(why(e)),
      );
    };
    load();
    const offFiles = onLiveFilesChanged(load);
    const offHosts = onHostsChanged(load);
    return () => {
      run++;
      offFiles();
      offHosts();
    };
  }, [app?.id, app?.bundleUrl, build, user, relist]);

  const description = useMemo(() => (app ? appManifest(app).description : undefined), [app]);
  // The home file, then the ones opened here, newest first, then the rest by name.
  const all = useMemo(() => {
    const { recent, all: named } = startLists(own ?? []);
    const opened = (o: Own) => o.entry.openedAt ?? 0;
    return [...new Set([...named.filter((o) => o.file.home), ...recent, ...[...named].sort((a, b) => opened(b) - opened(a))])];
  }, [own]);
  const q = filter.trim().toLowerCase();
  const shown = all.length > FILTER_FROM && q ? all.filter((o) => [o.entry.name, o.entry.folder].some((s) => s.toLowerCase().includes(q))) : all;

  // Shown: the home file has focus, else the first file, so Enter opens it.
  const focused = useRef(false);
  useEffect(() => {
    if (!active || !own || focused.current || busy) return;
    if (pane.current?.contains(document.activeElement) || document.querySelector("dialog[open]")) return;
    focused.current = true;
    (pane.current?.querySelector<HTMLElement>(".start-card[data-home]") ?? pane.current?.querySelector<HTMLElement>(".start-card[data-file]"))?.focus({ preventScroll: true });
  }, [active, own, busy]);

  /** This tab becomes the file, where it is: its tab, the side window, the URL. */
  const become = (file: string) => {
    if (onPick) {
      setBusy(false);
      return onPick(file);
    }
    markOpenStart();
    renameScreen(id, file);
    replaceTab(id, file);
    if (tabAt(window.location.pathname)?.id === id) navigate(`/apps/${file}`, { replace: true });
  };

  const run = (open: () => Promise<string | null>) => {
    setBusy(true);
    setFailed(null);
    open().then(
      (file) => (file ? become(file) : setBusy(false)),
      (e) => {
        setFailed(why(e));
        setBusy(false);
      },
    );
  };

  const newOne = (a: InstalledApp) => run(() => newFromDialog(a));
  const openOne = (a: InstalledApp) =>
    run(async () => {
      const picked = await pickFiles(a, { multiple: a.multiple === true });
      if (!picked) return null;
      return picked.workspace ?? liveFileForLiveWorker(a, picked.ids[0]);
    });

  // The arrows move through the cards.
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const cards = [...(pane.current?.querySelectorAll<HTMLElement>(".start-card") ?? [])];
    const at = cards.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    cards[Math.min(Math.max(at + step, 0), cards.length - 1)]?.focus();
  };

  /**
   * A file as a card: a tile with a page on it, the file's name as the page's title, over its name, where it is and
   * when it was opened here. The page has the name alone: the shell never reads a file's data.
   */
  const card = (a: InstalledApp, o: Own) => (
    <li key={o.entry.address}>
      <button type="button" className="start-card" data-file="" data-home={o.file.home ? "" : undefined} disabled={busy} onClick={() => run(() => openHomeFile(o.file))}>
        <span className="start-sheet">
          <span className="start-page">
            <span className="start-page-title">{o.entry.name}</span>
            <AppIcon name={a.name} icon={a.icon} appKey={a.key} />
          </span>
          {o.file.home && <span className="start-home">Home</span>}
        </span>
        <span className="start-card-name">{o.entry.name}</span>
        <span className="start-card-meta">
          {[o.entry.host, o.entry.folder, o.entry.shared && "Shared", o.entry.openedAt !== undefined && ago(o.entry.openedAt)].filter(Boolean).join(" · ")}
        </span>
      </button>
    </li>
  );

  return (
    <div ref={pane} className={`${onPick ? "start-inline" : "app-pane"} start-pane${active ? " active" : ""}${side ? " side" : ""}`} data-app-id={id} inert={!active} onKeyDown={onKeyDown}>
      {app === null ? (
        <div className="app-message">
          <p>This app is no longer here.</p>
          <Link className="ghost" to="/" onClick={() => closeTab(id)}>
            Close tab
          </Link>
        </div>
      ) : app?.startPage ? (
        <OwnStart app={app} />
      ) : (
        app && (
          <div className="start" aria-label={app.name} role="region">
            <header className="start-head">
              <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
              <div className="start-title">
                <h1>{app.name}</h1>
                {description && <p className="start-desc">{description}</p>}
              </div>
              <div className="start-actions">
                {!!own?.length && !app.remote && classesOf(app).length > 0 && (
                  <Button className="secondary" disabled={busy} onClick={() => openOne(app)}>
                    Open…
                  </Button>
                )}
                <Button icon="add-01" disabled={busy} onClick={() => newOne(app)}>
                  New file
                </Button>
              </div>
            </header>
            {failed && (
              <p className="error start-error" role="alert">
                {failed}
              </p>
            )}
            {listError ? (
              <div className="start-error" role="alert">
                <p className="error">Couldn't list the files: {listError}</p>
                <button type="button" className="ghost" onClick={() => setRelist((n) => n + 1)}>
                  Try again
                </button>
              </div>
            ) : !own ? (
              <p className="start-empty" role="status">
                Loading files…
              </p>
            ) : (
              <section className="start-section" aria-labelledby={`${id}-all`}>
                <div className="start-section-head">
                  <h2 id={`${id}-all`}>Files</h2>
                  {all.length > FILTER_FROM && <input type="search" className="start-filter" placeholder="Filter…" aria-label="Filter files" value={filter} onChange={(e) => setFilter(e.target.value)} />}
                </div>
                <ul className="start-grid" aria-label="Files">
                  <li>
                    <button type="button" className="start-card" disabled={busy} onClick={() => newOne(app)}>
                      <span className="start-sheet">
                        <span className="start-page start-new">
                          <Icon name="add-01" size={20} />
                        </span>
                      </span>
                      <span className="start-card-name">New file</span>
                      <span className="start-card-meta">{where === DEVICE ? "On this device" : `In ${hostLabel(where ?? DEVICE)}`}</span>
                    </button>
                  </li>
                  {shown.map((o) => card(app, o))}
                </ul>
                {all.length > 0 && shown.length === 0 && <p className="start-empty">Nothing matches.</p>}
              </section>
            )}
          </div>
        )
      )}
    </div>
  );
}
