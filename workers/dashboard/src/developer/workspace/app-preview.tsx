import { useEffect, useRef, useState } from "react";
import type { InstalledApp } from "../../apps/records/model";
import { frameAllowFor, grantsOf } from "../../runtime/permissions/permissions";
import { launch } from "../../runtime/sandbox/sandbox";
import { getLiveFile, type LiveFile } from "../../files/livefile/records";
import { startId } from "../../shell/tabs/tab-ids";
import { StartPane } from "../../apps/start/start-pane";
import { errorLine, appLoading, appStage, appFrame } from "../../components/looks";

/**
 * Runs an installed app as Home does: itself, on its own origin with its own data, at the page it starts on. A
 * file-based app (alto.extension) shows its start page first, as it does from Home (src/apps/start): its files as a grid,
 * and the one picked or made there is what it runs on. `onFile` hears which, and `file` undefined is the start page again.
 */
export function AppPreview({ app, restart, file, onFile }: { app: InstalledApp; restart: number; file: LiveFile | undefined; onFile: (file: LiveFile | undefined) => void }) {
  if (app.extension && !file && !app.startPage) {
    return (
      <div className={appStage}>
        <StartPane id={startId(app.id)} active onPick={(id) => void getLiveFile(id).then(onFile)} />
      </div>
    );
  }
  return <AppFrame key={file?.id} app={app} restart={restart} file={file} onFile={onFile} />;
}

/** `onFile`: a file the app opens or makes, its own start page's pick among them, runs here too, not in a tab. */
function AppFrame({ app, restart, file, onFile }: { app: InstalledApp; restart: number; file: LiveFile | undefined; onFile: (file: LiveFile | undefined) => void }) {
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
    // The frame permissions Home gives it (AppView): its declared ones, and the grants it holds.
    void grantsOf(app.bundleId).then((grants) => {
      if (cancelled) return;
      iframe.allow = frameAllowFor(app.permissions, grants, app.apis);
      stop = launch(
        iframe,
        app,
        { onError: setProblem, onAppLoaded: () => setLoaded(true), onHide: () => setLoaded(false), onOpenFile: (id) => void getLiveFile(id).then(onFile) },
        { liveFile: file },
      );
    });
    return () => {
      cancelled = true;
      stop?.();
    };
    // The build it runs: an update starts it over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id, build, restart]);
  return (
    <div className={appStage}>
      {problem && (
        <div className={`${appLoading} ${errorLine}`} role="alert">
          {problem}
        </div>
      )}
      <iframe
        ref={frame}
        // The app's page never learns this page's address from its referrer (AUI-856).
        referrerPolicy="no-referrer"
        className={`${appFrame}${loaded && !problem ? " loaded [&.loaded]:visible" : ""}`}
        title={`${app.name} preview`}
      />
    </div>
  );
}
